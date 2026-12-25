import { databaseDate } from '../../db/timestamps.js';
import { sql } from 'drizzle-orm';
import type { Runtime } from '../../core/runtime.js';
import { AppError } from '../../core/errors.js';
import { SavedRepository, type SavedActor } from './repository.js';
export class SavedService {
  readonly repository: SavedRepository;
  readonly bindings = new Map<string, SavedActor>();
  private changes = 0;
  private lastTouch = new Map<string, number>();
  private blocked = new Set<string>();
  private banned = new Map<string, number>();
  constructor(readonly runtime: Runtime) {
    this.repository = new SavedRepository(
      runtime.persistence!.repository.db,
      runtime.env,
    );
  }
  async initialize() {
    const revision = this.changes;
    const db = this.repository.db;
    const blocks = await db.execute<{ owner: string; peer: string }>(
      sql`SELECT owner,peer FROM saved_links WHERE blocked LIMIT 100000`,
    );
    if (revision === this.changes)
      this.blocked = new Set(blocks.rows.map((r) => `${r.owner}:${r.peer}`));
    const bans = await db.execute<{ id: string; banned_until: Date | string }>(
      sql`SELECT id,banned_until FROM saved_identities WHERE banned_until>now() LIMIT 100000`,
    );
    this.banned = new Map(
      bans.rows.map((r) => [r.id, databaseDate(r.banned_until).getTime()]),
    );
  }
  touch(guest: string) {
    const actor = this.bindings.get(guest);
    if (!actor || Date.now() - (this.lastTouch.get(guest) ?? 0) < 60000) return;
    this.lastTouch.set(guest, Date.now());
    this.runtime.persistence!.event(() =>
      this.repository.touch(actor.id, actor.device_id),
    );
  }
  forget(guest: string) {
    this.bindings.delete(guest);
    this.lastTouch.delete(guest);
  }
  endConversation(id: string) {
    for (const guest of this.bindings.keys())
      if (this.runtime.chat.get(guest)?.id === id) {
        this.runtime.end(guest, 'left');
        return;
      }
  }
  valid(guest: string) {
    const a = this.bindings.get(guest);
    return (
      !a ||
      (a.expires_at.getTime() > Date.now() &&
        (this.banned.get(a.id) ?? 0) <= Date.now())
    );
  }
  eligible(first: string, second: string) {
    const a = this.bindings.get(first),
      b = this.bindings.get(second);
    return (
      this.valid(first) &&
      this.valid(second) &&
      (!a ||
        !b ||
        (a.id !== b.id &&
          !this.blocked.has(`${a.id}:${b.id}`) &&
          !this.blocked.has(`${b.id}:${a.id}`)))
    );
  }
  guest(identity: string) {
    return [...this.bindings].find(
      ([guest, a]) =>
        a.id === identity &&
        this.runtime.presence.has(guest) &&
        this.runtime.sessions.byId(guest) &&
        this.valid(guest),
    )?.[0];
  }
  blockLive(owner: string, peer: string) {
    if (
      !this.blocked.has(`${owner}:${peer}`) &&
      this.blocked.size >= this.runtime.env.DB_MAX_ROWS_PER_TABLE
    )
      throw new AppError(503, 'CAPACITY');
    this.changes++;
    this.blocked.add(`${owner}:${peer}`);
    for (const [guest, a] of this.bindings) {
      if (a.id !== owner && a.id !== peer) continue;
      const other = this.runtime.chat.peer(guest);
      if (other && [owner, peer].includes(this.bindings.get(other)?.id ?? ''))
        this.runtime.end(guest, 'blocked');
    }
  }
  clearRemovedBlock(owner: string, peer: string) {
    this.changes++;
    this.blocked.delete(`${owner}:${peer}`);
  }
  banLive(identity: string, until: number) {
    this.banned.set(identity, until);
    for (const [guest, a] of this.bindings)
      if (a.id === identity) this.runtime.sessions.remove(guest, 'revoked');
  }
  deleteLive(identity: string) {
    for (const [guest, a] of [...this.bindings])
      if (a.id === identity) this.runtime.sessions.remove(guest, 'revoked');
  }
  async accept(token: string, id: string, accept: boolean) {
    // A revocation during the transaction must invalidate acceptance even if its cache entry was subsequently removed.
    const consentVersion = this.changes;
    const pair = await this.runtime.persistence!.run(() =>
      this.repository.db.transaction(async (tx) => {
        const actor = await this.repository.authenticate(tx, token);
        const rows = await tx.execute<{ sender: string; recipient: string }>(
          sql`DELETE FROM saved_invitations WHERE id=${id} AND recipient=${actor.id} AND expires_at>now() RETURNING sender,recipient`,
        );
        const invite = rows.rows[0];
        if (!invite) throw new AppError(404, 'NOT_FOUND');
        if (!accept) return null;
        await this.repository.mutual(tx, actor.id, invite.sender);
        return { firstIdentity: invite.sender, secondIdentity: actor.id };
      }),
    );
    if (!pair) return;
    if (consentVersion !== this.changes) throw new AppError(409, 'NOT_MATCHED');
    const first = this.guest(pair.firstIdentity),
      second = this.guest(pair.secondIdentity);
    if (!first || !second) throw new AppError(409, 'PEER_OFFLINE');
    // Consumption is committed; live consent/block cache is rechecked synchronously by direct().
    if (!this.runtime.matchmaking.direct(first, second))
      throw new AppError(409, 'NOT_MATCHED');
  }
}
