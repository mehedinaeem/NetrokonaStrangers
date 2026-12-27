import { REPORT_REASONS } from '@nazrul-stranger/shared';
import { sql } from 'drizzle-orm';
import {
  pgTable,
  bigint,
  primaryKey,
  uuid,
  text,
  timestamp,
  integer,
  boolean,
  jsonb,
  date,
  index,
  uniqueIndex,
  check,
} from 'drizzle-orm/pg-core';
const time = (name: string) =>
  timestamp(name, { withTimezone: true, mode: 'date' });
export const guestSessions = pgTable(
  'guest_sessions',
  {
    id: uuid('id').primaryKey(),
    createdAt: time('created_at').notNull(),
    expiresAt: time('expires_at').notNull(),
    absoluteExpiresAt: time('absolute_expires_at').notNull(),
    retainedUntil: time('retained_until').notNull(),
    revokedAt: time('revoked_at'),
    policyVersion: text('policy_version').notNull(),
    lastActiveDay: date('last_active_day'),
    lastActiveAt: time('last_active_at').notNull().defaultNow(),
    conversationCount: integer('conversation_count').notNull().default(0),
    messageCount: integer('message_count').notNull().default(0),
  },
  (t) => [
    index('guest_expiry_idx').on(t.retainedUntil),
    index('guest_activity_idx').on(t.lastActiveAt),
    check(
      'guest_counters',
      sql`${t.conversationCount} >= 0 AND ${t.messageCount} >= 0`,
    ),
    check(
      'guest_times',
      sql`${t.expiresAt} > ${t.createdAt} AND ${t.absoluteExpiresAt} >= ${t.expiresAt} AND ${t.retainedUntil} > ${t.createdAt} AND ${t.retainedUntil} <= ${t.createdAt} + interval '30 days'`,
    ),
  ],
);
export const admins = pgTable(
  'admins',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    username: text('username').notNull(),
    passwordHash: text('password_hash').notNull(),
    role: text('role', { enum: ['administrator', 'moderator', 'auditor'] })
      .notNull()
      .default('moderator'),
    active: boolean('active').notNull().default(true),
    totpSecret: text('totp_secret'),
    totpKeyId: text('totp_key_id'),
    totpLastStep: integer('totp_last_step').notNull().default(0),
    createdAt: time('created_at').notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('admin_username_idx').on(t.username),
    check(
      'admin_totp_bounds',
      sql`${t.totpLastStep} >= 0 AND ((${t.totpSecret} IS NULL AND ${t.totpKeyId} IS NULL) OR (${t.totpSecret} IS NOT NULL AND ${t.totpKeyId} IS NOT NULL AND octet_length(${t.totpSecret}) BETWEEN 1 AND 512 AND length(${t.totpKeyId})=64))`,
    ),
    check(
      'admin_values',
      sql`length(${t.username}) BETWEEN 3 AND 64 AND length(${t.passwordHash}) BETWEEN 20 AND 256 AND ${t.role} IN ('administrator','moderator','auditor')`,
    ),
  ],
);
export const chatSessions = pgTable(
  'chat_sessions',
  {
    id: uuid('id').primaryKey(),
    firstGuestId: uuid('first_guest_id').references(() => guestSessions.id, {
      onDelete: 'set null',
    }),
    secondGuestId: uuid('second_guest_id').references(() => guestSessions.id, {
      onDelete: 'set null',
    }),
    startedAt: time('started_at').notNull(),
    endedAt: time('ended_at'),
    lastActivityAt: time('last_activity_at').notNull(),
    durationSeconds: integer('duration_seconds').notNull().default(0),
    messageCount: integer('message_count').notNull().default(0),
    deliveredCount: integer('delivered_count').notNull().default(0),
    endReason: text('end_reason'),
    retentionMode: text('retention_mode', { enum: ['disabled', 'moderation'] })
      .notNull()
      .default('disabled'),
    policyVersion: text('policy_version').notNull(),
    retainedUntil: time('retained_until').notNull(),
  },
  (t) => [
    index('chat_retention_idx').on(t.retainedUntil),
    index('chat_open_idx').on(t.endedAt),
    index('chat_first_idx').on(t.firstGuestId),
    index('chat_second_idx').on(t.secondGuestId),
    check(
      'chat_times',
      sql`${t.lastActivityAt} >= ${t.startedAt} AND (${t.endedAt} IS NULL OR ${t.endedAt} >= ${t.startedAt}) AND ${t.durationSeconds} >= 0 AND ${t.messageCount} >= 0 AND ${t.retainedUntil} > ${t.startedAt} AND ${t.retainedUntil} <= ${t.startedAt} + interval '30 days'`,
    ),
    check(
      'chat_participants',
      sql`${t.firstGuestId} IS NULL OR ${t.secondGuestId} IS NULL OR ${t.firstGuestId} <> ${t.secondGuestId}`,
    ),
    check(
      'chat_delivered_bounds',
      sql`${t.deliveredCount} BETWEEN 0 AND ${t.messageCount}`,
    ),
    check('chat_mode', sql`${t.retentionMode} IN ('disabled','moderation')`),
  ],
);
export const messages = pgTable(
  'messages',
  {
    id: uuid('id').primaryKey(),
    chatSessionId: uuid('chat_session_id')
      .notNull()
      .references(() => chatSessions.id, { onDelete: 'cascade' }),
    senderGuestId: uuid('sender_guest_id').references(() => guestSessions.id, {
      onDelete: 'cascade',
    }),
    sentAt: time('sent_at').notNull(),
    expiresAt: time('expires_at').notNull(),
    ciphertext: text('ciphertext').notNull(),
    keyId: text('key_id').notNull(),
  },
  (t) => [
    index('message_expiry_idx').on(t.expiresAt),
    index('message_chat_time_idx').on(t.chatSessionId, t.sentAt, t.id),
    check(
      'message_bounds',
      sql`${t.expiresAt} > ${t.sentAt} AND ${t.expiresAt} <= ${t.sentAt} + interval '72 hours' AND octet_length(${t.ciphertext}) BETWEEN 1 AND 24000 AND length(${t.keyId}) = 64`,
    ),
  ],
);
export const reports = pgTable(
  'reports',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    chatSessionId: uuid('chat_session_id').references(() => chatSessions.id, {
      onDelete: 'set null',
    }),
    savedConversationId: uuid('saved_conversation_id').references(
      () => savedConversations.id,
      { onDelete: 'set null' },
    ),
    reporterIdentityId: uuid('reporter_identity_id').references(
      () => savedIdentities.id,
      { onDelete: 'set null' },
    ),
    targetIdentityId: uuid('target_identity_id').references(
      () => savedIdentities.id,
      { onDelete: 'set null' },
    ),
    reporterGuestId: uuid('reporter_guest_id').references(
      () => guestSessions.id,
      { onDelete: 'set null' },
    ),
    targetGuestId: uuid('target_guest_id').references(() => guestSessions.id, {
      onDelete: 'set null',
    }),
    reason: text('reason', {
      enum: REPORT_REASONS,
    }).notNull(),
    status: text('status', { enum: ['open', 'under_review', 'resolved'] })
      .notNull()
      .default('open'),
    assignedAdminId: uuid('assigned_admin_id').references(() => admins.id, {
      onDelete: 'set null',
    }),
    severity: text('severity', { enum: ['low', 'medium', 'high', 'critical'] })
      .notNull()
      .default('medium'),
    detailsCiphertext: text('details_ciphertext'),
    detailsKeyId: text('details_key_id'),
    notesCiphertext: text('notes_ciphertext'),
    notesKeyId: text('notes_key_id'),
    evidenceCiphertext: text('evidence_ciphertext'),
    evidenceKeyId: text('evidence_key_id'),
    decision: text('decision', {
      enum: ['dismissed', 'warned', 'restricted', 'banned'],
    }),
    decidedBy: uuid('decided_by').references(() => admins.id, {
      onDelete: 'set null',
    }),
    decidedAt: time('decided_at'),
    createdAt: time('created_at').notNull().defaultNow(),
    expiresAt: time('expires_at').notNull(),
  },
  (t) => [
    index('report_expiry_idx').on(t.expiresAt),
    check(
      'evidence_bounds',
      sql`(${t.evidenceCiphertext} IS NULL AND ${t.evidenceKeyId} IS NULL) OR (${t.evidenceCiphertext} IS NOT NULL AND ${t.evidenceKeyId} IS NOT NULL AND octet_length(${t.evidenceCiphertext}) BETWEEN 1 AND 16000 AND length(${t.evidenceKeyId})=64)`,
    ),
    index('report_severity_idx').on(t.severity, t.createdAt),
    check(
      'report_safety_bounds',
      sql`${t.severity} IN ('low','medium','high','critical') AND ((${t.detailsCiphertext} IS NULL AND ${t.detailsKeyId} IS NULL) OR (${t.detailsCiphertext} IS NOT NULL AND ${t.detailsKeyId} IS NOT NULL AND octet_length(${t.detailsCiphertext}) BETWEEN 1 AND 8000 AND length(${t.detailsKeyId})=64)) AND ((${t.notesCiphertext} IS NULL AND ${t.notesKeyId} IS NULL) OR (${t.notesCiphertext} IS NOT NULL AND ${t.notesKeyId} IS NOT NULL AND octet_length(${t.notesCiphertext}) BETWEEN 1 AND 48000 AND length(${t.notesKeyId})=64))`,
    ),
    index('report_review_idx').on(t.status, t.assignedAdminId),
    index('report_chat_idx').on(t.chatSessionId),
    check(
      'report_values',
      sql`${t.reason} IN ('harassment','sexual-harassment','threats','hate-speech','spam','private-information','impersonation','other') AND ${t.status} IN ('open','under_review','resolved') AND (${t.decision} IS NULL OR ${t.decision} IN ('dismissed','warned','restricted','banned')) AND (${t.reporterGuestId} IS NULL OR ${t.targetGuestId} IS NULL OR ${t.reporterGuestId} <> ${t.targetGuestId}) AND ${t.expiresAt} > ${t.createdAt} AND ${t.expiresAt} <= ${t.createdAt} + interval '30 days'`,
    ),
  ],
);
export const blockedSessions = pgTable(
  'blocked_sessions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    blockerId: uuid('blocker_id')
      .notNull()
      .references(() => guestSessions.id, { onDelete: 'cascade' }),
    blockedId: uuid('blocked_id')
      .notNull()
      .references(() => guestSessions.id, { onDelete: 'cascade' }),
    createdAt: time('created_at').notNull().defaultNow(),
    expiresAt: time('expires_at').notNull(),
  },
  (t) => [
    uniqueIndex('blocked_pair_idx').on(t.blockerId, t.blockedId),
    index('blocked_reverse_idx').on(t.blockedId),
    index('blocked_expiry_idx').on(t.expiresAt),
    check(
      'blocked_values',
      sql`${t.blockerId} <> ${t.blockedId} AND ${t.expiresAt} > ${t.createdAt} AND ${t.expiresAt} <= ${t.createdAt} + interval '7 days'`,
    ),
  ],
);
export const bans = pgTable(
  'bans',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    guestSessionId: uuid('guest_session_id')
      .notNull()
      .references(() => guestSessions.id, { onDelete: 'cascade' }),
    reportId: uuid('report_id').references(() => reports.id, {
      onDelete: 'set null',
    }),
    createdBy: uuid('created_by').references(() => admins.id, {
      onDelete: 'set null',
    }),
    automatic: boolean('automatic').notNull().default(false),
    reason: text('reason').notNull(),
    createdAt: time('created_at').notNull().defaultNow(),
    expiresAt: time('expires_at').notNull(),
    revokedAt: time('revoked_at'),
  },
  (t) => [
    index('ban_subject_idx').on(t.guestSessionId, t.expiresAt),
    index('ban_expiry_idx').on(t.expiresAt),
    check(
      'ban_bounds',
      sql`length(${t.reason}) BETWEEN 1 AND 64 AND ${t.expiresAt} > ${t.createdAt} AND ${t.expiresAt} <= ${t.createdAt} + interval '30 days'`,
    ),
  ],
);
export const adminSessions = pgTable(
  'admin_sessions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    adminId: uuid('admin_id')
      .notNull()
      .references(() => admins.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull(),
    createdAt: time('created_at').notNull().defaultNow(),
    expiresAt: time('expires_at').notNull(),
  },
  (t) => [
    uniqueIndex('admin_token_idx').on(t.tokenHash),
    index('admin_session_expiry_idx').on(t.expiresAt),
    index('admin_session_actor_idx').on(t.adminId),
    check(
      'admin_session_bounds',
      sql`length(${t.tokenHash}) = 64 AND ${t.expiresAt} > ${t.createdAt} AND ${t.expiresAt} <= ${t.createdAt} + interval '12 hours'`,
    ),
  ],
);
export const auditLogs = pgTable(
  'audit_logs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    actorId: uuid('actor_id').references(() => admins.id, {
      onDelete: 'set null',
    }),
    reportId: uuid('report_id').references(() => reports.id, {
      onDelete: 'set null',
    }),
    action: text('action', {
      enum: [
        'content_access',
        'content_access_denied',
        'report_decision',
        'report_assigned',
        'admin_created',
        'settings_updated',
        'login',
        'logout',
        'ban_created',
        'ban_revoked',
        'data_deleted',
        'totp_reset',
        'automatic_restriction',
        'report_triaged',
        'moderator_note',
      ],
    }).notNull(),
    purpose: text('purpose', {
      enum: ['investigate_report', 'moderate_report', 'operator_setup'],
    }).notNull(),
    outcome: text('outcome', {
      enum: ['allowed', 'denied', 'error'],
    }).notNull(),
    details: jsonb('details'),
    target: text('target'),
    reason: text('reason'),
    createdAt: time('created_at').notNull().defaultNow(),
    expiresAt: time('expires_at').notNull(),
  },
  (t) => [
    index('audit_expiry_idx').on(t.expiresAt),
    check(
      'audit_metadata_bounds',
      sql`(${t.target} IS NULL OR length(${t.target})<=128) AND (${t.reason} IS NULL OR length(${t.reason})<=64) AND (${t.details} IS NULL OR octet_length(${t.details}::text)<=8192)`,
    ),
    index('audit_actor_idx').on(t.actorId, t.createdAt),
    check(
      'audit_bounds',
      sql`${t.expiresAt} > ${t.createdAt} AND ${t.expiresAt} <= ${t.createdAt} + interval '365 days' AND ${t.action} IN ('content_access','content_access_denied','report_decision','report_assigned','admin_created','settings_updated','login','logout','ban_created','ban_revoked','data_deleted','totp_reset','automatic_restriction','report_triaged','moderator_note') AND ${t.purpose} IN ('investigate_report','moderate_report','operator_setup') AND ${t.outcome} IN ('allowed','denied','error')`,
    ),
  ],
);
export const dailyAnalytics = pgTable(
  'daily_analytics',
  {
    day: date('day').primaryKey(),
    activeGuestCount: integer('active_guest_count').notNull().default(0),
    peakConcurrency: integer('peak_concurrency').notNull().default(0),
    guestCount: integer('guest_count').notNull().default(0),
    chatCount: integer('chat_count').notNull().default(0),
    messageCount: integer('message_count').notNull().default(0),
    reportCount: integer('report_count').notNull().default(0),
    durationSeconds: integer('duration_seconds').notNull().default(0),
  },
  (t) => [
    check(
      'analytics_bounds',
      sql`${t.day} BETWEEN '2020-01-01'::date AND '2100-01-01'::date AND ${t.activeGuestCount} >= 0 AND ${t.peakConcurrency} >= 0 AND ${t.guestCount} >= 0 AND ${t.chatCount} >= 0 AND ${t.messageCount} >= 0 AND ${t.reportCount} >= 0 AND ${t.durationSeconds} >= 0`,
    ),
  ],
);
export const settings = pgTable(
  'settings',
  {
    key: text('key').primaryKey(),
    value: jsonb('value').notNull(),
    updatedAt: time('updated_at').notNull().defaultNow(),
  },
  (t) => [
    check(
      'settings_bounds',
      sql`${t.key} IN ('retention_policy','capacity','platform','analytics_recovery') AND octet_length(${t.value}::text) <= 8192`,
    ),
  ],
);

