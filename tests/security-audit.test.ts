import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import express from 'express';
import { privacyResponseSchema } from '@nazrul-stranger/shared';
import { fixture, ack, event } from './helpers.js';
import { parseEnv } from '../server/src/config/env.js';
import { GuestSessions } from '../server/src/modules/guests/store.js';
import { guestRouter } from '../server/src/modules/guests/router.js';
import { RateLimiter } from '../server/src/core/rate-limit.js';
import type { Persistence } from '../server/src/db/persistence.js';

test('production HTTPS redirects use the configured origin, deny insecure writes, and enforce a restrictive CSP', async () => {
  const app = await fixture({
    NODE_ENV: 'production',
    APP_ORIGIN: 'https://campus.example',
    DATABASE_URL: 'postgresql://localhost/test',
  });
  try {
    const response = await fetch(app.base + '/?next=https://evil.example', {
      redirect: 'manual',
      headers: { Host: 'evil.example' },
    });
    assert.equal(response.status, 308);
    assert.equal(
      response.headers.get('location'),
      'https://campus.example/?next=https://evil.example',
    );
    assert.match(
      response.headers.get('strict-transport-security')!,
      /max-age=/,
    );
    const csp = response.headers.get('content-security-policy')!;
    assert.match(csp, /script-src 'self'/);
    assert.match(csp, /frame-ancestors 'none'/);
    assert.match(csp, /object-src 'none'/);
    assert.equal((await fetch(app.base + '/', { method: 'POST' })).status, 403);
    assert.equal((await fetch(app.base + '/api/privacy')).status, 403);
  } finally {
    await app.close();
  }
});

test('public privacy settings are an explicit non-secret allowlist and guests cannot enumerate staff or sessions', async () => {
  const app = await fixture({
    OPERATOR_CONTACT_EMAIL: 'operator@example.org',
    ADMIN_ENCRYPTION_KEY: 'ab'.repeat(32),
    GUEST_METADATA_RETENTION_DAYS: '9',
    AUDIT_RETENTION_DAYS: '30',
  });
  try {
    const response = await app.request('/api/privacy');
    assert.equal(response.headers.get('cache-control'), 'no-store');
    const details = privacyResponseSchema.parse(await response.json());
    assert.equal(details.guestDays, 9);
    assert.equal(details.auditDays, 30);
    assert.equal(details.operatorEmail, 'operator@example.org');
    assert.ok(!JSON.stringify(details).includes(app.env.ADMIN_ENCRYPTION_KEY!));
    const cookie = await app.guest();
    for (const path of [
      '/api/admin/session',
      '/api/admin/guests',
      '/api/admin/settings',
      '/api/admin/audit',
    ])
      assert.equal((await app.request(path, {}, cookie)).status, 401);
    for (const path of [
      '/api/guest/sessions',
      '/api/messages',
      '/api/conversations',
    ])
      assert.equal((await app.request(path, {}, cookie)).status, 404);
    assert.throws(() =>
      parseEnv({ OPERATOR_CONTACT_EMAIL: 'javascript:alert(1)' }),
    );
  } finally {
    await app.close();
  }
});

test('forged room events and unknown events cannot inject text or disclose another pairing', async () => {
  const app = await fixture();
  try {
    const a = await app.connect(await app.guest()),
      b = await app.connect(await app.guest());
    const match = event<{ conversationId: string }>(a, 'matchmaking:matched');
    await ack(a, 'matchmaking:join', {});
    await ack(b, 'matchmaking:join', {});
    const room = await match;
    const outsider = await app.connect(await app.guest());
    const result = await ack(outsider, 'chat:message', {
      conversationId: room.conversationId,
      clientMessageId: crypto.randomUUID(),
      text: '<script>alert(1)</script>',
    });
    assert.equal(result.ok, false);
    assert.equal(result.code, 'NOT_MATCHED');
    const unknown = await ack(outsider, 'admin:conversations', {});
    assert.equal(unknown.ok, false);
    assert.equal(unknown.code, 'INVALID_INPUT');
  } finally {
    await app.close();
  }
});

test('guest creation and renewal never issue credentials revoked during a delayed persistence write', async () => {
  let now = Date.now();
  const env = parseEnv({ NODE_ENV: 'test' });
  const sessions = new GuestSessions(env, () => now);
  let release: () => void = () => {},
    entered: () => void = () => {};
  let delayed = false;
  const persistence = {
    assertAvailable() {},
    repository: {
      async guest() {
        if (delayed) {
          entered();
          await new Promise<void>((resolve) => {
            release = resolve;
          });
        }
      },
    },
    run<T>(job: () => Promise<T>) {
      return job();
    },
  } as unknown as Persistence;
  const app = express();
  app.use(express.json());
  app.use(guestRouter(env, sessions, new RateLimiter(), persistence));
  app.use(
    (
      error: { status?: number },
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction,
    ) => {
      res.status(error.status ?? 500).json({ error: 'UNAUTHORIZED' });
    },
  );
  const server = createServer(app);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const url = `http://127.0.0.1:${address.port}`;
  try {
    const original = await fetch(url + '/session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ adult: true, rulesAccepted: true }),
    });
    const cookie = original.headers.get('set-cookie')!.split(';')[0]!;
    delayed = true;
    let waiting = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const renewal = fetch(url + '/renew', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: '{}',
    });
    await waiting;
    sessions.remove(sessions.metadata()[0]!.id, 'revoked');
    release();
    assert.equal((await renewal).status, 401);
    waiting = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const creation = fetch(url + '/session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ adult: true, rulesAccepted: true }),
    });
    await waiting;
    now += env.SESSION_ABSOLUTE_SECONDS * 1000 + 1;
    release();
    const expired = await creation;
    assert.equal(expired.status, 401);
    assert.equal(expired.headers.get('set-cookie'), null);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
