import {
  addCounts,
  addGeoCounts,
  cleanupCounts,
  type GeoBatchItem,
} from '../modules/analytics/store.js';
import { recoverHistoricalAnalytics } from '../modules/analytics/recovery.js';
import { durationBin, type Delta } from '../modules/analytics/metrics.js';
import { databaseDate } from './timestamps.js';
import { reportSeverity } from '../modules/moderation/service.js';
import { and, eq, gt, isNull, sql } from 'drizzle-orm';
import { randomBytes } from 'node:crypto';
import type { Database } from './client.js';
import * as s from './schema.js';
import type { Environment } from '../config/env.js';
import type { GuestSession } from '../modules/guests/store.js';
import type { Conversation } from '../modules/chat/service.js';
import { retentionPolicy } from './policy.js';
import {
  encryptContent,
  decryptContent,
  hashPassword,
  verifyPassword,
  tokenHash,
} from './crypto.js';
import { verifyTotp } from '../modules/administration/totp.js';
import { AppError } from '../core/errors.js';
const days = (value: number) => value * 86400000;
type Executor = Pick<Database, 'execute'>;
export class Repository {
  readonly policy;
  constructor(
    readonly db: Database,
    readonly env: Environment,
  ) {
    this.policy = retentionPolicy(env);
  }
  private async aggregate(
    tx: Executor,
    at: Date,
    column:
      | 'guest_count'
      | 'chat_count'
      | 'message_count'
      | 'report_count'
      | 'duration_seconds',
    amount = 1,
  ) {
    const day = at.toISOString().slice(0, 10);
    const fields = {
      guest_count: s.dailyAnalytics.guestCount,
      chat_count: s.dailyAnalytics.chatCount,
      message_count: s.dailyAnalytics.messageCount,
      report_count: s.dailyAnalytics.reportCount,
      duration_seconds: s.dailyAnalytics.durationSeconds,
    };
    // Identifiers come from a fixed server-side allowlist; all values are bound parameters.
    await tx.execute(
      sql`INSERT INTO daily_analytics (day,${sql.identifier(column)}) VALUES (${day},${amount}) ON CONFLICT(day) DO UPDATE SET ${sql.identifier(column)} = least(2147483647,${fields[column]}::bigint + ${amount})`,
    );
  }
  async configure() {
    await this.db
      .insert(s.settings)
      .values([
        { key: 'retention_policy', value: this.policy },
        {
          key: 'capacity',
          value: {
            maxRowsPerTable: this.env.DB_MAX_ROWS_PER_TABLE,
            messageRows: this.env.DB_MAX_MESSAGE_ROWS,
          },
        },
      ])
      .onConflictDoUpdate({
        target: s.settings.key,
        set: { value: sql`excluded.value`, updatedAt: new Date() },
      });
  }
  async initialize() {
    if (this.env.NODE_ENV === 'production') {
      const role = await this.db.execute<{ unsafe: boolean }>(
        sql`SELECT (rolsuper OR rolbypassrls) AS unsafe FROM pg_roles WHERE rolname=current_user`,
      );
      if (role.rows[0]?.unsafe !== false)
        throw new Error('Production database role must enforce row security');
    }
    await this.configure();
    await this.db.transaction(async (tx) => {
      // Close interrupted open conversations at their last observed activity and record their aggregates once.
      const interrupted = await tx.execute<{
        ended_at: Date | string;
        duration_seconds: number;
        message_count: number;
      }>(
        sql`UPDATE chat_sessions SET ended_at = last_activity_at, duration_seconds = greatest(0,floor(extract(epoch FROM(last_activity_at-started_at)))::integer), end_reason = 'restart' WHERE ended_at IS NULL RETURNING ended_at, duration_seconds, message_count`,
      );
      for (const row of interrupted.rows) {
        const duration = Math.max(0, Number(row.duration_seconds ?? 0));
        const messages = Math.max(0, Number(row.message_count ?? 0));
        await addCounts(
          tx,
          databaseDate(row.ended_at),
          {
            conversations_ended: 1,
            successful_conversations: messages > 0 ? 1 : 0,
            duration_seconds: duration,
            duration_samples: 1,
            [durationBin(duration)]: 1,
          },
          {
            longestDurationSeconds: Math.min(8640000, duration),
            maxConversationMessages: Math.min(100000, messages),
          },
        );
      }
      await recoverHistoricalAnalytics(tx);
      await addCounts(tx, new Date(), {});
    });
    await this.db
      .update(s.guestSessions)
      .set({ revokedAt: new Date() })
      .where(isNull(s.guestSessions.revokedAt));
    await this.cleanup();
  }
  async guest(session: GuestSession) {
    await this.db.transaction(async (tx) => {
      const inserted = await tx
        .insert(s.guestSessions)
        .values({
          id: session.id,
          createdAt: new Date(session.createdAt),
          expiresAt: new Date(session.expiresAt),
          absoluteExpiresAt: new Date(session.absoluteExpiresAt),
          retainedUntil: new Date(
            session.createdAt + days(this.env.GUEST_METADATA_RETENTION_DAYS),
          ),
          policyVersion: this.policy.version,
          lastActiveAt: new Date(session.createdAt),
        })
        .onConflictDoNothing()
        .returning({ id: s.guestSessions.id });
      if (inserted.length) {
        await this.aggregate(tx, new Date(session.createdAt), 'guest_count');
        await addCounts(tx, new Date(session.createdAt), {
          guest_sessions: 1,
          ...(this.env.SAVED_STRANGERS_ENABLED === 'true'
            ? {}
            : { new_sessions: 1 }),
        });
      } else
        await tx
          .update(s.guestSessions)
          .set({ expiresAt: new Date(session.expiresAt) })
          .where(eq(s.guestSessions.id, session.id));
    });
  }
  async touchGuest(id: string, concurrency = 0) {
    const today = new Date().toISOString().slice(0, 10);
    await this.db.transaction(async (tx) => {
      const [guest] = await tx
        .select({ day: s.guestSessions.lastActiveDay })
        .from(s.guestSessions)
        .where(eq(s.guestSessions.id, id))
        .for('update');
      if (!guest) return;
      await tx
        .update(s.guestSessions)
        .set({ lastActiveAt: new Date(), lastActiveDay: today })
        .where(eq(s.guestSessions.id, id));
      await tx.execute(
        sql`INSERT INTO daily_analytics(day,active_guest_count,peak_concurrency) VALUES(${today},${guest.day === today ? 0 : 1},${concurrency}) ON CONFLICT(day) DO UPDATE SET active_guest_count=least(2147483647,daily_analytics.active_guest_count+${guest.day === today ? 0 : 1}),peak_concurrency=greatest(daily_analytics.peak_concurrency,${concurrency})`,
      );
      await addCounts(tx, new Date(), {}, concurrency);
    });
  }
  async revoke(id: string) {
    await this.db
      .update(s.guestSessions)
      .set({ revokedAt: new Date() })
      .where(eq(s.guestSessions.id, id));
  }
  async startChat(room: Conversation, retain: boolean) {
    await this.db.transaction(async (tx) => {
      const inserted = await tx
        .insert(s.chatSessions)
        .values({
          id: room.id,
          firstGuestId: room.members[0],
          secondGuestId: room.members[1],
          startedAt: new Date(room.startedAt),
          lastActivityAt: new Date(room.startedAt),
          retentionMode: retain ? 'moderation' : 'disabled',
          policyVersion: this.policy.version,
          retainedUntil: new Date(
            room.startedAt + days(this.env.CHAT_METADATA_RETENTION_DAYS),
          ),
        })
        .onConflictDoNothing()
        .returning({ id: s.chatSessions.id });
      if (inserted.length) {
        await tx.execute(
          sql`UPDATE guest_sessions SET conversation_count=conversation_count+1,last_active_at=${new Date(room.startedAt)} WHERE id IN (${room.members[0]},${room.members[1]})`,
        );
        await this.aggregate(tx, new Date(room.startedAt), 'chat_count');
        await addCounts(tx, new Date(room.startedAt), {
          conversations_started: 1,
        });
      }
    });
  }
  async endChat(room: Conversation, at: number, reason: string) {
    await this.db.transaction(async (tx) => {
      const duration = Math.max(0, Math.floor((at - room.startedAt) / 1000));
      const changed = await tx
        .update(s.chatSessions)
        .set({
          endedAt: new Date(at),
          durationSeconds: duration,
          endReason: reason,
        })
        .where(
          and(eq(s.chatSessions.id, room.id), isNull(s.chatSessions.endedAt)),
        )
        .returning({
          id: s.chatSessions.id,
          messages: s.chatSessions.messageCount,
        });
      if (changed.length) {
        await this.aggregate(tx, new Date(at), 'duration_seconds', duration);
        await addCounts(
          tx,
          new Date(at),
          {
            conversations_ended: 1,
            successful_conversations: changed[0]!.messages > 0 ? 1 : 0,
            duration_seconds: duration,
            duration_samples: 1,
            [durationBin(duration)]: 1,
          },
          {
            longestDurationSeconds: Math.min(8640000, duration),
            maxConversationMessages: Math.min(100000, changed[0]!.messages),
          },
        );
      }
    });
  }
  async message(data: {
    id: string;
    room: Conversation;
    sender: string;
    sentAt: number;
    text: string;
    sequence: number;
    archive?: (tx: Executor) => Promise<void>;
  }) {
    await this.db.transaction(async (tx) => {
      const current = await tx
        .select({ count: s.chatSessions.messageCount })
        .from(s.chatSessions)
        .where(eq(s.chatSessions.id, data.room.id))
        .for('update');
      if (!current[0]) throw new Error('Conversation metadata unavailable');
      if (current[0].count >= data.sequence) return;
      if (current[0].count + 1 !== data.sequence)
        throw new AppError(503, 'CAPACITY');
      if (this.env.MESSAGE_RETENTION_MODE === 'moderation') {
        const room = await tx
          .select({
            mode: s.chatSessions.retentionMode,
            policy: s.chatSessions.policyVersion,
          })
          .from(s.chatSessions)
          .where(eq(s.chatSessions.id, data.room.id));
        if (
          room[0]?.mode !== 'moderation' ||
          room[0].policy !== this.policy.version
        )
          throw new AppError(403, 'POLICY_CHANGED');
        const encrypted = encryptContent(
          data.text,
          this.env.RETENTION_ENCRYPTION_KEY!,
        );
        await tx
          .insert(s.messages)
          .values({
            id: data.id,
            chatSessionId: data.room.id,
            senderGuestId: data.sender,
            sentAt: new Date(data.sentAt),
            expiresAt: new Date(
              data.sentAt +
                this.env.MODERATION_CONTENT_RETENTION_HOURS * 3600000,
            ),
            ...encrypted,
          })
          .onConflictDoNothing();
      }
      await data.archive?.(tx);
      const changed = await tx
        .update(s.chatSessions)
        .set({
          messageCount: data.sequence,
          lastActivityAt: new Date(data.sentAt),
        })
        .where(eq(s.chatSessions.id, data.room.id))
        .returning({ id: s.chatSessions.id });
      if (!changed.length) throw new Error('Conversation metadata unavailable');
      await tx.execute(
        sql`UPDATE guest_sessions SET message_count=message_count+1,last_active_at=${new Date(data.sentAt)} WHERE id=${data.sender}`,
      );
      await this.aggregate(tx, new Date(data.sentAt), 'message_count');
      await addCounts(
        tx,
        new Date(data.sentAt),
        { accepted_messages: 1 },
        { maxConversationMessages: Math.min(100000, data.sequence) },
      );
    });
  }
  async report(
    roomId: string,
    reporter: string,
    target: string,
    reason: typeof s.reports.$inferInsert.reason,
    evidence?: string,
    details?: string,
  ) {
    if (
      (evidence || details) &&
      (!this.env.ADMIN_ENCRYPTION_KEY ||
        (evidence?.length ?? 0) > 2000 ||
        (details?.length ?? 0) > 1000)
    )
      throw new AppError(400, 'INVALID_INPUT');
    const encrypted = evidence
      ? encryptContent(evidence, this.env.ADMIN_ENCRYPTION_KEY!)
      : null;
    const detailsEncrypted = details
      ? encryptContent(details, this.env.ADMIN_ENCRYPTION_KEY!)
      : null;
    return this.db.transaction(async (tx) => {
      const [report] = await tx
        .insert(s.reports)
        .values({
          chatSessionId: roomId,
          reporterGuestId: reporter,
          evidenceCiphertext: encrypted?.ciphertext,
          evidenceKeyId: encrypted?.keyId,
          detailsCiphertext: detailsEncrypted?.ciphertext,
          detailsKeyId: detailsEncrypted?.keyId,
          severity: reportSeverity(reason),
          targetGuestId: target,
          reason,
          expiresAt: new Date(
            Date.now() + days(this.env.REPORT_RETENTION_DAYS),
          ),
        })
        .returning({ id: s.reports.id });
      if (this.env.SAVED_STRANGERS_ENABLED === 'true')
        await tx.execute(
          sql`UPDATE reports r SET saved_conversation_id=c.id,reporter_identity_id=a.identity_id,target_identity_id=b.identity_id FROM saved_conversations c,saved_guest_bindings a,saved_guest_bindings b WHERE r.id=${report!.id} AND c.id=${roomId} AND a.guest_id=${reporter} AND b.guest_id=${target}`,
        );
      await this.aggregate(tx, new Date(), 'report_count');
      await addCounts(tx, new Date(), { reports: 1 });
      return report!.id;
    });
  }
  async block(first: GuestSession, second: GuestSession) {
    await this.db
      .insert(s.blockedSessions)
      .values({
        blockerId: first.id,
        blockedId: second.id,
        expiresAt: new Date(
          Math.min(first.absoluteExpiresAt, second.absoluteExpiresAt),
        ),
      })
      .onConflictDoNothing();
  }
  async activeBans() {
    return this.db
      .select({ id: s.bans.guestSessionId })
      .from(s.bans)
      .where(
        and(
          gt(s.bans.expiresAt, new Date()),
          isNull(s.bans.revokedAt),
          eq(s.bans.automatic, false),
        ),
      );
  }
  async automaticRestriction(id: string, until: number, reason: string) {
    if (until <= Date.now()) return;
    await this.db.transaction(async (tx) => {
      await tx.insert(s.bans).values({
        guestSessionId: id,
        reason: `automatic-${reason}`,
        automatic: true,
        expiresAt: new Date(until),
      });
      await tx.insert(s.auditLogs).values({
        action: 'automatic_restriction',
        purpose: 'moderate_report',
        outcome: 'allowed',
        target: id,
        reason,
        expiresAt: new Date(Date.now() + days(this.env.AUDIT_RETENTION_DAYS)),
      });
      await addCounts(tx, new Date(), { restrictions: 1 });
    });
  }
  private async audit(
    tx: Executor,
    actorId: string | null,
    reportId: string | null,
    action: typeof s.auditLogs.$inferInsert.action,
    purpose: typeof s.auditLogs.$inferInsert.purpose,
    outcome: typeof s.auditLogs.$inferInsert.outcome,
  ) {
    const result = await tx.execute<{ id: string }>(
      sql`INSERT INTO audit_logs (actor_id,report_id,action,purpose,outcome,expires_at) VALUES (${actorId},${reportId},${action},${purpose},${outcome},${new Date(Date.now() + days(this.env.AUDIT_RETENTION_DAYS))}) RETURNING id`,
    );
    return result.rows[0]!.id;
  }
  async createAdmin(
    username: string,
    password: string,
    role: typeof s.admins.$inferInsert.role = 'moderator',
    totpSecret?: string,
  ) {
    if (!/^[a-zA-Z0-9_.-]{3,64}$/.test(username))
      throw new Error('Invalid administrator username');
    if (
      totpSecret &&
      (!/^[A-Z2-7]{32}$/.test(totpSecret) || !this.env.ADMIN_ENCRYPTION_KEY)
    )
      throw new Error('TOTP configuration missing');
    const totpEncrypted = totpSecret
      ? encryptContent(totpSecret, this.env.ADMIN_ENCRYPTION_KEY!)
      : null;
    const passwordHash = await hashPassword(password);
    return this.db.transaction(async (tx) => {
      const [admin] = await tx
        .insert(s.admins)
        .values({
          username,
          passwordHash,
          role,
          totpSecret: totpEncrypted?.ciphertext,
          totpKeyId: totpEncrypted?.keyId,
        })
        .returning({ id: s.admins.id });
      await this.audit(
        tx,
        admin!.id,
        null,
        'admin_created',
        'operator_setup',
        'allowed',
      );
      return admin!.id;
    });
  }
  async authenticateAdmin(username: string, password: string, code?: string) {
    const [candidate] = await this.db
      .select()
      .from(s.admins)
      .where(eq(s.admins.username, username));
    const validPassword = await verifyPassword(
      password,
      candidate?.passwordHash ??
        `scrypt-v2:${'0'.repeat(32)}:${'0'.repeat(128)}`,
    );
    const upgradedHash =
      validPassword && candidate?.passwordHash.startsWith('scrypt:')
        ? await hashPassword(password)
        : undefined;
    const result = await this.db.transaction(async (tx) => {
      const [admin] = candidate
        ? await tx
            .select()
            .from(s.admins)
            .where(eq(s.admins.id, candidate.id))
            .for('update')
        : [];
      let valid = Boolean(
        admin?.active &&
        validPassword &&
        admin.passwordHash === candidate?.passwordHash,
      );
      let step: number | null = null;
      if (admin?.totpSecret) {
        try {
          step = verifyTotp(
            decryptContent(
              admin.totpSecret,
              admin.totpKeyId!,
              this.env.ADMIN_ENCRYPTION_KEY!,
            ),
            code ?? '',
            admin.totpLastStep,
          );
        } catch {
          valid = false;
        }
        valid = valid && step !== null;
      } else if (
        this.env.ADMIN_REQUIRE_TOTP === 'true' ||
        this.env.NODE_ENV === 'production'
      )
        valid = false;
      await this.audit(
        tx,
        admin?.id ?? null,
        null,
        'login',
        'operator_setup',
        valid ? 'allowed' : 'denied',
      );
      if (!valid || !admin) return null;
      if (upgradedHash)
        await tx
          .update(s.admins)
          .set({ passwordHash: upgradedHash })
          .where(eq(s.admins.id, admin.id));
      if (step !== null)
        await tx
          .update(s.admins)
          .set({ totpLastStep: step })
          .where(eq(s.admins.id, admin.id));
      const token = randomBytes(32).toString('base64url');
      await tx.insert(s.adminSessions).values({
        adminId: admin.id,
        tokenHash: tokenHash(token),
        expiresAt: new Date(Date.now() + this.env.ADMIN_SESSION_SECONDS * 1000),
      });
      return token;
    });
    if (!result) throw new AppError(401, 'UNAUTHORIZED');
    return result;
  }
  async adminIdentity(token: string) {
    if (!/^[\w-]{43}$/.test(token)) throw new AppError(401, 'UNAUTHORIZED');
    const rows = await this.db.execute<{
      id: string;
      username: string;
      role: 'administrator' | 'moderator' | 'auditor';
      expiresAt: string;
      totpEnabled: boolean;
    }>(
      sql`SELECT a.id,a.username,a.role,ss.expires_at AS "expiresAt",a.totp_secret IS NOT NULL AS "totpEnabled" FROM admins a JOIN admin_sessions ss ON ss.admin_id=a.id WHERE ss.token_hash=${tokenHash(token)} AND ss.expires_at>now() AND a.active LIMIT 1`,
    );
    if (!rows.rows[0]) throw new AppError(401, 'UNAUTHORIZED');
    return rows.rows[0];
  }
  async logoutAdmin(token: string) {
    await this.db.transaction(async (tx) => {
      const actor = await this.actor(tx, token);
      if (!actor) throw new AppError(401, 'UNAUTHORIZED');
      await this.audit(
        tx,
        actor.id,
        null,
        'logout',
        'operator_setup',
        'allowed',
      );
      await tx
        .delete(s.adminSessions)
        .where(eq(s.adminSessions.tokenHash, tokenHash(token)));
    });
  }
  async setAdminTotp(username: string, secret: string) {
    if (!/^[A-Z2-7]{32}$/.test(secret) || !this.env.ADMIN_ENCRYPTION_KEY)
      throw new Error('TOTP configuration missing');
    const encrypted = encryptContent(secret, this.env.ADMIN_ENCRYPTION_KEY);
    await this.db.transaction(async (tx) => {
      const [admin] = await tx
        .update(s.admins)
        .set({
          totpSecret: encrypted.ciphertext,
          totpKeyId: encrypted.keyId,
          totpLastStep: 0,
        })
        .where(eq(s.admins.username, username))
        .returning({ id: s.admins.id });
      if (!admin) throw new Error('Administrator missing');
      await tx
        .delete(s.adminSessions)
        .where(eq(s.adminSessions.adminId, admin.id));
      await this.audit(
        tx,
        admin.id,
        null,
        'totp_reset',
        'operator_setup',
        'allowed',
      );
    });
  }
  private async actor(tx: Executor, token: string) {
    if (!/^[\w-]{43}$/.test(token)) return undefined;
    const result = await tx.execute<{ id: string; role: string }>(
      sql`SELECT a.id,a.role FROM admins a JOIN admin_sessions ss ON ss.admin_id=a.id WHERE ss.token_hash=${tokenHash(token)} AND ss.expires_at>now() AND a.active LIMIT 1 FOR SHARE OF a,ss`,
    );
    return result.rows[0];
  }
  async assignReport(token: string, reportId: string) {
    const changed = await this.db.transaction(async (tx) => {
      const actor = await this.actor(tx, token);
      if (!actor || !['administrator', 'moderator'].includes(actor.role))
        return false;
      const rows = await tx
        .update(s.reports)
        .set({ assignedAdminId: actor.id, status: 'under_review' })
        .where(
          and(
            eq(s.reports.id, reportId),
            gt(s.reports.expiresAt, new Date()),
            eq(s.reports.status, 'open'),
          ),
        )
        .returning({ id: s.reports.id });
      if (!rows.length) return false;
      await this.audit(
        tx,
        actor.id,
        reportId,
        'report_assigned',
        'moderate_report',
        'allowed',
      );
      return true;
    });
    if (!changed) throw new AppError(403, 'FORBIDDEN');
  }
  async readContent(
    token: string,
    reportId: string,
    purpose: string,
    offset = 0,
  ) {
    if (!Number.isInteger(offset) || offset < 0 || offset > 5000)
      throw new AppError(400, 'INVALID_INPUT');
    const result = await this.db.transaction(async (tx) => {
      const actor = await this.actor(tx, token);
      const [report] = await tx
        .select()
        .from(s.reports)
        .where(eq(s.reports.id, reportId))
        .for('share');
      const allowed =
        purpose === 'investigate_report' &&
        this.env.MESSAGE_RETENTION_MODE === 'moderation' &&
        actor &&
        report &&
        report.expiresAt > new Date() &&
        report.status !== 'resolved' &&
        report.chatSessionId &&
        (actor.role === 'administrator' ||
          (actor.role === 'moderator' && report.assignedAdminId === actor.id));
      if (!allowed) {
        await this.audit(
          tx,
          actor?.id ?? null,
          report?.id ?? null,
          'content_access_denied',
          'investigate_report',
          'denied',
        );
        return { denied: true as const };
      }
      const auditId = await this.audit(
        tx,
        actor.id,
        report.id,
        'content_access',
        'investigate_report',
        'allowed',
      );
      await tx.execute(
        sql`SELECT set_config('nazrul.content_access',${auditId},true)`,
      );
      const rows = await tx
        .select()
        .from(s.messages)
        .where(
          and(
            eq(s.messages.chatSessionId, report.chatSessionId!),
            gt(s.messages.expiresAt, new Date()),
          ),
        )
        .orderBy(s.messages.sentAt, s.messages.id)
        .limit(50)
        .offset(offset);
      try {
        return {
          messages: rows.map((row) => ({
            id: row.id,
            sentAt: row.sentAt,
            text: decryptContent(
              row.ciphertext,
              row.keyId,
              this.env.RETENTION_ENCRYPTION_KEY!,
            ),
          })),
        };
      } catch {
        await tx
          .update(s.auditLogs)
          .set({ outcome: 'error' })
          .where(eq(s.auditLogs.id, auditId));
        return { error: true as const };
      }
    });
    if ('denied' in result) throw new AppError(403, 'FORBIDDEN');
    if ('error' in result) throw new AppError(500, 'INTERNAL_ERROR');
    return result.messages;
  }
  async decideReport(
    token: string,
    reportId: string,
    decision: 'dismissed' | 'warned' | 'restricted' | 'banned',
    minutes = 1440,
  ) {
    return this.db.transaction(async (tx) => {
      const actor = await this.actor(tx, token);
      const [report] = await tx
        .select()
        .from(s.reports)
        .where(eq(s.reports.id, reportId))
        .for('update');
      if (
        !actor ||
        !report ||
        report.status === 'resolved' ||
        report.expiresAt <= new Date() ||
        !(
          actor.role === 'administrator' ||
          (actor.role === 'moderator' && report.assignedAdminId === actor.id)
        )
      )
        throw new AppError(403, 'FORBIDDEN');
      if (['banned', 'restricted'].includes(decision) && report.targetGuestId)
        await tx.insert(s.bans).values({
          guestSessionId: report.targetGuestId,
          reportId,
          createdBy: actor.id,
          reason: report.reason,
          expiresAt: new Date(Date.now() + minutes * 60000),
        });
      if (
        ['banned', 'restricted'].includes(decision) &&
        report.targetIdentityId
      )
        await tx
          .update(s.savedIdentities)
          .set({ bannedUntil: new Date(Date.now() + minutes * 60000) })
          .where(eq(s.savedIdentities.id, report.targetIdentityId));
      await tx
        .update(s.reports)
        .set({
          status: 'resolved',
          decision,
          decidedBy: actor.id,
          decidedAt: new Date(),
        })
        .where(eq(s.reports.id, reportId));
      await this.audit(
        tx,
        actor.id,
        reportId,
        'report_decision',
        'moderate_report',
        'allowed',
      );
      await addCounts(tx, new Date(), {
        resolved_reports: 1,
        restrictions: ['banned', 'restricted'].includes(decision) ? 1 : 0,
      });
      return ['banned', 'restricted'].includes(decision)
        ? report.targetGuestId
        : null;
    });
  }
  async count(delta: Delta, at = new Date()) {
    await this.db.transaction((tx) => addCounts(tx, at, delta));
  }
  async countGeo(items: GeoBatchItem[], at = new Date()) {
    await this.db.transaction((tx) => addGeoCounts(tx, at, items));
  }
  async delivery(conversationId: string, count: number) {
    if (!Number.isSafeInteger(count) || count < 0)
      throw new AppError(400, 'INVALID_INPUT');
    await this.db.transaction(async (tx) => {
      const result = await tx.execute<{
        delivered_count: number;
        message_count: number;
      }>(
        sql`SELECT delivered_count,message_count FROM chat_sessions WHERE id=${conversationId} FOR UPDATE`,
      );
      const row = result.rows[0];
      if (!row) return;
      const target = Math.min(count, row.message_count);
      if (target <= row.delivered_count) return;
      await tx.execute(
        sql`UPDATE chat_sessions SET delivered_count=${target} WHERE id=${conversationId}`,
      );
      await addCounts(tx, new Date(), {
        delivered_messages: target - row.delivered_count,
      });
    });
  }
  async cleanup() {
    return this.db.transaction(async (tx) => {
      await tx.execute(sql`SELECT set_config('nazrul.cleanup','on',true)`);
      const tables = [
        s.messages,
        s.adminSessions,
        s.blockedSessions,
        s.bans,
        s.reports,
        s.auditLogs,
        s.chatSessions,
        s.guestSessions,
      ] as const;
      const deadlines = [
        s.messages.expiresAt,
        s.adminSessions.expiresAt,
        s.blockedSessions.expiresAt,
        s.bans.expiresAt,
        s.reports.expiresAt,
        s.auditLogs.expiresAt,
        s.chatSessions.retainedUntil,
        s.guestSessions.retainedUntil,
      ] as const;
      let deleted = 0;
      for (let index = 0; index < tables.length; index++) {
        const table = tables[index]!;
        const deadline = deadlines[index]!;
        const condition =
          index === 0 && this.env.MESSAGE_RETENTION_MODE === 'disabled'
            ? sql`true`
            : sql`${deadline} <= now()`;
        for (let batch = 0; batch < 10; batch++) {
          const result = await tx.execute(
            sql`DELETE FROM ${table} WHERE ${table.id} IN (SELECT ${table.id} FROM ${table} WHERE ${condition} LIMIT 1000)`,
          );
          deleted += result.rowCount ?? 0;
          if ((result.rowCount ?? 0) < 1000) break;
        }
      }
      await tx
        .delete(s.dailyAnalytics)
        .where(
          sql`${s.dailyAnalytics.day} < ${new Date(Date.now() - days(this.env.ANALYTICS_RETENTION_DAYS)).toISOString().slice(0, 10)}::date`,
        );
      await cleanupCounts(tx, this.env.ANALYTICS_RETENTION_DAYS);
      return deleted;
    });
  }
}
