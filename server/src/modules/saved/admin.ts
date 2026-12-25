import { databaseIso } from '../../db/timestamps.js';
import type { Runtime } from '../../core/runtime.js';
import { sql } from 'drizzle-orm';
import { AppError } from '../../core/errors.js';
import type { SavedTx } from './repository.js';
export async function savedCase(
  runtime: Runtime,
  token: string,
  id: string,
  kind: 'messages' | 'security' | 'delete',
  offset = 0,
) {
  const saved = runtime.saved;
  if (!saved) throw new AppError(503, 'CAPACITY');
  const service = runtime.administration;
  const authorize = async (tx: SavedTx) => {
    const actor = await service.authorize(
      tx,
      token,
      kind === 'messages' ? ['administrator', 'moderator'] : ['administrator'],
    );
    const r = await tx.execute<{
      saved_conversation_id: string | null;
      target_identity_id: string | null;
      assigned_admin_id: string | null;
    }>(
      sql`SELECT saved_conversation_id,target_identity_id,assigned_admin_id FROM reports WHERE id=${id} AND status<>'resolved' AND expires_at>now() FOR SHARE`,
    );
    const report = r.rows[0];
    if (
      !report ||
      (actor.role === 'moderator' && report.assigned_admin_id !== actor.id)
    )
      throw new AppError(403, 'FORBIDDEN');
    return { actor, report };
  };
  // Commit an audit record before any sensitive rows are selected or decrypted.
  const audit = await service.repo.db.transaction(async (tx) => {
    const { actor } = await authorize(tx);
    const result = await tx.execute<{ id: string }>(
      sql`INSERT INTO audit_logs(id,actor_id,report_id,action,purpose,outcome,target,expires_at) VALUES(gen_random_uuid(),${actor.id},${id},${kind === 'delete' ? 'data_deleted' : 'content_access'},'investigate_report','allowed',${'saved:' + kind},now()+${runtime.env.AUDIT_RETENTION_DAYS}*interval '1 day') RETURNING id`,
    );
    return result.rows[0]!.id;
  });
  try {
    return await service.repo.db.transaction(async (tx) => {
      const { report } = await authorize(tx);
      await tx.execute(sql`SELECT set_config('saved.audit',${audit},true)`);
      if (kind === 'delete') {
        if (report.saved_conversation_id) {
          saved.endConversation(report.saved_conversation_id);
          await tx.execute(
            sql`DELETE FROM saved_conversations WHERE id=${report.saved_conversation_id}`,
          );
        }
        return { rows: [] };
      }
      if (kind === 'messages') {
        const rows = await tx.execute<{
          id: string;
          sender: string;
          recipient: string;
          sent_at: Date | string;
          ciphertext: string;
          key_id: string;
        }>(
          sql`SELECT m.* FROM saved_messages m WHERE m.conversation_id=${report.saved_conversation_id} ORDER BY m.sent_at,m.id LIMIT 50 OFFSET ${offset}`,
        );
        return {
          rows: rows.rows.map((row) => ({
            id: row.id,
            sender: row.sender,
            recipient: row.recipient,
            sentAt: databaseIso(row.sent_at),
            text: saved.repository.decrypt(row),
          })),
        };
      }
      const rows = await tx.execute<{
        id: string;
        device_id: string;
        identity_id: string;
        first_active: Date | string;
        last_active: Date | string;
        ciphertext: string;
        key_id: string;
      }>(
        sql`SELECT * FROM saved_security WHERE identity_id=${report.target_identity_id} AND expires_at>now() ORDER BY first_active DESC,id LIMIT 25 OFFSET ${offset}`,
      );
      return {
        rows: rows.rows.map((row) => ({
          id: row.id,
          identityId: row.identity_id,
          deviceId: row.device_id,
          firstActive: databaseIso(row.first_active),
          lastActive: databaseIso(row.last_active),
          ...(JSON.parse(saved.repository.decrypt(row)) as {
            ip: string;
            browser: string;
            os: string;
          }),
        })),
      };
    });
  } catch (error) {
    await service.repo.db.execute(
      sql`UPDATE audit_logs SET outcome='error' WHERE id=${audit}`,
    );
    throw error;
  }
}
