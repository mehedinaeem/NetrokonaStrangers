import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { Environment } from '../../config/env.js';
import { AppError } from '../../core/errors.js';
export type GuestSession = {
  id: string;
  policyVersion?: string;
  lastActiveAt?: number;
  tokenHash: string;
  createdAt: number;
  expiresAt: number;
  absoluteExpiresAt: number;
};
export type RemovalReason = 'expired' | 'renewed' | 'revoked' | 'shutdown';
export class GuestSessions {
  private tokens = new Map<string, GuestSession>();
  private sessions = new Map<string, GuestSession>();
  onRemove: (id: string, reason: RemovalReason) => void = () => {};
  constructor(
    private env: Environment,
    readonly now: () => number = Date.now,
  ) {}
  get cookieName() {
    return this.env.NODE_ENV === 'production'
      ? '__Host-nazrul_guest'
      : 'nazrul_guest';
  }
  private hash(token: string) {
    return createHash('sha256').update(token).digest('hex');
  }
  private token() {
    return randomBytes(32).toString('base64url');
  }
  readToken(header: string | undefined): string | null {
    if (!header) return null;
    if (header.length > 8192) throw new AppError(401, 'UNAUTHORIZED');
    const values = header
      .split(';')
      .map((part) => part.trim())
      .filter((part) => part.split('=')[0] === this.cookieName);
    if (!values.length) return null;
    const token = values[0]!.slice(this.cookieName.length + 1);
    if (values.length !== 1 || !/^[A-Za-z0-9_-]{43}$/.test(token))
      throw new AppError(401, 'UNAUTHORIZED');
    return token;
  }
  fromCookie(header: string | undefined) {
    const token = this.readToken(header);
    if (!token) throw new AppError(401, 'UNAUTHORIZED');
    const session = this.tokens.get(this.hash(token));
    if (!session || !this.byId(session.id))
      throw new AppError(401, 'UNAUTHORIZED');
    return session;
  }
  byId(id: string) {
    const session = this.sessions.get(id);
    if (
      session &&
      (session.expiresAt <= this.now() ||
        session.absoluteExpiresAt <= this.now())
    ) {
      this.remove(id, 'expired');
      return undefined;
    }
    return session;
  }
  create() {
    this.sweep();
    if (this.sessions.size >= this.env.MAX_SESSIONS)
      throw new AppError(503, 'CAPACITY');
    const now = this.now();
    const token = this.token();
    const session: GuestSession = {
      id: randomUUID(),
      tokenHash: this.hash(token),
      createdAt: now,
      expiresAt: now + this.env.SESSION_IDLE_SECONDS * 1000,
      absoluteExpiresAt: now + this.env.SESSION_ABSOLUTE_SECONDS * 1000,
    };
    this.tokens.set(session.tokenHash, session);
    this.sessions.set(session.id, session);
    return { session, token };
  }
  renew(session: GuestSession) {
    if (!this.byId(session.id)) throw new AppError(401, 'UNAUTHORIZED');
    this.tokens.delete(session.tokenHash);
    // Rotation terminates existing connections; the client reconnects using the new cookie.
    this.onRemove(session.id, 'renewed');
    const token = this.token();
    session.tokenHash = this.hash(token);
    session.expiresAt = Math.min(
      this.now() + this.env.SESSION_IDLE_SECONDS * 1000,
      session.absoluteExpiresAt,
    );
    this.tokens.set(session.tokenHash, session);
    return { session, token };
  }
  remove(id: string, reason: RemovalReason) {
    const session = this.sessions.get(id);
    if (!session) return;
    this.sessions.delete(id);
    this.tokens.delete(session.tokenHash);
    this.onRemove(id, reason);
  }
  sweep() {
    for (const id of this.sessions.keys()) this.byId(id);
  }
  metadata() {
    return [...this.sessions.values()].map(
      ({ id, lastActiveAt, createdAt }) => ({ id, lastActiveAt, createdAt }),
    );
  }
  clear() {
    for (const id of this.sessions.keys()) this.remove(id, 'shutdown');
  }
}
