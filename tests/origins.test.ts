import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fixture, event, ack } from './helpers.js';
import { allowedOrigin } from '../server/src/core/origin.js';
import { parseEnv } from '../server/src/config/env.js';

test('local development accepts only explicit loopback aliases at the configured scheme and port', () => {
  const env = parseEnv({ NODE_ENV: 'development' });
  for (const origin of ['http://localhost:5173', 'http://127.0.0.1:5173'])
    assert.equal(allowedOrigin(origin, env), true);
  for (const origin of [
    undefined,
    'null',
    'http://localhost:9999',
    'https://localhost:5173',
    'http://localhost.evil.example:5173',
    'http://127.0.0.2:5173',
    'http://evil.example:5173',
    'http://localhost:5173/',
    'http://user@localhost:5173',
  ])
    assert.equal(allowedOrigin(origin, env), false, origin);
  const production = parseEnv({
    NODE_ENV: 'production',
    APP_ORIGIN: 'https://localhost:5173',
    DATABASE_URL: 'postgresql://localhost/test',
  });
  assert.equal(allowedOrigin('https://127.0.0.1:5173', production), false);
  assert.equal(allowedOrigin('https://localhost:5173', production), true);
  const remote = parseEnv({
    NODE_ENV: 'development',
    APP_ORIGIN: 'http://campus.example:5173',
  });
  assert.equal(allowedOrigin('http://localhost:5173', remote), false);
});

test('the Vite-displayed loopback address can create guests, connect sockets, type and deliver messages', async () => {
  const app = await fixture({ NODE_ENV: 'development' });
  const origin = 'http://127.0.0.1:5173';
  try {
    const cookies: string[] = [];
    for (let index = 0; index < 2; index++) {
      const response = await app.request('/api/guest/session', {
        method: 'POST',
        headers: { Origin: origin },
        body: JSON.stringify({ adult: true, rulesAccepted: true }),
      });
      assert.equal(response.status, 201);
      assert.equal(response.headers.get('access-control-allow-origin'), origin);
      cookies.push(response.headers.get('set-cookie')!.split(';')[0]!);
    }
    const first = app.client(cookies[0], origin);
    const second = app.client(cookies[1], origin);
    const readyA = event(first, 'connect');
    const readyB = event(second, 'connect');
    first.connect();
    second.connect();
    await Promise.all([readyA, readyB]);
    const matched = event<{ conversationId: string }>(
      first,
      'matchmaking:matched',
    );
    await ack(first, 'matchmaking:join', {});
    await ack(second, 'matchmaking:join', {});
    const room = await matched;
    const typing = event(second, 'chat:typing');
    await ack(first, 'chat:typing', {
      conversationId: room.conversationId,
      typing: true,
    });
    assert.deepEqual(await typing, {
      conversationId: room.conversationId,
      typing: true,
    });
    const message = event<{ id: string; text: string }>(second, 'chat:message');
    const result = await ack(first, 'chat:message', {
      conversationId: room.conversationId,
      clientMessageId: crypto.randomUUID(),
      text: 'Typing works: হ্যালো ☕',
    });
    assert.equal(result.ok, true);
    const delivered = await message;
    assert.equal(delivered.text, 'Typing works: হ্যালো ☕');
    const receipt = event(first, 'chat:receipt');
    await ack(second, 'chat:received', {
      conversationId: room.conversationId,
      id: delivered.id,
    });
    await receipt;
    assert.equal(
      (
        await app.request('/api/guest/session', {
          method: 'POST',
          headers: { Origin: 'http://evil.example' },
          body: '{}',
        })
      ).status,
      403,
    );
  } finally {
    await app.close();
  }
});
