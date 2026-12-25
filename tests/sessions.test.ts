import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { fixture, event, ack } from './helpers.js';
test('guest creation requires adult rules consent, issues unique HttpOnly cookies and resumes on refresh', async () => {
  const app = await fixture();
  try {
    for (const body of [
      {},
      { adult: false, rulesAccepted: true },
      { adult: true, rulesAccepted: false },
      { adult: true, rulesAccepted: true, name: 'unnecessary' },
    ])
      assert.equal(
        (
          await app.request('/api/guest/session', {
            method: 'POST',
            body: JSON.stringify(body),
          })
        ).status,
        400,
      );
    const response = await app.request('/api/guest/session', {
      method: 'POST',
      body: JSON.stringify({ adult: true, rulesAccepted: true }),
    });
    assert.equal(response.status, 201);
    const header = response.headers.get('set-cookie')!;
    assert.match(header, /HttpOnly/);
    assert.match(header, /SameSite=Strict/);
    assert.match(header, /Path=\//);
    const cookie = header.split(';')[0]!;
    assert.match(cookie, /^nazrul_guest=[\w-]{43}$/);
    const details = await response.json();
    assert.deepEqual(Object.keys(details).sort(), [
      'absoluteExpiresAt',
      'accepted',
      'expiresAt',
    ]);
    const resumed = await app.request(
      '/api/guest/session',
      {
        method: 'POST',
        body: JSON.stringify({ adult: true, rulesAccepted: true }),
      },
      cookie,
    );
    assert.equal(resumed.status, 200);
    assert.equal(resumed.headers.get('set-cookie'), null);
    assert.deepEqual(await resumed.json(), details);
    assert.deepEqual(
      await (await app.request('/api/guest/session', {}, cookie)).json(),
      details,
    );
    assert.notEqual(await app.guest(), cookie);
  } finally {
    await app.close();
  }
});
test('cookies are host-only and Secure in production; insecure and untrusted origin mutations fail', async () => {
  const app = await fixture({
    NODE_ENV: 'production',
    APP_ORIGIN: 'https://campus.example',
    DATABASE_URL: 'postgresql://localhost/nazrul',
    TRUST_PROXY_HOPS: '1',
  });
  try {
    const response = await app.request('/api/guest/session', {
      method: 'POST',
      body: JSON.stringify({ adult: true, rulesAccepted: true }),
    });
    assert.equal(response.status, 201);
    const cookie = response.headers.get('set-cookie')!;
    assert.match(cookie, /^__Host-nazrul_guest=/);
    assert.match(cookie, /; Secure/);
    assert.match(cookie, /HttpOnly/);
    assert.doesNotMatch(cookie, /Domain=/);
    assert.equal(
      (
        await app.request('/api/guest/session', {
          method: 'POST',
          body: '{}',
          headers: { 'x-forwarded-proto': 'http' },
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await app.request('/api/guest/session', {
          method: 'POST',
          body: '{}',
          headers: { Origin: 'https://evil.example' },
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await fetch(app.base + '/api/guest/session', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-forwarded-proto': 'https',
          },
          body: '{}',
        })
      ).status,
      403,
    );
    const preflight = await app.request('/api/guest/session', {
      method: 'OPTIONS',
    });
    assert.equal(preflight.status, 204);
    assert.equal(
      preflight.headers.get('access-control-allow-origin'),
      app.env.APP_ORIGIN,
    );
  } finally {
    await app.close();
  }
});
test('invalid, duplicate, forged and expired cookies fail closed and are cleared', async () => {
  const app = await fixture();
  try {
    assert.equal((await app.request('/api/guest/session')).status, 401);
    const cookie = await app.guest();
    for (const invalid of [
      'nazrul_guest=broken',
      'nazrul_guest=%ZZ',
      `nazrul_guest=${randomBytes(32).toString('base64url')}`,
      `${cookie}; ${cookie}`,
      cookie.slice(0, -1) + (cookie.endsWith('A') ? 'B' : 'A'),
    ]) {
      const response = await app.request('/api/guest/session', {}, invalid);
      assert.equal(response.status, 401);
      assert.match(
        response.headers.get('set-cookie')!,
        /Expires=Thu, 01 Jan 1970/,
      );
    }
    app.advance(60000);
    assert.equal(
      (await app.request('/api/guest/session', {}, cookie)).status,
      401,
    );
    assert.throws(
      () => app.runtime.sessions.fromCookie(cookie),
      /UNAUTHORIZED/,
    );
  } finally {
    await app.close();
  }
});
test('renewal rotates bearer token, invalidates old credentials and never exceeds absolute expiry', async () => {
  const app = await fixture();
  try {
    let cookie = await app.guest();
    const oldCookie = cookie;
    const original = await (
      await app.request('/api/guest/session', {}, cookie)
    ).json();
    app.advance(40000);
    const response = await app.request(
      '/api/guest/renew',
      { method: 'POST', body: '{}' },
      cookie,
    );
    assert.equal(response.status, 200);
    cookie = response.headers.get('set-cookie')!.split(';')[0]!;
    assert.notEqual(cookie, oldCookie);
    assert.equal(
      (await app.request('/api/guest/session', {}, oldCookie)).status,
      401,
    );
    assert.ok((await response.json()).expiresAt > original.expiresAt);
    for (let index = 0; index < 6; index++) {
      app.advance(40000);
      const renewal = await app.request(
        '/api/guest/renew',
        { method: 'POST', body: '{}' },
        cookie,
      );
      assert.equal(renewal.status, 200);
      const data = await renewal.json();
      assert.ok(data.expiresAt <= original.absoluteExpiresAt);
      cookie = renewal.headers.get('set-cookie')!.split(';')[0]!;
    }
    app.advance(20000);
    assert.equal(
      (
        await app.request(
          '/api/guest/renew',
          { method: 'POST', body: '{}' },
          cookie,
        )
      ).status,
      401,
    );
  } finally {
    await app.close();
  }
});
test('socket authorization rejects missing/forged cookies, wrong origins and session IDs in auth/query', async () => {
  const app = await fixture();
  try {
    const cookie = await app.guest();
    for (const [credential, origin] of [
      [undefined, app.env.APP_ORIGIN],
      ['nazrul_guest=bad', app.env.APP_ORIGIN],
      [cookie, 'https://evil.example'],
    ]) {
      const socket = app.client(credential, origin);
      const rejected = event(socket, 'connect_error');
      socket.connect();
      await rejected;
      assert.equal(socket.connected, false);
      socket.disconnect();
    }
    const socket = app.client();
    socket.auth = { token: cookie.split('=')[1] };
    socket.io.opts.query = { token: cookie.split('=')[1]! };
    const rejected = event(socket, 'connect_error');
    socket.connect();
    await rejected;
    socket.disconnect();
    assert.equal(app.runtime.presence.count, 0);
    const valid = await app.connect(cookie);
    assert.equal(valid.connected, true);
    assert.equal(app.runtime.presence.count, 1);
    const duplicate = app.client(cookie);
    const duplicateError = event<Error>(duplicate, 'connect_error');
    duplicate.connect();
    assert.match((await duplicateError).message, /ALREADY_CONNECTED/);
    duplicate.disconnect();
    assert.equal((await app.request('/api/admin', {}, cookie)).status, 401);
  } finally {
    await app.close();
  }
});
test('socket session expiry is enforced on events and by sweeping idle connections', async () => {
  const app = await fixture();
  try {
    const cookie = await app.guest();
    const socket = await app.connect(cookie);
    const ended = event<{ reason: string }>(socket, 'session:ended');
    const disconnected = event(socket, 'disconnect');
    app.advance(60000);
    app.runtime.sweep();
    assert.equal((await ended).reason, 'expired');
    await disconnected;
    assert.equal(app.runtime.presence.count, 0);
    const expired = app.client(cookie);
    const rejected = event(expired, 'connect_error');
    expired.connect();
    await rejected;
    expired.disconnect();
    const second = await app.connect(await app.guest());
    app.advance(60000);
    const removed = event(second, 'disconnect');
    second.emit('matchmaking:join', { interests: [] });
    await removed;
    assert.equal(app.runtime.presence.count, 0);
  } finally {
    await app.close();
  }
});
test('revocation and renewal disconnect open sockets; renewed cookie can reconnect', async () => {
  const app = await fixture();
  try {
    const cookie = await app.guest();
    const socket = await app.connect(cookie);
    const ended = event<{ reason: string }>(socket, 'session:ended');
    const renewal = await app.request(
      '/api/guest/renew',
      { method: 'POST', body: '{}' },
      cookie,
    );
    assert.equal((await ended).reason, 'renewed');
    const newCookie = renewal.headers.get('set-cookie')!.split(';')[0]!;
    const next = await app.connect(newCookie);
    assert.deepEqual(await ack(next, 'matchmaking:cancel', {}), { ok: true });
    const revoked = event<{ reason: string }>(next, 'session:ended');
    assert.equal(
      (await app.request('/api/guest/session', { method: 'DELETE' }, newCookie))
        .status,
      204,
    );
    assert.equal((await revoked).reason, 'revoked');
    assert.equal(
      (await app.request('/api/guest/session', {}, newCookie)).status,
      401,
    );
  } finally {
    await app.close();
  }
});
