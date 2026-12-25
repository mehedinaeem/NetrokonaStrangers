import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseEnv } from '../server/src/config/env.js';
import { healthResponseSchema } from '../shared/src/index.js';
import { fixture } from './helpers.js';
test('environment rejects unsafe or malformed production configuration without secrets', () => {
  assert.throws(() => parseEnv({ PORT: '0' }), /PORT/);
  assert.throws(
    () => parseEnv({ DATABASE_URL: 'https://example.com' }),
    /DATABASE_URL/,
  );
  assert.throws(
    () => parseEnv({ NODE_ENV: 'production' }),
    /Production requires/,
  );
  assert.throws(
    () => parseEnv({ APP_ORIGIN: 'https://example.com/path' }),
    /APP_ORIGIN/,
  );
  assert.throws(
    () =>
      parseEnv({
        SESSION_IDLE_SECONDS: '600',
        SESSION_ABSOLUTE_SECONDS: '300',
      }),
    /SESSION_IDLE/,
  );
  assert.equal(parseEnv({}).PORT, 3000);
});
test('HTTP liveness, security headers, API isolation, administration and malformed requests', async () => {
  const app = await fixture();
  try {
    const response = await app.request('/api/health');
    assert.equal(response.status, 200);
    healthResponseSchema.parse(await response.json());
    assert.equal(response.headers.get('x-powered-by'), null);
    assert.ok(response.headers.get('content-security-policy'));
    for (const path of [
      '/api/admin',
      '/api/admin/users',
      '/admin',
      '/api/analytics',
    ])
      assert.equal(
        (await app.request(path)).status,
        path === '/api/analytics' || path === '/admin' ? 404 : 401,
      );
    assert.equal((await app.request('/api/missing')).status, 404);
    assert.equal(
      (await app.request('/api/guest/session', { method: 'POST', body: '{' }))
        .status,
      400,
    );
    assert.equal(
      (
        await app.request('/api/guest/session', {
          method: 'POST',
          body: JSON.stringify({ oversized: 'x'.repeat(18000) }),
        })
      ).status,
      413,
    );
    assert.equal(
      (await app.request('/api/presence')).headers.get('cache-control'),
      'no-store',
    );
    assert.deepEqual(await (await app.request('/api/presence')).json(), {
      online: 0,
    });
  } finally {
    await app.close();
  }
});
