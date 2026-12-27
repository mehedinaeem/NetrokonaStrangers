import { addCounts } from '../analytics/store.js';
import { databaseDate } from '../../db/timestamps.js';
import { randomBytes, randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import type { Database } from '../../db/client.js';
import type { Environment } from '../../config/env.js';
import { AppError } from '../../core/errors.js';
import { encryptContent, decryptContent, tokenHash } from '../../db/crypto.js';
import type { Conversation, DeliveryRecord } from '../chat/service.js';
import type { ReportReason } from '@nazrul-stranger/shared';
export type SavedActor = {
  id: string;
  device_id: string;
  expires_at: Date;
  policy_version: string;
};
export type SavedTx = Pick<Database, 'execute'>;
export class SavedRepository {
  constructor(
    readonly db: Database,
    readonly env: Environment,
  ) {}
  private encrypt(text: string) {
    return encryptContent(text, this.env.SAVED_ENCRYPTION_KEY!);
  }
  decrypt(row: { ciphertext: string; key_id: string }) {
    return decryptContent(
      row.ciphertext,
      row.key_id,
      this.env.SAVED_ENCRYPTION_KEY!,
    );
  }
  async authenticate(tx: SavedTx, token: string, lock = true) {
    const result = await tx.execute<
      Omit<SavedActor, 'expires_at'> & { expires_at: Date | string }
    >(
      sql`SELECT i.id,c.device_id,least(i.expires_at,c.expires_at) AS expires_at,i.policy_version FROM saved_credentials c JOIN saved_identities i ON i.id=c.identity_id WHERE c.token_hash=${tokenHash(token)} AND c.expires_at>now() AND i.expires_at>now() AND (i.banned_until IS NULL OR i.banned_until<=now()) ${lock ? sql`FOR SHARE OF i,c` : sql``}`,
    );
    if (!result.rows[0]) throw new AppError(401, 'UNAUTHORIZED');
    return {
      ...result.rows[0],
      expires_at: databaseDate(result.rows[0].expires_at),
    };
  }
  async identity(token: string | null, policy: string) {
    return this.db.transaction(async (tx) => {
      if (token) return { actor: await this.authenticate(tx, token), token };
      const id = randomUUID(),
        device = randomUUID(),
        credential = randomBytes(32).toString('base64url');
      const expires = new Date(
        Date.now() + this.env.SAVED_IDENTITY_DAYS * 86400000,
      );
      await tx.execute(
        sql`INSERT INTO saved_identities(id,created_at,expires_at,policy_version) VALUES(${id},now(),${expires},${policy})`,
      );
      await tx.execute(
        sql`INSERT INTO saved_credentials(token_hash,identity_id,device_id,expires_at) VALUES(${tokenHash(credential)},${id},${device},${expires})`,
      );
      return {
        actor: {
          id,
          device_id: device,
          expires_at: expires,
          policy_version: policy,
        },
        token: credential,
      };
    });
  }
  async bind(
    token: string,
    guestId: string,
    ip: string,
    agent: string,
    policy: string,
    returning = false,
  ) {
    return this.db.transaction(async (tx) => {
      const actor = await this.authenticate(tx, token);
      await tx.execute(
        sql`UPDATE saved_identities SET policy_version=${policy} WHERE id=${actor.id}`,
      );
      const binding = await tx.execute(
        sql`INSERT INTO saved_guest_bindings(guest_id,identity_id) VALUES(${guestId},${actor.id}) ON CONFLICT(guest_id) DO NOTHING RETURNING guest_id`,
      );
      const browser = /Firefox\//.test(agent)
        ? 'Firefox'
        : /Edg\//.test(agent)
          ? 'Edge'
          : /Chrome\//.test(agent)
            ? 'Chrome'
            : /Safari\//.test(agent)
              ? 'Safari'
              : 'Other';
      const os = /Android/.test(agent)
        ? 'Android'
        : /iPhone|iPad/.test(agent)
          ? 'iOS'
          : /Windows/.test(agent)
            ? 'Windows'
            : /Mac OS/.test(agent)
              ? 'macOS'
              : /Linux/.test(agent)
                ? 'Linux'
                : 'Other';
      const encrypted = this.encrypt(
        JSON.stringify({ ip: ip.slice(0, 64), browser, os }),
      );
      await tx.execute(
        sql`INSERT INTO saved_security(id,identity_id,device_id,ciphertext,key_id,first_active,last_active,expires_at) VALUES(${randomUUID()},${actor.id},${actor.device_id},${encrypted.ciphertext},${encrypted.keyId},now(),now(),least(${actor.expires_at},now()+${this.env.SAVED_SECURITY_DAYS}*interval '1 day'))`,
      );
      if (binding.rows.length)
        await addCounts(
          tx,
          new Date(),
          returning ? { returning_sessions: 1 } : { new_sessions: 1 },
        );
      return actor;
    });
  }
  async mutual(tx: SavedTx, owner: string, peer: string) {
    const r = await tx.execute(
      sql`SELECT 1 FROM saved_links a JOIN saved_links b ON b.owner=a.peer AND b.peer=a.owner JOIN saved_identities i ON i.id=a.peer WHERE a.owner=${owner} AND a.peer=${peer} AND NOT a.blocked AND NOT b.blocked AND i.expires_at>now() AND (i.banned_until IS NULL OR i.banned_until<=now()) FOR SHARE OF a,b,i`,
    );
    if (!r.rows.length) throw new AppError(403, 'FORBIDDEN');
  }
  async start(room: Conversation, identities: readonly [string, string]) {
    await this.db.execute(
      sql`INSERT INTO saved_conversations(id,first,second,started_at,expires_at) SELECT ${room.id},a.id,b.id,${new Date(room.startedAt)},least(a.expires_at,b.expires_at,${new Date(room.startedAt + this.env.SAVED_HISTORY_DAYS * 86400000)}) FROM saved_identities a,saved_identities b WHERE a.id=${identities[0]} AND b.id=${identities[1]} AND a.expires_at>now() AND b.expires_at>now() ON CONFLICT DO NOTHING`,
    );
  }
  async message(
    tx: SavedTx,
    record: DeliveryRecord,
    text: string,
    conversationId: string,
  ) {
    const encrypted = this.encrypt(text);
    await tx.execute(sql`SELECT set_config('saved.counting','on',true)`);
    const result = await tx.execute(
      sql`INSERT INTO saved_messages(id,conversation_id,sender,recipient,ciphertext,key_id,sent_at) SELECT ${record.id},c.id,a.identity_id,b.identity_id,${encrypted.ciphertext},${encrypted.keyId},${new Date(record.sentAt)} FROM saved_conversations c JOIN saved_guest_bindings a ON a.guest_id=${record.sender} JOIN saved_guest_bindings b ON b.guest_id=${record.recipient} WHERE c.id=${conversationId} AND c.expires_at>now() AND c.ended_at IS NULL AND ((c.first=a.identity_id AND c.second=b.identity_id) OR (c.second=a.identity_id AND c.first=b.identity_id)) ON CONFLICT(id) DO NOTHING RETURNING id`,
    );
    if (!result.rows.length) {
      const exists = await tx.execute(
        sql`SELECT 1 FROM saved_messages WHERE id=${record.id}`,
      );
      if (!exists.rows.length) throw new AppError(409, 'NOT_MATCHED');
    }
  }
  async receipt(guest: string, conversationId: string, id: string) {
    await this.db.transaction(async (tx) => {
      await tx.execute(sql`SELECT set_config('saved.counting','on',true)`);
      const changed = await tx.execute(
        sql`UPDATE saved_messages m SET delivered_at=coalesce(delivered_at,now()) FROM saved_guest_bindings b,saved_conversations c WHERE m.id=${id} AND m.conversation_id=${conversationId} AND b.guest_id=${guest} AND m.recipient=b.identity_id AND c.id=m.conversation_id AND c.expires_at>now() AND m.delivered_at IS NULL RETURNING m.id`,
      );
      if (changed.rows.length)
        await addCounts(tx, new Date(), {
          delivered_messages: changed.rows.length,
        });
    });
  }
  async touch(identity: string, device: string) {
    await this.db.transaction(async (tx) => {
      await tx.execute(sql`SELECT set_config('saved.counting','on',true)`);
      await tx.execute(
        sql`UPDATE saved_security SET last_active=now() WHERE id=(SELECT id FROM saved_security WHERE identity_id=${identity} AND device_id=${device} AND expires_at>now() ORDER BY first_active DESC LIMIT 1)`,
      );
    });
  }
  async end(id: string) {
    await this.db.execute(
      sql`UPDATE saved_conversations SET ended_at=coalesce(ended_at,now()) WHERE id=${id}`,
    );
  }
  async list(tx: SavedTx, actor: SavedActor) {
    const r = await tx.execute<{
      peer: string;
      nickname: string;
      key_id: string;
      blocked: boolean;
      mutual: boolean;
    }>(
      sql`SELECT a.peer,a.nickname,a.key_id,a.blocked,EXISTS(SELECT 1 FROM saved_links b WHERE b.owner=a.peer AND b.peer=a.owner AND NOT b.blocked AND NOT a.blocked) AS mutual FROM saved_links a JOIN saved_identities i ON i.id=a.peer WHERE a.owner=${actor.id} AND i.expires_at>now() ORDER BY a.peer LIMIT 100`,
    );
    return r.rows.map((row) => ({
      id: row.peer,
      nickname: this.decrypt({ ciphertext: row.nickname, key_id: row.key_id }),
      mutual: row.mutual,
      blocked: row.blocked,
    }));
  }
  async save(tx: SavedTx, owner: string, peer: string, nickname: string) {
    if (owner === peer) throw new AppError(403, 'FORBIDDEN');
    const blocked = await tx.execute(
      sql`SELECT 1 FROM saved_links WHERE ((owner=${owner} AND peer=${peer}) OR (owner=${peer} AND peer=${owner})) AND blocked`,
    );
    if (blocked.rows.length) throw new AppError(403, 'FORBIDDEN');
    const encrypted = this.encrypt(nickname);
    const inserted = await tx.execute(
      sql`INSERT INTO saved_links(owner,peer,nickname,key_id) SELECT ${owner},${peer},${encrypted.ciphertext},${encrypted.keyId} WHERE (SELECT count(*) FROM saved_links WHERE owner=${owner})<100 ON CONFLICT(owner,peer) DO UPDATE SET nickname=excluded.nickname,key_id=excluded.key_id RETURNING owner`,
    );
    if (!inserted.rows.length) throw new AppError(503, 'CAPACITY');
  }
  async block(owner: string, peer: string) {
    const e = this.encrypt('');
    await this.db.execute(
      sql`INSERT INTO saved_links(owner,peer,nickname,key_id,blocked) VALUES(${owner},${peer},${e.ciphertext},${e.keyId},true) ON CONFLICT(owner,peer) DO UPDATE SET blocked=true`,
    );
  }
  async report(
    tx: SavedTx,
    owner: string,
    peer: string,
    reason: ReportReason,
    conversationId?: string,
  ) {
    const link = await tx.execute(
      sql`SELECT 1 FROM saved_links WHERE owner=${owner} AND peer=${peer}`,
    );
    if (!conversationId && !link.rows.length)
      throw new AppError(403, 'FORBIDDEN');
    if (conversationId) {
      const c = await tx.execute(
        sql`SELECT 1 FROM saved_conversations WHERE id=${conversationId} AND expires_at>now() AND ((first=${owner} AND second=${peer}) OR (second=${owner} AND first=${peer}))`,
      );
      if (!c.rows.length) throw new AppError(403, 'FORBIDDEN');
    }
    await tx.execute(
      sql`INSERT INTO reports(id,saved_conversation_id,reporter_identity_id,target_identity_id,reason,status,severity,created_at,expires_at) VALUES(${randomUUID()},${conversationId ?? null},${owner},${peer},${reason},'open','medium',now(),now()+${this.env.REPORT_RETENTION_DAYS}*interval '1 day')`,
    );
    await addCounts(tx, new Date(), { reports: 1 });
  }
  async cleanup() {
    await this.db.transaction(async (tx) => {
      await tx.execute(sql`SELECT set_config('saved.counting','on',true)`);
      for (const [table, column] of [
        ['saved_invitations', 'expires_at'],
        ['saved_security', 'expires_at'],
        ['saved_conversations', 'expires_at'],
        ['saved_identities', 'expires_at'],
      ] as const)
        await tx.execute(
          sql`DELETE FROM ${sql.identifier(table)} WHERE id IN(SELECT id FROM ${sql.identifier(table)} WHERE ${sql.identifier(column)}<=now() LIMIT 500)`,
        );
      if (this.env.SAVED_STRANGERS_ENABLED !== 'true') {
        await tx.execute(
          sql`DELETE FROM saved_identities WHERE id IN(SELECT id FROM saved_identities LIMIT 500)`,
        );
      }
    });
  }
}
