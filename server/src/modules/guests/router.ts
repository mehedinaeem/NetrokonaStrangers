import type { SavedService } from '../saved/service.js';
import {
  readSavedCookie,
  savedCookieName,
  savedCookieOptions,
} from '../saved/cookies.js';
import type { Persistence } from '../../db/persistence.js';
import { retentionPolicy } from '../../db/policy.js';
import { Router, type Response } from 'express';
import {
  emptyEventSchema,
  guestConsentSchema,
  leaveRequestSchema,
} from '@nazrul-stranger/shared';
import type { Environment } from '../../config/env.js';
import { AppError } from '../../core/errors.js';
import type { RateLimiter } from '../../core/rate-limit.js';
import { remoteAddress } from '../../core/origin.js';
import type { GuestSession, GuestSessions } from './store.js';
export function guestRouter(
  env: Environment,
  sessions: GuestSessions,
  limiter: RateLimiter,
  persistence?: Persistence,
  endConversation?: (id: string, conversationId?: string) => void,
  saved?: SavedService,
  observeGeo?: (id: string, ip: string) => void,
) {
  const router = Router();
  const options = {
    httpOnly: true,
    secure: env.NODE_ENV === 'production',
    sameSite: 'strict' as const,
    path: '/',
  };
  const details = (session: GuestSession) => ({
    accepted: true,
    expiresAt: session.expiresAt,
    absoluteExpiresAt: session.absoluteExpiresAt,
  });
  function cookie(res: Response, token: string, session: GuestSession) {
    res.cookie(sessions.cookieName, token, {
      ...options,
      maxAge: Math.max(0, session.expiresAt - sessions.now()),
    });
  }
  router.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  router.use((req, res, next) => {
    try {
      if (sessions.readToken(req.headers.cookie))
        sessions.fromCookie(req.headers.cookie);
      next();
    } catch {
      res.clearCookie(sessions.cookieName, options);
      next(new AppError(401, 'UNAUTHORIZED'));
    }
  });
  router.post('/end', (req, res) => {
    const p = leaveRequestSchema.safeParse(req.body);
    if (!p.success) throw new AppError(400, 'INVALID_INPUT');
    const session = sessions.fromCookie(req.headers.cookie);
    if (!endConversation) throw new AppError(503, 'CAPACITY');
    endConversation(session.id, p.data.conversationId);
    res.json({ ok: true });
  });
  router.get('/session', (req, res) => {
    res.json(details(sessions.fromCookie(req.headers.cookie)));
  });
  async function bindSaved(
    req: import('express').Request,
    res: Response,
    session: GuestSession,
  ) {
    if (!saved) return;
    try {
      const returningCookie = readSavedCookie(req.headers.cookie, env);
      const { actor, token } = await saved.repository.identity(
        returningCookie,
        retentionPolicy(env).version,
      );
      const old = saved.bindings.get(session.id);
      if (old && old.id !== actor.id) {
        sessions.remove(session.id, 'revoked');
        res.clearCookie(sessions.cookieName, options);
        throw new AppError(401, 'UNAUTHORIZED');
      }
      const bound = await saved.repository.bind(
        token,
        session.id,
        remoteAddress(req, env),
        req.headers['user-agent'] ?? '',
        retentionPolicy(env).version,
        Boolean(returningCookie),
      );
      if (!sessions.byId(session.id)) throw new AppError(401, 'UNAUTHORIZED');
      // Only one live guest per returning identity; renewal retains its binding.
      for (const [id, a] of [...saved.bindings])
        if (a.id === actor.id && id !== session.id)
          sessions.remove(id, 'revoked');
      saved.bindings.set(session.id, bound);
      res.cookie(savedCookieName(env), token, {
        ...savedCookieOptions(env),
        maxAge: Math.max(0, actor.expires_at.getTime() - Date.now()),
      });
    } catch (error) {
      if (error instanceof AppError && error.status === 401) {
        res.clearCookie(savedCookieName(env), savedCookieOptions(env));
        res.clearCookie(sessions.cookieName, options);
      }
      throw error;
    }
  }
  router.post('/session', async (req, res) => {
    const consent = guestConsentSchema.safeParse(req.body);
    if (!consent.success) throw new AppError(400, 'INVALID_INPUT');
    const policy = retentionPolicy(env);
    if (
      (env.MESSAGE_RETENTION_MODE === 'moderation' || saved) &&
      consent.data.policyVersion !== policy.version
    )
      throw new AppError(409, 'POLICY_CHANGED');
    persistence?.assertAvailable();
    if (sessions.readToken(req.headers.cookie)) {
      const session = sessions.fromCookie(req.headers.cookie);
      observeGeo?.(session.id, remoteAddress(req, env));
      await bindSaved(req, res, session);
      res.json(details(session));
      return;
    }
    const key = limiter.addressKey(remoteAddress(req, env));
    if (!limiter.allow(`create:${key}`, env.SESSION_CREATE_PER_MINUTE)) {
      res.set('Retry-After', '60');
      throw new AppError(429, 'RATE_LIMITED');
    }
    const { session, token } = sessions.create();
    session.policyVersion = policy.version;
    try {
      if (persistence)
        await persistence.run(() => persistence.repository.guest(session));
    } catch (error) {
      sessions.remove(session.id, 'revoked');
      throw error;
    }
    // Persistence can yield to expiry, revocation or another renewal. Never issue a stale credential.
    if (
      sessions.byId(session.id)?.tokenHash !== session.tokenHash ||
      sessions.fromCookie(`${sessions.cookieName}=${token}`).id !== session.id
    )
      throw new AppError(401, 'UNAUTHORIZED');
    try {
      await bindSaved(req, res, session);
    } catch (error) {
      sessions.remove(session.id, 'revoked');
      throw error;
    }
    observeGeo?.(session.id, remoteAddress(req, env));
    cookie(res, token, session);
    res.status(201).json(details(session));
  });
  router.post('/renew', async (req, res) => {
    if (!emptyEventSchema.safeParse(req.body).success)
      throw new AppError(400, 'INVALID_INPUT');
    const { session, token } = sessions.renew(
      sessions.fromCookie(req.headers.cookie),
    );
    if (persistence) {
      try {
        await persistence.run(() => persistence.repository.guest(session));
      } catch (error) {
        sessions.remove(session.id, 'revoked');
        throw error;
      }
    }
    // Persistence can yield to expiry, revocation or another renewal. Never issue a stale credential.
    if (
      sessions.byId(session.id)?.tokenHash !== session.tokenHash ||
      sessions.fromCookie(`${sessions.cookieName}=${token}`).id !== session.id
    )
      throw new AppError(401, 'UNAUTHORIZED');
    cookie(res, token, session);
    res.json(details(session));
  });
  router.delete('/session', (req, res) => {
    sessions.remove(sessions.fromCookie(req.headers.cookie).id, 'revoked');
    res.clearCookie(sessions.cookieName, options);
    res.status(204).end();
  });
  return router;
}
