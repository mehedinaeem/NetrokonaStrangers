import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { resolve } from 'node:path';
import { readFile } from 'node:fs/promises';
import { parseEnv } from '../server/dist/server/src/config/env.js';
import { Runtime } from '../server/dist/server/src/core/runtime.js';
import { createApp } from '../server/dist/server/src/app.js';
import { createSocketServer } from '../server/dist/server/src/socket.js';
const runtimeOnly = process.argv.includes('--runtime-only');
async function listen(server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return `http://127.0.0.1:${server.address().port}`;
}
async function production() {
  // No database is contacted: this verifies compiled imports, static serving and public route isolation.
  // Real database startup/migrations are covered by the separate PostgreSQL CI job.
  const env = parseEnv({
    NODE_ENV: 'production',
    APP_ORIGIN: 'https://netrochat.live',
    DATABASE_URL: 'postgresql://unused.invalid/not_used',
    TRUST_PROXY_HOPS: '1',
  });
  const runtime = new Runtime(env, () => {});
  const server = createServer(createApp(env, runtime));
  const sockets = createSocketServer(server, env, runtime);
  const base = await listen(server);
  const headers = { 'x-forwarded-proto': 'https' };
  try {
    const health = await fetch(base + '/api/health', {
      headers: { ...headers, Origin: env.APP_ORIGIN },
    });
    assert.equal(health.status, 200);
    assert.equal((await health.json()).status, 'ok');
    const oldOrigin = await fetch(base + '/api/health', {
      headers: { ...headers, Origin: 'https://previous-app.herokuapp.com' },
    });
    assert.equal(
      oldOrigin.status,
      403,
      'Custom-domain migration must preserve exact production origin checks',
    );
    const response = await fetch(base + '/', { headers });
    assert.equal(response.status, 200);
    const html = await response.text();
    assert.match(html, /id="root"/);
    const script = html.match(/src="(\/assets\/[^"]+\.js)"/)[1];
    const js = await fetch(base + script, {
      headers: { ...headers, 'Accept-Encoding': 'gzip' },
    });
    assert.equal(js.status, 200);
    assert.equal(js.headers.get('content-encoding'), 'gzip');
    assert.match(js.headers.get('cache-control'), /immutable/);
    assert.ok((await js.text()).length > 1000);
    const admin = await fetch(base + '/admin/login', { headers });
    assert.equal(admin.status, 200);
    assert.equal(admin.headers.get('cache-control'), 'no-store');
    assert.equal(
      (await fetch(base + '/api/admin/session', { headers })).status,
      401,
    );
    const presence = await fetch(base + '/api/presence', { headers });
    assert.equal(presence.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await presence.json(), { online: 0 });
    const missing = await fetch(base + '/api/does-not-exist', { headers });
    assert.equal(missing.status, 404);
    assert.match(missing.headers.get('content-type'), /json/);
    const redirect = await fetch(base + '/', { redirect: 'manual' });
    assert.equal(redirect.status, 308);
    assert.equal(redirect.headers.get('location'), env.APP_ORIGIN + '/');
    const worker = await fetch(base + '/sw.js', { headers });
    assert.equal(worker.status, 200);
    assert.equal(worker.headers.get('cache-control'), 'no-store');
    assert.match(await worker.text(), /\/offline\.html/);
    console.info(
      'Production static, compression, HTTPS and private-route smoke checks passed.',
    );
  } finally {
    runtime.shutdown();
    await new Promise((done) => sockets.close(done));
  }
}
async function development() {
  const { createServer: createViteServer } = await import('vite');
  const { io } = await import('socket.io-client');
  const env = parseEnv({ NODE_ENV: 'development' });
  const runtime = new Runtime(env, () => {});
  const server = createServer(createApp(env, runtime));
  const sockets = createSocketServer(server, env, runtime);
  const backend = await listen(server);
  const vite = await createViteServer({
    configFile: resolve('client/vite.config.ts'),
    root: resolve('client'),
    plugins: [
      {
        name: 'one-shot-smoke-server',
        configResolved(config) {
          // Null inline overrides are discarded during Vite config merging.
          // Apply this after resolution, before the core creates its watcher.
          config.server.watch = null;
        },
      },
    ],
    server: {
      host: '127.0.0.1',
      port: 0,
      strictPort: false,
      // This one-shot proxy check never edits source files or exercises HMR.
      // Avoid starting a filesystem watcher that can outlive early shutdown.
      watch: null,
      proxy: { '/api': backend, '/socket.io': { target: backend, ws: true } },
    },
  });
  assert.equal(vite.config.server.watch, null);
  let client;
  try {
    await vite.listen();
    // Complete the initial scan before a short smoke test can close the server.
    await vite.environments.client.depsOptimizer?.scanProcessing;
    const frontend = `http://127.0.0.1:${vite.httpServer.address().port}`;
    env.APP_ORIGIN = frontend;
    assert.equal((await fetch(frontend + '/api/health')).status, 200);
    assert.match(await (await fetch(frontend + '/')).text(), /@vite\/client/);
    const policy = await (await fetch(frontend + '/api/policy')).json();
    const guest = await fetch(frontend + '/api/guest/session', {
      method: 'POST',
      headers: { Origin: frontend, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        adult: true,
        rulesAccepted: true,
        policyVersion: policy.version,
      }),
    });
    assert.equal(guest.status, 201);
    const cookie = guest.headers
      .getSetCookie()
      .map((c) => c.split(';')[0])
      .join('; ');
    client = io(frontend, {
      autoConnect: false,
      transports: ['websocket'],
      reconnection: false,
      extraHeaders: { Origin: frontend, Cookie: cookie },
    });
    await new Promise((done, reject) => {
      const timer = setTimeout(
        () => reject(new Error('Development WebSocket proxy timed out')),
        5000,
      );
      client.once('connect', () => {
        clearTimeout(timer);
        done();
      });
      client.once('connect_error', (error) => {
        clearTimeout(timer);
        reject(error);
      });
      client.connect();
    });
    assert.equal(client.io.engine.transport.name, 'websocket');
    console.info(
      'Development API and authenticated WebSocket proxy smoke checks passed.',
    );
  } finally {
    client?.disconnect();
    await vite.environments.client.waitForRequestsIdle();
    await vite.close();
    runtime.shutdown();
    await new Promise((done) => sockets.close(done));
  }
}
async function main() {
  assert.ok(
    (await readFile('Procfile', 'utf8')).includes(
      'release: node server/dist/scripts/release.js',
    ),
  );
  await production();
  if (!runtimeOnly) await development();
}
void main().catch(() => {
  console.error(
    'Deployment smoke verification failed. Run the script locally to inspect static/proxy configuration; no credentials are logged.',
  );
  process.exitCode = 1;
});
