import {
  dashboard,
  dashboardQuery,
  analyticsCsv,
} from '../analytics/dashboard.js';
import { sql } from 'drizzle-orm';
import { savedCase } from '../saved/admin.js';
import { severitySchema } from '@nazrul-stranger/shared';
import { Router } from 'express';
import { z } from 'zod';
import type { Runtime } from '../../core/runtime.js';
import { AppError } from '../../core/errors.js';
import {
  allowedOrigin,
  remoteAddress,
  secureTransport,
} from '../../core/origin.js';
import {
  adminCookieName,
  adminCookieOptions,
  readAdminCookie,
  csrfToken,
  validCsrf,
} from './cookies.js';
import {
  loginSchema,
  querySchema,
  platformSchema,
  reasonSchema,
} from './contracts.js';
export function administrationRouter(runtime: Runtime) {
  const router = Router();
  const env = runtime.env;
  const service = runtime.administration;
  let authenticating = false;
  router.use((req, res, next) => {
    res.set({ 'Cache-Control': 'no-store', Pragma: 'no-cache' });
    if (!secureTransport(req, env)) return next(new AppError(403, 'FORBIDDEN'));
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      if (!allowedOrigin(req.headers.origin, env))
        return next(new AppError(403, 'FORBIDDEN'));
      if (!req.is('application/json'))
        return next(new AppError(415, 'INVALID_INPUT'));
    }
    next();
  });
  router.post('/login', async (req, res) => {
    const input = loginSchema.safeParse(req.body);
    if (!input.success) throw new AppError(400, 'INVALID_INPUT');
    const address = runtime.limiter.addressKey(remoteAddress(req, env));
    const account = runtime.limiter.addressKey(
      input.data.username.toLowerCase(),
    );
    if (
      !runtime.limiter.allow(`admin-ip:${address}`, 5, 900000) ||
      !runtime.limiter.allow(`admin-name:${account}`, 5, 900000) ||
      !runtime.limiter.allow('admin-login-global', 20, 900000) ||
      authenticating
    ) {
      res.set('Retry-After', '900');
      throw new AppError(429, 'RATE_LIMITED');
    }
    authenticating = true;
    try {
      const token = await service.repo.authenticateAdmin(
        input.data.username,
        input.data.password,
        input.data.code,
      );
      res.cookie(adminCookieName(env), token, {
        ...adminCookieOptions(env),
        maxAge: env.ADMIN_SESSION_SECONDS * 1000,
      });
      res.json({
        ...(await service.repo.adminIdentity(token)),
        csrf: csrfToken(token),
      });
    } finally {
      authenticating = false;
    }
  });
  router.use(async (req, res, next) => {
    try {
      const token = readAdminCookie(req.headers.cookie, env);
      const actor = await service.repo.adminIdentity(token);
      if (
        req.method !== 'GET' &&
        req.method !== 'HEAD' &&
        !validCsrf(token, req.headers['x-csrf-token'])
      )
        throw new AppError(403, 'FORBIDDEN');
      res.locals.adminToken = token;
      res.locals.actor = actor;
      next();
    } catch (error) {
      if (error instanceof AppError && error.status === 401)
        res.clearCookie(adminCookieName(env), adminCookieOptions(env));
      next(error);
    }
  });
  const roles = (...allowed: string[]) => {
    return (
      _req: import('express').Request,
      res: import('express').Response,
      next: import('express').NextFunction,
    ) => {
      if (!allowed.includes(res.locals.actor.role))
        return next(new AppError(403, 'FORBIDDEN'));
      next();
    };
  };
  router.post(
    '/reports/saved-access',
    roles('administrator', 'moderator'),
    async (req, res) => {
      const p = z
        .strictObject({
          id: z.uuid(),
          purpose: z.literal('investigate_report'),
          kind: z.enum(['messages', 'security', 'delete']),
          offset: z.number().int().min(0).max(5000).default(0),
        })
        .safeParse(req.body);
      if (!p.success) throw new AppError(400, 'INVALID_INPUT');
      res.json(
        await savedCase(
          runtime,
          res.locals.adminToken,
          p.data.id,
          p.data.kind,
          p.data.offset,
        ),
      );
    },
  );
  router.post(
    '/saved/delete-identity',
    roles('administrator'),
    async (req, res) => {
      const p = z
        .strictObject({ id: z.uuid(), reason: reasonSchema })
        .safeParse(req.body);
      if (!p.success || !runtime.saved)
        throw new AppError(400, 'INVALID_INPUT');
      await service.repo.db.transaction(async (tx) => {
        const actor = await service.authorize(tx, res.locals.adminToken, [
          'administrator',
        ]);
        await service.audit(
          tx,
          actor.id,
          'data_deleted',
          p.data.id,
          p.data.reason,
        );
        runtime.saved!.deleteLive(p.data.id);
        await tx.execute(
          sql`DELETE FROM saved_identities WHERE id=${p.data.id}`,
        );
      });
      res.json({ ok: true });
    },
  );
  router.get('/session', (_req, res) =>
    res.json({ ...res.locals.actor, csrf: csrfToken(res.locals.adminToken) }),
  );
  router.post('/logout', async (_req, res) => {
    await service.repo.logoutAdmin(res.locals.adminToken);
    res.clearCookie(adminCookieName(env), adminCookieOptions(env));
    res.json({ ok: true });
  });
  router.get('/overview', async (_req, res) =>
    res.json(await service.overview()),
  );
  router.get('/analytics', async (req, res) => {
    if (!Object.keys(req.query).length)
      return res.json(await service.analytics());
    const input = dashboardQuery.safeParse(req.query);
    if (!input.success) throw new AppError(400, 'INVALID_INPUT');
    const data = await dashboard(runtime, input.data);
    if (input.data.format === 'csv')
      return res
        .type('text/csv')
        .set(
          'Content-Disposition',
          `attachment; filename=netrokona-analytics-${data.range.start}-${data.range.end}.csv`,
        )
        .send(analyticsCsv(data));
    res.json(data);
  });
  for (const kind of ['guests', 'conversations', 'reports', 'bans', 'audit'])
    router.get('/' + kind, async (req, res) => {
      const query = querySchema.safeParse(req.query);
      if (!query.success) throw new AppError(400, 'INVALID_INPUT');
      res.json(await service.list(kind, query.data));
    });
  router.get('/settings', roles('administrator'), (_req, res) =>
    res.json({
      configured: service.platform,
      effectiveRetention: {
        savedEnabled: env.SAVED_STRANGERS_ENABLED === 'true',
        identityDays: env.SAVED_IDENTITY_DAYS,
        historyDays: env.SAVED_HISTORY_DAYS,
        securityDays: env.SAVED_SECURITY_DAYS,
        mode: env.MESSAGE_RETENTION_MODE,
        hours: env.MODERATION_CONTENT_RETENTION_HOURS,
        guestDays: env.GUEST_METADATA_RETENTION_DAYS,
        chatDays: env.CHAT_METADATA_RETENTION_DAYS,
        reportDays: env.REPORT_RETENTION_DAYS,
      },
      retentionApplies: 'next-restart',
      canEnableRetention: Boolean(
        env.RETENTION_ENCRYPTION_KEY && env.RETENTION_OPERATOR_ACK === 'true',
      ),
    }),
  );
  router.post('/settings', roles('administrator'), async (req, res) => {
    const p = platformSchema.safeParse(req.body);
    if (!p.success) throw new AppError(400, 'INVALID_INPUT');
    await service.saveSettings(res.locals.adminToken, p.data);
    res.json({ ok: true });
  });
  router.post(
    '/bans',
    roles('administrator', 'moderator'),
    async (req, res) => {
      const p = z
        .strictObject({
          guestId: z.uuid(),
          minutes: z.number().int().min(1).max(43200),
          reason: reasonSchema,
        })
        .safeParse(req.body);
      if (!p.success) throw new AppError(400, 'INVALID_INPUT');
      await service.ban(
        res.locals.adminToken,
        p.data.guestId,
        p.data.minutes,
        p.data.reason,
      );
      res.json({ ok: true });
    },
  );
  router.post(
    '/bans/revoke',
    roles('administrator', 'moderator'),
    async (req, res) => {
      const p = z
        .strictObject({ id: z.uuid(), reason: reasonSchema })
        .safeParse(req.body);
      if (!p.success) throw new AppError(400, 'INVALID_INPUT');
      await service.revokeBan(res.locals.adminToken, p.data.id, p.data.reason);
      res.json({ ok: true });
    },
  );
  router.post(
    '/reports/assign',
    roles('administrator', 'moderator'),
    async (req, res) => {
      const p = z.strictObject({ id: z.uuid() }).safeParse(req.body);
      if (!p.success) throw new AppError(400, 'INVALID_INPUT');
      await service.repo.assignReport(res.locals.adminToken, p.data.id);
      res.json({ ok: true });
    },
  );
  router.post(
    '/reports/decide',
    roles('administrator', 'moderator'),
    async (req, res) => {
      const p = z
        .strictObject({
          id: z.uuid(),
          decision: z.enum(['dismissed', 'warned', 'restricted', 'banned']),
          minutes: z.number().int().min(1).max(43200).default(1440),
        })
        .safeParse(req.body);
      if (!p.success) throw new AppError(400, 'INVALID_INPUT');
      await runtime.persistence!.decideReport(
        res.locals.adminToken,
        p.data.id,
        p.data.decision,
        p.data.minutes,
      );
      await runtime.saved?.initialize();
      runtime.sweep();
      res.json({ ok: true });
    },
  );
  router.post(
    '/reports/triage',
    roles('administrator', 'moderator'),
    async (req, res) => {
      const p = z
        .strictObject({ id: z.uuid(), severity: severitySchema })
        .safeParse(req.body);
      if (!p.success) throw new AppError(400, 'INVALID_INPUT');
      await service.caseAction(res.locals.adminToken, p.data.id, {
        severity: p.data.severity,
      });
      res.json({ ok: true });
    },
  );
  router.post(
    '/reports/notes',
    roles('administrator', 'moderator'),
    async (req, res) => {
      const p = z
        .strictObject({ id: z.uuid(), note: z.string().trim().min(1).max(500) })
        .safeParse(req.body);
      if (!p.success) throw new AppError(400, 'INVALID_INPUT');
      await service.caseAction(res.locals.adminToken, p.data.id, {
        note: p.data.note,
      });
      res.json({ ok: true });
    },
  );
  router.post(
    '/reports/context',
    roles('administrator', 'moderator'),
    async (req, res) => {
      const p = z
        .strictObject({
          id: z.uuid(),
          purpose: z.literal('investigate_report'),
        })
        .safeParse(req.body);
      if (!p.success) throw new AppError(400, 'INVALID_INPUT');
      const text = await service.readEvidence(
        res.locals.adminToken,
        p.data.id,
        'context',
      );
      res.json(JSON.parse(text!));
    },
  );
  router.post(
    '/reports/content',
    roles('administrator', 'moderator'),
    async (req, res) => {
      const p = z
        .strictObject({
          id: z.uuid(),
          purpose: z.literal('investigate_report'),
          offset: z.number().int().min(0).max(5000).default(0),
        })
        .safeParse(req.body);
      if (!p.success) throw new AppError(400, 'INVALID_INPUT');
      res.json({
        messages: await service.repo.readContent(
          res.locals.adminToken,
          p.data.id,
          p.data.purpose,
          p.data.offset,
        ),
      });
    },
  );
  router.post(
    '/reports/evidence',
    roles('administrator', 'moderator'),
    async (req, res) => {
      const p = z
        .strictObject({
          id: z.uuid(),
          purpose: z.literal('investigate_report'),
        })
        .safeParse(req.body);
      if (!p.success) throw new AppError(400, 'INVALID_INPUT');
      res.json({
        evidence: await service.readEvidence(res.locals.adminToken, p.data.id),
      });
    },
  );
  router.post(
    '/reports/delete-content',
    roles('administrator'),
    async (req, res) => {
      const p = z.strictObject({ id: z.uuid() }).safeParse(req.body);
      if (!p.success) throw new AppError(400, 'INVALID_INPUT');
      await service.deleteContent(res.locals.adminToken, p.data.id);
      res.json({ ok: true });
    },
  );
  router.use((_req, _res, next) => next(new AppError(404, 'NOT_FOUND')));
  return router;
}
