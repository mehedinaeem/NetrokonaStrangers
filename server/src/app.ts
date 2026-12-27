import {
  browserCategory,
  deviceCategory,
  osCategory,
} from './modules/analytics/metrics.js';
import { clientMetricsSchema } from '@nazrul-stranger/shared';
import { savedRouter } from './modules/saved/router.js';
import { retentionPolicy } from './db/policy.js';
import express from 'express';
import helmet from 'helmet';
import { fileURLToPath } from 'node:url';
import { healthRouter } from './modules/health/router.js';
import { guestRouter } from './modules/guests/router.js';
import { administrationRouter } from './modules/administration/router.js';
import type { Environment } from './config/env.js';
import { Runtime } from './core/runtime.js';
import { AppError, errorHandler } from './core/errors.js';
import {
  allowedOrigin,
  remoteAddress,
  secureTransport,
} from './core/origin.js';
export function createApp(env: Environment, runtime: Runtime) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', env.TRUST_PROXY_HOPS);
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          'script-src': ["'self'"],
          'object-src': ["'none'"],
          'frame-ancestors': ["'none'"],
          'form-action': ["'self'"],
        },
      },
    }),
  );
  app.use((req, res, next) => {
    if (
      env.NODE_ENV === 'production' &&
      !secureTransport(req, env) &&
      !req.path.toLowerCase().startsWith('/api/')
    ) {
      if (req.method === 'GET' || req.method === 'HEAD')
        return res.redirect(308, env.APP_ORIGIN + req.originalUrl);
      return next(new AppError(403, 'FORBIDDEN'));
    }
    next();
  });
  app.use((req, res, next) => {
    const started = performance.now();
    const visit =
      req.method === 'GET' &&
      req.path === '/' &&
      (req.headers.accept ?? '').includes('text/html') &&
      !/prefetch/i.test(
        String(req.headers['sec-purpose'] ?? req.headers.purpose ?? ''),
      );
    const agent = req.headers['user-agent'] ?? '';
    const device = visit ? deviceCategory(agent) : undefined;
    const os = visit ? osCategory(agent) : undefined;
    const browser = visit ? browserCategory(agent) : undefined;
    const geo = visit ? runtime.geo.lookup(remoteAddress(req, env)) : undefined;
    res.once('finish', () => {
      if (visit && device && os && browser && res.statusCode === 200) {
        runtime.count({
          visits: 1,
          [device + '_visits']: 1,
          ['os_' + os]: 1,
          ['browser_' + browser]: 1,
        });
        if (geo) runtime.countGeo(geo, 'visits');
      }
    });
    res.on('finish', () =>
      runtime.log('info', 'http_request', {
        status: res.statusCode,
        durationMs: Math.round(performance.now() - started),
      }),
    );
    next();
  });
  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    const key = runtime.limiter.addressKey(remoteAddress(req, env));
    if (
      !runtime.limiter.allow('http-global', 6000) ||
      !runtime.limiter.allow(`http:${key}`, env.HTTP_RATE_PER_MINUTE)
    ) {
      res.set('Retry-After', '60');
      next(new AppError(429, 'RATE_LIMITED'));
      return;
    }
    const origin = req.headers.origin;
    if (origin && !allowedOrigin(origin, env)) {
      next(new AppError(403, 'FORBIDDEN'));
      return;
    }
    if (origin && allowedOrigin(origin, env)) {
      res.set('Access-Control-Allow-Origin', origin);
      res.set('Access-Control-Allow-Credentials', 'true');
      res.vary('Origin');
    }
    if (req.method === 'OPTIONS') {
      if (!allowedOrigin(origin, env)) {
        next(new AppError(403, 'FORBIDDEN'));
        return;
      }
      res.set('Access-Control-Allow-Methods', 'GET,POST,DELETE,OPTIONS');
      res.set('Access-Control-Allow-Headers', 'Content-Type,X-CSRF-Token');
      res.status(204).end();
      return;
    }
    next();
  });
  app.use(express.json({ limit: '16kb', strict: true }));
  app.use('/api/health', healthRouter);
  app.use('/api/admin', administrationRouter(runtime));
  app.use('/admin', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (env.NODE_ENV === 'production' && !secureTransport(req, env)) {
      res.redirect(303, `${env.APP_ORIGIN}/admin/login`);
      return;
    }
    next();
  });
  app.use('/api', (req, _res, next) => {
    if (runtime.closing) {
      next(new AppError(503, 'CAPACITY'));
      return;
    }
    if (!secureTransport(req, env)) {
      next(new AppError(403, 'FORBIDDEN'));
      return;
    }
    if (!['GET', 'HEAD'].includes(req.method)) {
      if (!allowedOrigin(req.headers.origin, env)) {
        next(new AppError(403, 'FORBIDDEN'));
        return;
      }
      if (req.method === 'POST' && !req.is('application/json')) {
        next(new AppError(415, 'INVALID_INPUT'));
        return;
      }
    }
    next();
  });
  app.post('/api/metrics/client', (req, res, next) => {
    const key = runtime.limiter.addressKey(remoteAddress(req, env));
    if (!runtime.limiter.allow(`client-metrics:${key}`, 10))
      return next(new AppError(429, 'RATE_LIMITED'));
    const parsed = clientMetricsSchema.safeParse(req.body);
    if (!parsed.success) return next(new AppError(400, 'INVALID_INPUT'));
    runtime.count({
      [`screen_${parsed.data.screen}`]: 1,
      [`mode_${parsed.data.displayMode}`]: 1,
    });
    res.status(204).end();
  });
  app.use('/api/saved', savedRouter(runtime));
  app.get('/api/platform', (_req, res) => res.json(runtime.publicPlatform()));
  app.use('/api/guest', (req, _res, next) => {
    if (
      req.method === 'POST' &&
      req.path === '/session' &&
      runtime.administration.platform.maintenance
    )
      return next(new AppError(503, 'MAINTENANCE'));
    next();
  });
  app.get('/api/policy', (_req, res) => res.json(retentionPolicy(env)));
  app.get('/api/privacy', (_req, res) =>
    res.json({
      persisted: Boolean(env.DATABASE_URL),
      guestDays: env.GUEST_METADATA_RETENTION_DAYS,
      chatDays: env.CHAT_METADATA_RETENTION_DAYS,
      reportDays: env.REPORT_RETENTION_DAYS,
      auditDays: env.AUDIT_RETENTION_DAYS,
      analyticsDays: env.ANALYTICS_RETENTION_DAYS,
      sessionIdleSeconds: env.SESSION_IDLE_SECONDS,
      sessionAbsoluteSeconds: env.SESSION_ABSOLUTE_SECONDS,
      reconnectSeconds: env.RECONNECT_GRACE_SECONDS,
      adminSessionSeconds: env.ADMIN_SESSION_SECONDS,
      operatorEmail: env.OPERATOR_CONTACT_EMAIL ?? null,
    }),
  );
  app.use(
    '/api/guest',
    guestRouter(
      env,
      runtime.sessions,
      runtime.limiter,
      runtime.persistence,
      (id, room) => runtime.leaveGuest(id, room),
      runtime.saved,
      (id, ip) => runtime.observeGuestGeo(id, ip),
    ),
  );
  app.get('/api/presence/stream', (req, res, next) => {
    if (runtime.presence.subscriberCount >= 200)
      return next(new AppError(503, 'CAPACITY'));
    res.set({
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-store',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.flushHeaders();
    res.write('retry: 10000\n\n');
    const write = (online: number) => {
      if (res.destroyed || res.writableEnded) return;
      if (!res.write(`data: ${JSON.stringify({ online })}\n\n`)) res.destroy();
    };
    const unsubscribe = runtime.presence.subscribe(write, () => res.end());
    const heartbeat = setInterval(() => {
      if (res.destroyed || res.writableEnded) return;
      if (!res.write(': heartbeat\n\n')) res.destroy();
    }, 20000);
    heartbeat.unref();
    res.on('error', () => res.destroy());
    res.on('close', () => {
      clearInterval(heartbeat);
      unsubscribe();
    });
  });
  app.get('/api/presence', (_req, res) => {
    res.json({ online: runtime.presence.count });
  });
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'NOT_FOUND' });
  });
  if (env.NODE_ENV === 'production') {
    const clientDist = fileURLToPath(
      new URL('../../../../client/dist/', import.meta.url),
    );
    app.get('/assets/:filename', (req, res, next) => {
      const filename = req.params.filename;
      if (
        !/^[A-Za-z0-9_.-]+\.(js|css)$/.test(filename) ||
        !req.headers['accept-encoding'] ||
        !req.acceptsEncodings('gzip')
      )
        return next();
      res.vary('Accept-Encoding');
      res.set({
        'Content-Encoding': 'gzip',
        'Content-Type': filename.endsWith('.css')
          ? 'text/css; charset=utf-8'
          : 'application/javascript; charset=utf-8',
        'Cache-Control': 'public, max-age=31536000, immutable',
      });
      res.sendFile(
        'assets/' + filename + '.gz',
        { root: clientDist, dotfiles: 'deny' },
        (error) => {
          if (error) {
            res.removeHeader('Content-Encoding');
            res.removeHeader('Content-Type');
            next();
          }
        },
      );
    });
    app.use(
      express.static(clientDist, {
        index: false,
        setHeaders: (res, path) => {
          if (path.endsWith('/sw.js')) {
            res.setHeader('Cache-Control', 'no-store');
            res.setHeader('Service-Worker-Allowed', '/');
          } else if (path.includes('/assets/'))
            res.setHeader(
              'Cache-Control',
              'public, max-age=31536000, immutable',
            );
          else res.setHeader('Cache-Control', 'no-cache');
        },
      }),
    );
    app.get('/{*path}', (req, res, next) => {
      if (!req.accepts('html') || req.path.includes('.')) return next();
      res
        .set(
          'Cache-Control',
          req.path === '/admin' || req.path.startsWith('/admin/')
            ? 'no-store'
            : 'no-cache',
        )
        .sendFile('index.html', { root: clientDist });
    });
  }
  app.use((_req, res) => {
    res.status(404).json({ error: 'NOT_FOUND' });
  });
  app.use(errorHandler(runtime.log));
  return app;
}
