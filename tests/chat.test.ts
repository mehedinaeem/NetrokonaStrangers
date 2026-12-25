import { randomUUID } from 'node:crypto';
import { get } from 'node:http';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { fixture, event, ack } from './helpers.js';
import type { Socket } from 'socket.io-client';
async function pair(first: Socket, second: Socket) {
  const firstMatched = event<{ conversationId: string; resumed: boolean }>(
    first,
    'matchmaking:matched',
  );
  const secondMatched = event<{ conversationId: string; resumed: boolean }>(
    second,
    'matchmaking:matched',
  );
  assert.deepEqual(
    await ack(first, 'matchmaking:join', { interests: ['tea'] }),
    {
      ok: true,
    },
  );
  assert.deepEqual(
    await ack(second, 'matchmaking:join', { interests: ['tea'] }),
    {
      ok: true,
    },
  );
  const [a, b] = await Promise.all([firstMatched, secondMatched]);
  assert.equal(a.conversationId, b.conversationId);
  return a;
}
test('pair isolation, strict input validation, timestamps, typing, presence and no identifier disclosure', async () => {
  const logs: string[] = [];
  const app = await fixture({}, (level, event, fields) =>
    logs.push(JSON.stringify({ level, event, ...fields })),
  );
  try {
    const cookies = await Promise.all([app.guest(), app.guest(), app.guest()]);
    const [first, second, outsider] = await Promise.all(
      cookies.map((cookie) => app.connect(cookie)),
    );
    assert.ok(first && second && outsider);
    const received: unknown[] = [];
    outsider.on('chat:message', (message) => received.push(message));
    outsider.on('chat:typing', (typing) => received.push(typing));
    const matched = await pair(first, second);
    assert.deepEqual(Object.keys(matched).sort(), [
      'conversationId',
      'resumed',
      'startedAt',
    ]);
    assert.equal(app.runtime.presence.count, 3);
    assert.deepEqual(await (await app.request('/api/presence')).json(), {
      online: 3,
    });
    assert.equal(
      (
        await ack(outsider, 'chat:message', {
          clientMessageId: randomUUID(),
          conversationId: matched.conversationId,
          text: 'intrusion',
        })
      ).code,
      'NOT_MATCHED',
    );
    assert.equal(
      (
        await ack(first, 'chat:message', {
          clientMessageId: randomUUID(),
          conversationId: matched.conversationId,
          text: 'spoof',
          recipient: outsider.id,
        })
      ).code,
      'INVALID_INPUT',
    );
    assert.equal(
      (
        await ack(first, 'chat:message', {
          clientMessageId: randomUUID(),
          conversationId: matched.conversationId,
          text: ' ',
        })
      ).code,
      'INVALID_INPUT',
    );
    assert.equal(
      (
        await ack(first, 'chat:message', {
          clientMessageId: randomUUID(),
          conversationId: matched.conversationId,
          text: 'x'.repeat(2001),
        })
      ).code,
      'INVALID_INPUT',
    );
    const privateText = 'Private চা ☕ <script>alert(1)</script>';
    const delivered = event<{
      text: string;
      id: string;
      side: string;
      sentAt: number;
    }>(second, 'chat:message');
    const echoed = event<{ side: string }>(first, 'chat:message');
    assert.equal(
      (
        await ack(first, 'chat:message', {
          clientMessageId: randomUUID(),
          conversationId: matched.conversationId,
          text: privateText,
        })
      ).ok,
      true,
    );
    const message = await delivered;
    assert.equal(message.text, privateText);
    assert.equal(message.side, 'stranger');
    assert.equal(typeof message.sentAt, 'number');
    assert.equal((await echoed).side, 'self');
    assert.deepEqual(Object.keys(message).sort(), [
      'conversationId',
      'id',
      'sentAt',
      'side',
      'text',
    ]);
    const typing = event(second, 'chat:typing');
    assert.deepEqual(
      await ack(first, 'chat:typing', {
        conversationId: matched.conversationId,
        typing: true,
      }),
      {
        ok: true,
      },
    );
    assert.deepEqual(await typing, {
      conversationId: matched.conversationId,
      typing: true,
    });
    // HTTP response acts as a round-trip barrier after packet handling.
    await app.request('/api/health');
    assert.deepEqual(received, []);
    const output = logs.join('\n');
    assert.ok(!output.includes(privateText));
    for (const cookie of cookies) assert.ok(!output.includes(cookie));
    const ended = event(second, 'chat:partner-left');
    await ack(first, 'chat:leave', { conversationId: matched.conversationId });
    assert.deepEqual(await ended, { reason: 'left', temporary: false });
    assert.equal(
      (
        await ack(first, 'chat:message', {
          clientMessageId: randomUUID(),
          conversationId: matched.conversationId,
          text: 'after end',
        })
      ).code,
      'NOT_MATCHED',
    );
  } finally {
    await app.close();
  }
});
test('refresh retains the session and pairing during grace, with no transcript replay', async () => {
  const app = await fixture();
  try {
    const cookie = await app.guest();
    const first = await app.connect(cookie);
    const second = await app.connect(await app.guest());
    const matched = await pair(first, second);
    const peerOffline = event(second, 'matchmaking:state');
    first.disconnect();
    assert.deepEqual(await peerOffline, { state: 'RECONNECTING' });
    assert.equal(
      (
        await ack(second, 'chat:message', {
          clientMessageId: randomUUID(),
          conversationId: matched.conversationId,
          text: 'not buffered',
        })
      ).code,
      'PEER_OFFLINE',
    );
    const next = app.client(cookie);
    const resumed = event<{ conversationId: string; resumed: boolean }>(
      next,
      'matchmaking:matched',
    );
    const peerOnline = event(second, 'matchmaking:state');
    const replay: unknown[] = [];
    next.on('chat:message', (message) => replay.push(message));
    next.connect();
    assert.deepEqual(await resumed, {
      conversationId: matched.conversationId,
      startedAt: app.runtime.now(),
      resumed: true,
    });
    assert.deepEqual(await peerOnline, { state: 'MATCHED' });
    assert.deepEqual(replay, []);
    const delivered = event(second, 'chat:message');
    assert.equal(
      (
        await ack(next, 'chat:message', {
          clientMessageId: randomUUID(),
          conversationId: matched.conversationId,
          text: 'back again',
        })
      ).ok,
      true,
    );
    await delivered;
    const offlineAgain = event(second, 'matchmaking:state');
    next.disconnect();
    await offlineAgain;
    const ended = event(second, 'chat:partner-left');
    app.advance(21000);
    app.runtime.sweep();
    assert.deepEqual(await ended, { reason: 'disconnected', temporary: false });
    const fresh = await app.connect(cookie);
    assert.equal(
      (
        await ack(fresh, 'chat:message', {
          clientMessageId: randomUUID(),
          conversationId: matched.conversationId,
          text: 'old partner?',
        })
      ).code,
      'NOT_MATCHED',
    );
  } finally {
    await app.close();
  }
});
test('blocking ends a pair and prevents rematching within the current guest sessions; report schema excludes transcripts', async () => {
  const app = await fixture();
  try {
    const first = await app.connect(await app.guest());
    const second = await app.connect(await app.guest());
    const original = await pair(first, second);
    assert.equal(
      (
        await ack(first, 'moderation:report', {
          reason: 'spam',
          transcript: 'private',
        })
      ).code,
      'INVALID_INPUT',
    );
    assert.deepEqual(
      await ack(first, 'moderation:report', { reason: 'spam' }),
      { ok: true },
    );
    const ended = event(second, 'chat:partner-left');
    assert.deepEqual(await ack(first, 'moderation:block', {}), { ok: true });
    assert.deepEqual(await ended, { reason: 'blocked', temporary: false });
    await ack(first, 'matchmaking:join', { interests: [] });
    assert.equal(
      (
        await ack(first, 'chat:message', {
          clientMessageId: randomUUID(),
          conversationId: original.conversationId,
          text: 'blocked',
        })
      ).code,
      'NOT_MATCHED',
    );
    const third = await app.connect(await app.guest());
    const matched = event(first, 'matchmaking:matched');
    await ack(third, 'matchmaking:join', { interests: [] });
    await matched;
    await ack(second, 'matchmaking:join', { interests: [] });
    assert.equal(
      (
        await ack(second, 'chat:message', {
          clientMessageId: randomUUID(),
          conversationId: original.conversationId,
          text: 'isolated',
        })
      ).code,
      'NOT_MATCHED',
    );
  } finally {
    await app.close();
  }
});
test('queues time out without self-pairing and disconnected queued guests are removed', async () => {
  const app = await fixture({ SESSION_IDLE_SECONDS: '120' });
  try {
    const first = await app.connect(await app.guest());
    await ack(first, 'matchmaking:join', { interests: [] });
    await ack(first, 'matchmaking:join', { interests: [] });
    const empty = event(first, 'matchmaking:state');
    app.advance(60000);
    app.runtime.sweep();
    assert.deepEqual(await empty, { state: 'IDLE', reason: 'timeout' });
    assert.equal(
      (
        await ack(first, 'chat:message', {
          clientMessageId: randomUUID(),
          conversationId: '00000000-0000-4000-8000-000000000000',
          text: 'self?',
        })
      ).code,
      'NOT_MATCHED',
    );
    await ack(first, 'matchmaking:join', { interests: [] });
    first.disconnect();
    await delay(30);
    const second = await app.connect(await app.guest());
    const searching = event(second, 'matchmaking:state');
    await ack(second, 'matchmaking:join', { interests: [] });
    assert.deepEqual(await searching, { state: 'WAITING' });
  } finally {
    await app.close();
  }
});
test('HTTP creation, HTTP traffic, socket events and guest capacity are bounded', async () => {
  const limited = await fixture({ SESSION_CREATE_PER_MINUTE: '1' });
  try {
    await limited.guest();
    assert.equal(
      (
        await limited.request('/api/guest/session', {
          method: 'POST',
          body: JSON.stringify({ adult: true, rulesAccepted: true }),
        })
      ).status,
      429,
    );
  } finally {
    await limited.close();
  }
  const http = await fixture({ HTTP_RATE_PER_MINUTE: '1' });
  try {
    assert.equal((await http.request('/api/health')).status, 200);
    const rejected = await http.request('/api/health');
    assert.equal(rejected.status, 429);
    assert.equal(rejected.headers.get('retry-after'), '60');
  } finally {
    await http.close();
  }
  const capacity = await fixture({ MAX_SESSIONS: '1' });
  try {
    await capacity.guest();
    assert.equal(
      (
        await capacity.request('/api/guest/session', {
          method: 'POST',
          body: JSON.stringify({ adult: true, rulesAccepted: true }),
        })
      ).status,
      503,
    );
    capacity.advance(60000);
    await capacity.guest();
  } finally {
    await capacity.close();
  }
  const sockets = await fixture({ SOCKET_EVENTS_PER_MINUTE: '1' });
  try {
    const socket = await sockets.connect(await sockets.guest());
    assert.deepEqual(await ack(socket, 'matchmaking:cancel', {}), { ok: true });
    const rejected = event<{ code: string }>(socket, 'app:error');
    const disconnected = event(socket, 'disconnect');
    socket.emit('matchmaking:cancel', {});
    assert.equal((await rejected).code, 'RATE_LIMITED');
    await disconnected;
  } finally {
    await sockets.close();
  }
});
test('polling authentication, same-origin browser GETs, handshake limiting and shutdown cleanup', async () => {
  const app = await fixture({ HANDSHAKE_PER_MINUTE: '3' });
  try {
    const cookie = await app.guest();
    const polling = await app.connect(cookie, ['polling']);
    assert.equal(polling.connected, true);
    const handshake = `${app.base}/socket.io/?EIO=4&transport=polling`;
    const missing = await fetch(handshake);
    assert.equal(missing.status, 401);
    const allowed = await new Promise<number | undefined>((resolve, reject) => {
      const request = get(
        handshake,
        {
          headers: {
            Cookie: cookie,
            Host: new URL(app.env.APP_ORIGIN).host,
            'Sec-Fetch-Site': 'same-origin',
          },
        },
        (response) => {
          response.resume();
          resolve(response.statusCode);
        },
      );
      request.on('error', reject);
    });
    assert.equal(allowed, 200);
    const limited = await fetch(handshake, {
      headers: { Cookie: cookie, Origin: app.env.APP_ORIGIN },
    });
    assert.equal(limited.status, 401);
    const ended = event(polling, 'session:ended');
    app.runtime.shutdown();
    assert.deepEqual(await ended, { reason: 'shutdown' });
    assert.equal(app.runtime.presence.count, 0);
    assert.throws(() => app.runtime.sessions.fromCookie(cookie));
  } finally {
    await app.close();
  }
});

test('an authenticated guest cannot reuse another guest’s Engine.IO transport ID', async () => {
  const app = await fixture();
  try {
    const victimCookie = await app.guest();
    const attackerCookie = await app.guest();
    const victim = await app.connect(victimCookie, ['polling']);
    const sid = victim.io.engine.id;
    const response = await app.request(
      `/socket.io/?EIO=4&transport=polling&sid=${encodeURIComponent(sid)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain' },
        body: '42["matchmaking:join",{"interests":[]}]',
      },
      attackerCookie,
    );
    assert.equal(response.status, 401);
    assert.equal(victim.connected, true);
    assert.deepEqual(await ack(victim, 'matchmaking:cancel', {}), { ok: true });
  } finally {
    await app.close();
  }
});