// Persistent identities are independent from short-lived live-chat credentials.
export const savedIdentities = pgTable(
  'saved_identities',
  {
    id: uuid('id').primaryKey(),
    createdAt: time('created_at').notNull(),
    expiresAt: time('expires_at').notNull(),
    policyVersion: text('policy_version').notNull(),
    bannedUntil: time('banned_until'),
  },
  (t) => [
    index('saved_identity_expiry').on(t.expiresAt),
    check(
      'saved_identity_bounds',
      sql`${t.expiresAt}>${t.createdAt} AND ${t.expiresAt}<=${t.createdAt}+interval '90 days'`,
    ),
  ],
);
export const savedCredentials = pgTable(
  'saved_credentials',
  {
    tokenHash: text('token_hash').primaryKey(),
    identityId: uuid('identity_id')
      .notNull()
      .references(() => savedIdentities.id, { onDelete: 'cascade' }),
    deviceId: uuid('device_id').notNull(),
    expiresAt: time('expires_at').notNull(),
  },
  (t) => [
    index('saved_credential_identity').on(t.identityId),
    check('saved_token_bounds', sql`length(${t.tokenHash})=64`),
  ],
);
export const savedGuestBindings = pgTable(
  'saved_guest_bindings',
  {
    guestId: uuid('guest_id')
      .primaryKey()
      .references(() => guestSessions.id, { onDelete: 'cascade' }),
    identityId: uuid('identity_id')
      .notNull()
      .references(() => savedIdentities.id, { onDelete: 'cascade' }),
  },
  (t) => [index('saved_binding_identity').on(t.identityId)],
);
export const savedLinks = pgTable(
  'saved_links',
  {
    owner: uuid('owner')
      .notNull()
      .references(() => savedIdentities.id, { onDelete: 'cascade' }),
    peer: uuid('peer')
      .notNull()
      .references(() => savedIdentities.id, { onDelete: 'cascade' }),
    nickname: text('nickname').notNull(),
    keyId: text('key_id').notNull(),
    blocked: boolean('blocked').notNull().default(false),
  },
  (t) => [
    uniqueIndex('saved_link_pair').on(t.owner, t.peer),
    index('saved_link_peer').on(t.peer),
    check(
      'saved_link_bounds',
      sql`${t.owner}<>${t.peer} AND octet_length(${t.nickname})<=1024 AND length(${t.keyId})=64`,
    ),
  ],
);
export const savedConversations = pgTable(
  'saved_conversations',
  {
    id: uuid('id').primaryKey(),
    first: uuid('first')
      .notNull()
      .references(() => savedIdentities.id, { onDelete: 'cascade' }),
    second: uuid('second')
      .notNull()
      .references(() => savedIdentities.id, { onDelete: 'cascade' }),
    startedAt: time('started_at').notNull(),
    endedAt: time('ended_at'),
    expiresAt: time('expires_at').notNull(),
  },
  (t) => [
    index('saved_conversation_first').on(t.first),
    index('saved_conversation_second').on(t.second),
    index('saved_conversation_expiry').on(t.expiresAt),
    check(
      'saved_conversation_bounds',
      sql`${t.first}<>${t.second} AND ${t.expiresAt}>${t.startedAt} AND ${t.expiresAt}<=${t.startedAt}+interval '30 days'`,
    ),
  ],
);
export const savedMessages = pgTable(
  'saved_messages',
  {
    id: uuid('id').primaryKey(),
    conversationId: uuid('conversation_id')
      .notNull()
      .references(() => savedConversations.id, { onDelete: 'cascade' }),
    sender: uuid('sender')
      .notNull()
      .references(() => savedIdentities.id, { onDelete: 'cascade' }),
    recipient: uuid('recipient')
      .notNull()
      .references(() => savedIdentities.id, { onDelete: 'cascade' }),
    ciphertext: text('ciphertext').notNull(),
    keyId: text('key_id').notNull(),
    sentAt: time('sent_at').notNull(),
    deliveredAt: time('delivered_at'),
    readAt: time('read_at'),
  },
  (t) => [
    index('saved_message_conversation').on(t.conversationId, t.sentAt, t.id),
    check(
      'saved_message_bounds',
      sql`${t.sender}<>${t.recipient} AND octet_length(${t.ciphertext}) BETWEEN 1 AND 24000 AND length(${t.keyId})=64 AND (${t.deliveredAt} IS NULL OR ${t.deliveredAt}>=${t.sentAt}) AND (${t.readAt} IS NULL OR (${t.deliveredAt} IS NOT NULL AND ${t.readAt}>=${t.deliveredAt}))`,
    ),
  ],
).enableRLS();
export const savedSecurity = pgTable(
  'saved_security',
  {
    id: uuid('id').primaryKey(),
    identityId: uuid('identity_id')
      .notNull()
      .references(() => savedIdentities.id, { onDelete: 'cascade' }),
    deviceId: uuid('device_id').notNull(),
    ciphertext: text('ciphertext').notNull(),
    keyId: text('key_id').notNull(),
    firstActive: time('first_active').notNull(),
    lastActive: time('last_active').notNull(),
    expiresAt: time('expires_at').notNull(),
  },
  (t) => [
    index('saved_security_identity').on(t.identityId),
    index('saved_security_expiry').on(t.expiresAt),
    check(
      'saved_security_bounds',
      sql`${t.lastActive}>=${t.firstActive} AND ${t.expiresAt}>${t.firstActive} AND ${t.expiresAt}<=${t.firstActive}+interval '7 days' AND octet_length(${t.ciphertext}) BETWEEN 1 AND 4096 AND length(${t.keyId})=64`,
    ),
  ],
).enableRLS();
export const savedInvitations = pgTable(
  'saved_invitations',
  {
    id: uuid('id').primaryKey(),
    sender: uuid('sender')
      .notNull()
      .references(() => savedIdentities.id, { onDelete: 'cascade' }),
    recipient: uuid('recipient')
      .notNull()
      .references(() => savedIdentities.id, { onDelete: 'cascade' }),
    createdAt: time('created_at').notNull(),
    expiresAt: time('expires_at').notNull(),
  },
  (t) => [
    uniqueIndex('saved_invitation_pair').on(t.sender, t.recipient),
    index('saved_invitation_recipient').on(t.recipient),
    check(
      'saved_invitation_bounds',
      sql`${t.sender}<>${t.recipient} AND ${t.expiresAt}>${t.createdAt} AND ${t.expiresAt}<=${t.createdAt}+interval '60 seconds'`,
    ),
  ],
);

