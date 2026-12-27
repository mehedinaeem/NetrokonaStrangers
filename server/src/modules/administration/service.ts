import { addCounts } from '../analytics/store.js';
import { sql, eq } from 'drizzle-orm';
import type { Database } from '../../db/client.js';
import type { Runtime } from '../../core/runtime.js';
import { AppError } from '../../core/errors.js';
import * as s from '../../db/schema.js';
import { tokenHash, decryptContent, encryptContent } from '../../db/crypto.js';
import { defaults, applyLimits, validateRetention } from './settings.js';
import { platformSchema, type PlatformSettings } from './contracts.js';
type Tx = Pick<Database, 'execute'>;
type Query = { page: number; search: string; filter: string };
export class AdminService {
  platform: PlatformSettings;
  constructor(readonly runtime: Runtime) {
    this.platform = defaults(runtime.env);
  }
  get repo() {
    if (!this.runtime.persistence) throw new AppError(503, 'CAPACITY');
    return this.runtime.persistence.repository;
  }
  async load() {
    const [row] = await this.repo.db
      .select()
      .from(s.settings)
      .where(eq(s.settings.key, 'platform'));
    if (row) {
      this.platform = platformSchema.parse(row.value);
      applyLimits(this.runtime.env, this.platform);
    }
  }
  async authorize(tx: Tx, token: string, roles: string[]) {
    const r = await tx.execute<{ id: string; role: string }>(
      sql`SELECT a.id,a.role FROM admins a JOIN admin_sessions ss ON ss.admin_id=a.id WHERE ss.token_hash=${tokenHash(token)} AND ss.expires_at>now() AND a.active FOR SHARE OF a,ss`,
    );
    const actor = r.rows[0];
    if (!actor) throw new AppError(401, 'UNAUTHORIZED');
    if (!roles.includes(actor.role)) throw new AppError(403, 'FORBIDDEN');
    return actor;
  }
  async audit(
    tx: Tx,
    actor: string,
    action: typeof s.auditLogs.$inferInsert.action,
    target: string | null,
    reason: string | null,
  ) {
    const result = await tx.execute<{ id: string }>(
      sql`INSERT INTO audit_logs(actor_id,action,purpose,outcome,target,reason,expires_at) VALUES(${actor},${action},'operator_setup','allowed',${target},${reason},${new Date(Date.now() + this.runtime.env.AUDIT_RETENTION_DAYS * 86400000)}) RETURNING id`,
    );
    return result.rows[0]!.id;
  }
  async overview() {
    const db = this.repo.db;
    const today = new Date().toISOString().slice(0, 10);
    const counts = await db.execute(
      sql`SELECT coalesce(sum(guest_count),0)::float8 AS "totalSessions",coalesce(sum(chat_count) FILTER(WHERE day=${today}::date),0)::float8 AS "todayConversations",coalesce(sum(message_count) FILTER(WHERE day=${today}::date),0)::float8 AS "todayMessages",min(day) AS "sinceDay" FROM daily_analytics`,
    );
    const pending = await db.execute(
      sql`SELECT count(*)::int AS pending FROM reports WHERE status<>'resolved' AND expires_at>now()`,
    );
    const duration = await db.execute(
      sql`SELECT avg(duration_seconds)::float8 AS average FROM chat_sessions WHERE ended_at IS NOT NULL AND retained_until>now()`,
    );
    return {
      ...counts.rows[0],
      pendingReports: pending.rows[0]?.pending,
      averageDuration: duration.rows[0]?.average,
      ...this.runtime.adminSnapshot(),
    };
  }
  async list(kind: string, q: Query) {
    const offset = (q.page - 1) * 25,
      search = `%${q.search.replace(/[\\%_]/g, '\\$&')}%`;
    let result;
    if (kind === 'guests')
      result = await this.repo.db.execute(
        sql`SELECT g.id,g.created_at,g.last_active_at,g.expires_at,g.conversation_count,g.message_count,g.revoked_at,EXISTS(SELECT 1 FROM bans b WHERE b.guest_session_id=g.id AND b.expires_at>now() AND b.revoked_at IS NULL) AS banned FROM guest_sessions g WHERE g.retained_until>now() AND g.id::text ILIKE ${search} AND (${q.filter}<>'banned' OR EXISTS(SELECT 1 FROM bans b WHERE b.guest_session_id=g.id AND b.expires_at>now() AND b.revoked_at IS NULL)) AND (${q.filter}<>'active' OR (g.expires_at>now() AND g.revoked_at IS NULL)) ORDER BY g.created_at DESC,g.id LIMIT 26 OFFSET ${offset}`,
      );
    else if (kind === 'conversations')
      result = await this.repo.db.execute(
        sql`SELECT c.id,c.first_guest_id,c.second_guest_id,c.started_at,c.ended_at,CASE WHEN c.ended_at IS NULL THEN greatest(0,extract(epoch from now()-c.started_at)::int) ELSE c.duration_seconds END AS duration_seconds,c.message_count,c.retention_mode,(SELECT count(*)::int FROM reports r WHERE r.chat_session_id=c.id AND r.status<>'resolved' AND r.expires_at>now()) AS pending_reports FROM chat_sessions c WHERE c.retained_until>now() AND c.id::text ILIKE ${search} AND (${q.filter}<>'active' OR c.ended_at IS NULL) ORDER BY c.started_at DESC,c.id LIMIT 26 OFFSET ${offset}`,
      );
    else if (kind === 'reports')
      result = await this.repo.db.execute(
        sql`SELECT id,chat_session_id,saved_conversation_id,reporter_identity_id,target_identity_id,reporter_guest_id,target_guest_id,reason,severity,status,assigned_admin_id,decision,evidence_ciphertext IS NOT NULL AS has_evidence,details_ciphertext IS NOT NULL AS has_details,notes_ciphertext IS NOT NULL AS has_notes,created_at,expires_at FROM reports WHERE expires_at>now() AND (id::text ILIKE ${search} OR reason ILIKE ${search}) AND (${q.filter} NOT IN ('open','resolved') OR CASE WHEN ${q.filter}='open' THEN status<>'resolved' ELSE status='resolved' END) AND (${q.filter} NOT IN ('low','medium','high','critical') OR severity=${q.filter}) ORDER BY CASE severity WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END,created_at,id LIMIT 26 OFFSET ${offset}`,
      );
    else if (kind === 'bans')
      result = await this.repo.db.execute(
        sql`SELECT id,guest_session_id,report_id,created_by,reason,automatic,created_at,expires_at,revoked_at FROM bans WHERE expires_at>now() AND (id::text ILIKE ${search} OR guest_session_id::text ILIKE ${search}) AND (${q.filter}<>'active' OR revoked_at IS NULL) ORDER BY created_at DESC,id LIMIT 26 OFFSET ${offset}`,
      );
    else if (kind === 'audit')
      result = await this.repo.db.execute(
        sql`SELECT id,actor_id,report_id,action,purpose,outcome,target,reason,details::text AS details,created_at FROM audit_logs WHERE expires_at>now() AND (action ILIKE ${search} OR actor_id::text ILIKE ${search}) ORDER BY created_at DESC,id LIMIT 26 OFFSET ${offset}`,
      );
    else throw new AppError(404, 'NOT_FOUND');
    const rows = result.rows.slice(0, 25).map((row) =>
      kind === 'guests'
        ? { ...row, ...this.runtime.guestSnapshot(String(row.id)) }
        : kind === 'conversations'
          ? {
              ...row,
              connection_status: row.ended_at
                ? 'ended'
                : this.runtime.conversationStatus(String(row.id)),
            }
          : row,
    );
    return { rows, page: q.page, hasNext: result.rows.length > 25 };
  }
  async analytics() {
    const days = await this.repo.db.execute(
      sql`SELECT day,guest_count,active_guest_count,peak_concurrency,chat_count,message_count,report_count,duration_seconds FROM daily_analytics WHERE day>=current_date-28 ORDER BY day`,
    );
    const reports = await this.repo.db.execute(
      sql`SELECT reason,status,count(*)::int AS count FROM reports WHERE expires_at>now() GROUP BY reason,status`,
    );
    const weeks = await this.repo.db.execute(
      sql`SELECT date_trunc('week',day::timestamp)::date AS week,sum(chat_count)::float8 AS conversations,sum(message_count)::float8 AS messages FROM daily_analytics WHERE day>=current_date-28 GROUP BY 1 ORDER BY 1`,
    );
    return {
      weeks: weeks.rows,
      days: days.rows,
      reports: reports.rows,
      ...this.runtime.analytics.details(),
      server: {
        uptimeSeconds: Math.floor(process.uptime()),
        rssBytes: process.memoryUsage().rss,
        heapBytes: process.memoryUsage().heapUsed,
        eventLoopDelayMs: this.runtime.eventLoopDelayMs,
      },
      scope:
        'UTC. Hourly activity, peaks and waits are measured since this process started; daily totals are retained database aggregates. Daily active sessions count distinct guest sessions connecting on each UTC day, not people.',
    };
  }
  async ban(token: string, id: string, minutes: number, reason: string) {
    await this.repo.db.transaction(async (tx) => {
      const actor = await this.authorize(tx, token, [
        'administrator',
        'moderator',
      ]);
      const guest = await tx.execute(
        sql`SELECT id FROM guest_sessions WHERE id=${id} AND retained_until>now()`,
      );
      if (!guest.rows.length) throw new AppError(404, 'NOT_FOUND');
      await tx.insert(s.bans).values({
        guestSessionId: id,
        createdBy: actor.id,
        reason,
        expiresAt: new Date(Date.now() + minutes * 60000),
      });
      await this.audit(tx, actor.id, 'ban_created', id, reason);
      await addCounts(tx, new Date(), { restrictions: 1 });
    });
    this.runtime.persistence!.banned.add(id);
    this.runtime.sessions.remove(id, 'revoked');
  }
  async revokeBan(token: string, id: string, reason: string) {
    await this.repo.db.transaction(async (tx) => {
      const actor = await this.authorize(tx, token, [
        'administrator',
        'moderator',
      ]);
      const changed = await tx
        .update(s.bans)
        .set({ revokedAt: new Date() })
        .where(eq(s.bans.id, id))
        .returning({ id: s.bans.id });
      if (!changed.length) throw new AppError(404, 'NOT_FOUND');
      await this.audit(tx, actor.id, 'ban_revoked', id, reason);
    });
    await this.runtime.persistence!.refreshBans();
    const revoked = await this.repo.db
      .select({ guestId: s.bans.guestSessionId, automatic: s.bans.automatic })
      .from(s.bans)
      .where(eq(s.bans.id, id));
    if (revoked[0]?.automatic) {
      const active = await this.repo.db.execute(
        sql`SELECT 1 FROM bans WHERE guest_session_id=${revoked[0].guestId} AND automatic AND revoked_at IS NULL AND expires_at>now() LIMIT 1`,
      );
      if (!active.rows.length)
        this.runtime.moderation.revokeRestriction(revoked[0].guestId);
    }
  }
  async saveSettings(token: string, p: PlatformSettings) {
    try {
      validateRetention(this.runtime.env, p);
    } catch {
      throw new AppError(400, 'INVALID_INPUT');
    }
    await this.repo.db.transaction(async (tx) => {
      const actor = await this.authorize(tx, token, ['administrator']);
      await tx.execute(sql`SELECT pg_advisory_xact_lock(14721,1)`);
      const [previous] = await tx
        .select()
        .from(s.settings)
        .where(eq(s.settings.key, 'platform'));
      const before = previous
        ? platformSchema.parse(previous.value)
        : defaults(this.runtime.env);
      await tx
        .insert(s.settings)
        .values({ key: 'platform', value: p })
        .onConflictDoUpdate({
          target: s.settings.key,
          set: { value: p, updatedAt: new Date() },
        });
      const auditId = await this.audit(
        tx,
        actor.id,
        'settings_updated',
        'platform',
        'operator-policy-change',
      );
      const summarize = (value: unknown) =>
        typeof value === 'string' && value.length > 200
          ? {
              length: value.length,
              sha256: tokenHash(value),
              preview: value.slice(0, 200),
            }
          : value;
      const changes = Object.fromEntries(
        Object.entries(p)
          .filter(
            ([key, value]) => value !== before[key as keyof PlatformSettings],
          )
          .map(([key, value]) => [
            key,
            {
              before: summarize(before[key as keyof PlatformSettings]),
              after: summarize(value),
            },
          ]),
      );
      await tx
        .update(s.auditLogs)
        .set({ details: changes })
        .where(eq(s.auditLogs.id, auditId));
    });
    this.platform = p;
    applyLimits(this.runtime.env, p);
    this.runtime.refreshChatConfig();
    this.runtime.announcePlatform();
  }
  async readEvidence(
    token: string,
    reportId: string,
    kind: 'evidence' | 'context' = 'evidence',
  ) {
    const result = await this.repo.db.transaction(async (tx) => {
      const actor = await this.authorize(tx, token, [
        'administrator',
        'moderator',
      ]);
      const [report] = await tx
        .select()
        .from(s.reports)
        .where(eq(s.reports.id, reportId))
        .for('share');
      const allowed =
        report &&
        report.expiresAt > new Date() &&
        report.status !== 'resolved' &&
        (actor.role === 'administrator' || report.assignedAdminId === actor.id);
      const [audit] = await tx
        .insert(s.auditLogs)
        .values({
          actorId: actor.id,
          reportId: report?.id,
          action: allowed ? 'content_access' : 'content_access_denied',
          purpose: 'investigate_report',
          outcome: allowed ? 'allowed' : 'denied',
          target:
            kind === 'evidence' ? 'user-submitted-evidence' : 'case-context',
          expiresAt: new Date(
            Date.now() + this.runtime.env.AUDIT_RETENTION_DAYS * 86400000,
          ),
        })
        .returning({ id: s.auditLogs.id });
      if (!allowed) return { denied: true };
      if (kind === 'evidence' && !report.evidenceCiphertext)
        return { text: null };
      try {
        if (kind === 'context')
          return {
            text: JSON.stringify({
              details: report.detailsCiphertext
                ? decryptContent(
                    report.detailsCiphertext,
                    report.detailsKeyId!,
                    this.runtime.env.ADMIN_ENCRYPTION_KEY!,
                  )
                : null,
              notes: report.notesCiphertext
                ? JSON.parse(
                    decryptContent(
                      report.notesCiphertext,
                      report.notesKeyId!,
                      this.runtime.env.ADMIN_ENCRYPTION_KEY!,
                    ),
                  )
                : [],
            }),
          };
        return {
          text: decryptContent(
            report.evidenceCiphertext!,
            report.evidenceKeyId!,
            this.runtime.env.ADMIN_ENCRYPTION_KEY!,
          ),
        };
      } catch {
        await tx
          .update(s.auditLogs)
          .set({ outcome: 'error' })
          .where(eq(s.auditLogs.id, audit!.id));
        return { error: true };
      }
    });
    if ('denied' in result) throw new AppError(403, 'FORBIDDEN');
    if ('error' in result) throw new AppError(500, 'INTERNAL_ERROR');
    return result.text;
  }
  async caseAction(
    token: string,
    reportId: string,
    action: {
      severity?: 'low' | 'medium' | 'high' | 'critical';
      note?: string;
    },
  ) {
    await this.repo.db.transaction(async (tx) => {
      const actor = await this.authorize(tx, token, [
        'administrator',
        'moderator',
      ]);
      const [report] = await tx
        .select()
        .from(s.reports)
        .where(eq(s.reports.id, reportId))
        .for('update');
      if (
        !report ||
        report.expiresAt <= new Date() ||
        report.status === 'resolved' ||
        (actor.role !== 'administrator' && report.assignedAdminId !== actor.id)
      )
        throw new AppError(403, 'FORBIDDEN');
      if (action.severity)
        await tx
          .update(s.reports)
          .set({ severity: action.severity })
          .where(eq(s.reports.id, reportId));
      if (action.note) {
        if (!this.runtime.env.ADMIN_ENCRYPTION_KEY)
          throw new AppError(503, 'CAPACITY');
        const notes: { authorId: string; at: string; text: string }[] =
          report.notesCiphertext
            ? JSON.parse(
                decryptContent(
                  report.notesCiphertext,
                  report.notesKeyId!,
                  this.runtime.env.ADMIN_ENCRYPTION_KEY,
                ),
              )
            : [];
        if (notes.length >= 10) throw new AppError(409, 'CAPACITY');
        notes.push({
          authorId: actor.id,
          at: new Date().toISOString(),
          text: action.note,
        });
        const encrypted = encryptContent(
          JSON.stringify(notes),
          this.runtime.env.ADMIN_ENCRYPTION_KEY,
        );
        await tx
          .update(s.reports)
          .set({
            notesCiphertext: encrypted.ciphertext,
            notesKeyId: encrypted.keyId,
          })
          .where(eq(s.reports.id, reportId));
      }
      await tx.insert(s.auditLogs).values({
        actorId: actor.id,
        reportId,
        action: action.note ? 'moderator_note' : 'report_triaged',
        purpose: 'moderate_report',
        outcome: 'allowed',
        reason: action.severity,
        expiresAt: new Date(
          Date.now() + this.runtime.env.AUDIT_RETENTION_DAYS * 86400000,
        ),
      });
    });
  }
  async deleteContent(token: string, reportId: string) {
    await this.repo.db.transaction(async (tx) => {
      const actor = await this.authorize(tx, token, ['administrator']);
      const [report] = await tx
        .select()
        .from(s.reports)
        .where(eq(s.reports.id, reportId));
      if (!report) throw new AppError(404, 'NOT_FOUND');
      const auditId = await this.audit(
        tx,
        actor.id,
        'data_deleted',
        reportId,
        'case-content-deletion',
      );
      await tx
        .update(s.reports)
        .set({
          evidenceCiphertext: null,
          evidenceKeyId: null,
          detailsCiphertext: null,
          detailsKeyId: null,
          notesCiphertext: null,
          notesKeyId: null,
        })
        .where(eq(s.reports.id, reportId));
      await tx.execute(
        sql`SELECT set_config('nazrul.delete_access',${auditId},true)`,
      );
      if (report.chatSessionId)
        await tx
          .delete(s.messages)
          .where(eq(s.messages.chatSessionId, report.chatSessionId));
    });
  }
}