// Bounded non-identifying rollups; lifetime is one fixed row, not an event ledger.
export const analyticsBuckets = pgTable(
  'analytics_buckets',
  {
    kind: text('kind', { enum: ['hour', 'day', 'lifetime'] }).notNull(),
    bucket: time('bucket').notNull(),
    observedFrom: time('observed_from').notNull().defaultNow(),
    peak_concurrency: integer('peak_concurrency').notNull().default(0),
    visits: bigint('visits', { mode: 'number' }).notNull().default(0),
    guest_sessions: bigint('guest_sessions', { mode: 'number' })
      .notNull()
      .default(0),
    new_sessions: bigint('new_sessions', { mode: 'number' })
      .notNull()
      .default(0),
    returning_sessions: bigint('returning_sessions', { mode: 'number' })
      .notNull()
      .default(0),
    mobile_visits: bigint('mobile_visits', { mode: 'number' })
      .notNull()
      .default(0),
    desktop_visits: bigint('desktop_visits', { mode: 'number' })
      .notNull()
      .default(0),
    tablet_visits: bigint('tablet_visits', { mode: 'number' })
      .notNull()
      .default(0),
    unknown_visits: bigint('unknown_visits', { mode: 'number' })
      .notNull()
      .default(0),
    conversations_started: bigint('conversations_started', { mode: 'number' })
      .notNull()
      .default(0),
    conversations_ended: bigint('conversations_ended', { mode: 'number' })
      .notNull()
      .default(0),
    successful_conversations: bigint('successful_conversations', {
      mode: 'number',
    })
      .notNull()
      .default(0),
    accepted_messages: bigint('accepted_messages', { mode: 'number' })
      .notNull()
      .default(0),
    delivered_messages: bigint('delivered_messages', { mode: 'number' })
      .notNull()
      .default(0),
    read_messages: bigint('read_messages', { mode: 'number' })
      .notNull()
      .default(0),
    match_attempts: bigint('match_attempts', { mode: 'number' })
      .notNull()
      .default(0),
    failed_matches: bigint('failed_matches', { mode: 'number' })
      .notNull()
      .default(0),
    wait_total_ms: bigint('wait_total_ms', { mode: 'number' })
      .notNull()
      .default(0),
    wait_samples: bigint('wait_samples', { mode: 'number' })
      .notNull()
      .default(0),
    duration_seconds: bigint('duration_seconds', { mode: 'number' })
      .notNull()
      .default(0),
    duration_samples: bigint('duration_samples', { mode: 'number' })
      .notNull()
      .default(0),
    reports: bigint('reports', { mode: 'number' }).notNull().default(0),
    restrictions: bigint('restrictions', { mode: 'number' })
      .notNull()
      .default(0),
    resolved_reports: bigint('resolved_reports', { mode: 'number' })
      .notNull()
      .default(0),
    longest_duration_seconds: integer('longest_duration_seconds')
      .notNull()
      .default(0),
    max_conversation_messages: integer('max_conversation_messages')
      .notNull()
      .default(0),
    dur_under_30s: bigint('dur_under_30s', { mode: 'number' })
      .notNull()
      .default(0),
    dur_30_60s: bigint('dur_30_60s', { mode: 'number' }).notNull().default(0),
    dur_1_5m: bigint('dur_1_5m', { mode: 'number' }).notNull().default(0),
    dur_5_15m: bigint('dur_5_15m', { mode: 'number' }).notNull().default(0),
    dur_15_30m: bigint('dur_15_30m', { mode: 'number' }).notNull().default(0),
    dur_30_60m: bigint('dur_30_60m', { mode: 'number' }).notNull().default(0),
    dur_over_60m: bigint('dur_over_60m', { mode: 'number' })
      .notNull()
      .default(0),
    geo_domestic_visits: bigint('geo_domestic_visits', { mode: 'number' })
      .notNull()
      .default(0),
    geo_international_visits: bigint('geo_international_visits', {
      mode: 'number',
    })
      .notNull()
      .default(0),
    geo_unknown_visits: bigint('geo_unknown_visits', { mode: 'number' })
      .notNull()
      .default(0),
    geo_domestic_conversations: bigint('geo_domestic_conversations', {
      mode: 'number',
    })
      .notNull()
      .default(0),
    geo_international_conversations: bigint('geo_international_conversations', {
      mode: 'number',
    })
      .notNull()
      .default(0),
    geo_unknown_conversations: bigint('geo_unknown_conversations', {
      mode: 'number',
    })
      .notNull()
      .default(0),
    os_android: bigint('os_android', { mode: 'number' }).notNull().default(0),
    os_ios: bigint('os_ios', { mode: 'number' }).notNull().default(0),
    os_windows: bigint('os_windows', { mode: 'number' }).notNull().default(0),
    os_linux: bigint('os_linux', { mode: 'number' }).notNull().default(0),
    os_macos: bigint('os_macos', { mode: 'number' }).notNull().default(0),
    os_other: bigint('os_other', { mode: 'number' }).notNull().default(0),
    browser_chrome: bigint('browser_chrome', { mode: 'number' })
      .notNull()
      .default(0),
    browser_safari: bigint('browser_safari', { mode: 'number' })
      .notNull()
      .default(0),
    browser_firefox: bigint('browser_firefox', { mode: 'number' })
      .notNull()
      .default(0),
    browser_edge: bigint('browser_edge', { mode: 'number' })
      .notNull()
      .default(0),
    browser_samsung: bigint('browser_samsung', { mode: 'number' })
      .notNull()
      .default(0),
    browser_opera: bigint('browser_opera', { mode: 'number' })
      .notNull()
      .default(0),
    browser_facebook: bigint('browser_facebook', { mode: 'number' })
      .notNull()
      .default(0),
    browser_messenger: bigint('browser_messenger', { mode: 'number' })
      .notNull()
      .default(0),
    browser_other: bigint('browser_other', { mode: 'number' })
      .notNull()
      .default(0),
    screen_small: bigint('screen_small', { mode: 'number' })
      .notNull()
      .default(0),
    screen_medium: bigint('screen_medium', { mode: 'number' })
      .notNull()
      .default(0),
    screen_large: bigint('screen_large', { mode: 'number' })
      .notNull()
      .default(0),
    screen_desktop: bigint('screen_desktop', { mode: 'number' })
      .notNull()
      .default(0),
    screen_wide: bigint('screen_wide', { mode: 'number' }).notNull().default(0),
    mode_pwa: bigint('mode_pwa', { mode: 'number' }).notNull().default(0),
    mode_browser: bigint('mode_browser', { mode: 'number' })
      .notNull()
      .default(0),
  },
  (t) => [
    primaryKey({ columns: [t.kind, t.bucket] }),
    check(
      'analytics_bucket_kind',
      sql`${t.kind} IN ('hour','day','lifetime') AND (${t.kind}<>'lifetime' OR ${t.bucket}='2000-01-01T00:00:00Z'::timestamptz) AND (${t.kind}='lifetime' OR ${t.bucket} BETWEEN '2020-01-01'::timestamptz AND '2100-01-01'::timestamptz)`,
    ),
    check(
      'analytics_bucket_alignment',
      sql`(${t.kind}<>'hour' OR date_trunc('hour',${t.bucket} AT TIME ZONE 'UTC')=${t.bucket} AT TIME ZONE 'UTC') AND (${t.kind}<>'day' OR date_trunc('day',${t.bucket} AT TIME ZONE 'Asia/Dhaka')=${t.bucket} AT TIME ZONE 'Asia/Dhaka')`,
    ),
    check(
      'analytics_counter_bounds',
      sql`${t.peak_concurrency} BETWEEN 0 AND 2000 AND ${t.visits} BETWEEN 0 AND 9007199254740991 AND ${t.guest_sessions} BETWEEN 0 AND 9007199254740991 AND ${t.new_sessions} BETWEEN 0 AND 9007199254740991 AND ${t.returning_sessions} BETWEEN 0 AND 9007199254740991 AND ${t.mobile_visits} BETWEEN 0 AND 9007199254740991 AND ${t.desktop_visits} BETWEEN 0 AND 9007199254740991 AND ${t.tablet_visits} BETWEEN 0 AND 9007199254740991 AND ${t.unknown_visits} BETWEEN 0 AND 9007199254740991 AND ${t.conversations_started} BETWEEN 0 AND 9007199254740991 AND ${t.conversations_ended} BETWEEN 0 AND 9007199254740991 AND ${t.successful_conversations} BETWEEN 0 AND 9007199254740991 AND ${t.accepted_messages} BETWEEN 0 AND 9007199254740991 AND ${t.delivered_messages} BETWEEN 0 AND 9007199254740991 AND ${t.read_messages} BETWEEN 0 AND 9007199254740991 AND ${t.match_attempts} BETWEEN 0 AND 9007199254740991 AND ${t.failed_matches} BETWEEN 0 AND 9007199254740991 AND ${t.wait_total_ms} BETWEEN 0 AND 9007199254740991 AND ${t.wait_samples} BETWEEN 0 AND 9007199254740991 AND ${t.duration_seconds} BETWEEN 0 AND 9007199254740991 AND ${t.duration_samples} BETWEEN 0 AND 9007199254740991 AND ${t.reports} BETWEEN 0 AND 9007199254740991 AND ${t.restrictions} BETWEEN 0 AND 9007199254740991 AND ${t.resolved_reports} BETWEEN 0 AND 9007199254740991`,
    ),
    check(
      'analytics_extended_bounds',
      sql`${t.longest_duration_seconds} BETWEEN 0 AND 8640000 AND ${t.max_conversation_messages} BETWEEN 0 AND 100000 AND ${t.dur_under_30s} BETWEEN 0 AND 9007199254740991 AND ${t.dur_30_60s} BETWEEN 0 AND 9007199254740991 AND ${t.dur_1_5m} BETWEEN 0 AND 9007199254740991 AND ${t.dur_5_15m} BETWEEN 0 AND 9007199254740991 AND ${t.dur_15_30m} BETWEEN 0 AND 9007199254740991 AND ${t.dur_30_60m} BETWEEN 0 AND 9007199254740991 AND ${t.dur_over_60m} BETWEEN 0 AND 9007199254740991 AND ${t.geo_domestic_visits} BETWEEN 0 AND 9007199254740991 AND ${t.geo_international_visits} BETWEEN 0 AND 9007199254740991 AND ${t.geo_unknown_visits} BETWEEN 0 AND 9007199254740991 AND ${t.geo_domestic_conversations} BETWEEN 0 AND 9007199254740991 AND ${t.geo_international_conversations} BETWEEN 0 AND 9007199254740991 AND ${t.geo_unknown_conversations} BETWEEN 0 AND 9007199254740991 AND ${t.os_android} BETWEEN 0 AND 9007199254740991 AND ${t.os_ios} BETWEEN 0 AND 9007199254740991 AND ${t.os_windows} BETWEEN 0 AND 9007199254740991 AND ${t.os_linux} BETWEEN 0 AND 9007199254740991 AND ${t.os_macos} BETWEEN 0 AND 9007199254740991 AND ${t.os_other} BETWEEN 0 AND 9007199254740991 AND ${t.browser_chrome} BETWEEN 0 AND 9007199254740991 AND ${t.browser_safari} BETWEEN 0 AND 9007199254740991 AND ${t.browser_firefox} BETWEEN 0 AND 9007199254740991 AND ${t.browser_edge} BETWEEN 0 AND 9007199254740991 AND ${t.browser_samsung} BETWEEN 0 AND 9007199254740991 AND ${t.browser_opera} BETWEEN 0 AND 9007199254740991 AND ${t.browser_facebook} BETWEEN 0 AND 9007199254740991 AND ${t.browser_messenger} BETWEEN 0 AND 9007199254740991 AND ${t.browser_other} BETWEEN 0 AND 9007199254740991 AND ${t.screen_small} BETWEEN 0 AND 9007199254740991 AND ${t.screen_medium} BETWEEN 0 AND 9007199254740991 AND ${t.screen_large} BETWEEN 0 AND 9007199254740991 AND ${t.screen_desktop} BETWEEN 0 AND 9007199254740991 AND ${t.screen_wide} BETWEEN 0 AND 9007199254740991 AND ${t.mode_pwa} BETWEEN 0 AND 9007199254740991 AND ${t.mode_browser} BETWEEN 0 AND 9007199254740991`,
    ),
  ],
);

// Approximate non-identifying geographical aggregates; no raw IPs, GPS coordinates or visitor IDs.
export const analyticsGeo = pgTable(
  'analytics_geo',
  {
    kind: text('kind', { enum: ['day', 'lifetime'] }).notNull(),
    bucket: time('bucket').notNull(),
    dimension: text('dimension', {
      enum: ['country', 'region', 'city', 'bd_district'],
    }).notNull(),
    countryCode: text('country_code').notNull(),
    label: text('label').notNull(),
    visits: bigint('visits', { mode: 'number' }).notNull().default(0),
    conversations: bigint('conversations', { mode: 'number' })
      .notNull()
      .default(0),
  },
  (t) => [
    primaryKey({
      columns: [t.kind, t.bucket, t.dimension, t.countryCode, t.label],
    }),
    index('analytics_geo_lookup_idx').on(t.kind, t.dimension, t.bucket),
    check(
      'analytics_geo_kind',
      sql`${t.kind} IN ('day','lifetime') AND (${t.kind}<>'lifetime' OR ${t.bucket}='2000-01-01T00:00:00Z'::timestamptz) AND (${t.kind}='lifetime' OR (${t.bucket} BETWEEN '2020-01-01'::timestamptz AND '2100-01-01'::timestamptz AND date_trunc('day',${t.bucket} AT TIME ZONE 'Asia/Dhaka')=${t.bucket} AT TIME ZONE 'Asia/Dhaka'))`,
    ),
    check(
      'analytics_geo_dimension',
      sql`${t.dimension} IN ('country','region','city','bd_district') AND ${t.countryCode} ~ '^[A-Z]{2}$' AND length(${t.label}) BETWEEN 1 AND 80`,
    ),
    check(
      'analytics_geo_bounds',
      sql`${t.visits} BETWEEN 0 AND 9007199254740991 AND ${t.conversations} BETWEEN 0 AND 9007199254740991`,
    ),
  ],
);
