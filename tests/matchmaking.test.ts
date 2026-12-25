import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Matchmaking } from '../server/src/modules/matchmaking/service.js';
import { Chat } from '../server/src/modules/chat/service.js';
import { fixture, ack, event } from './helpers.js';
function engine(random: (max: number) => number = () => 0) {
  let now = 100000;
  let enabled = true;
  const connected = new Set<string>();
  const blocked = new Set<string>();
  const rooms = new Chat(() => now);
  const notices: { id: string; name: string; data: unknown }[] = [];
  const matchmaking = new Matchmaking(
    rooms,
    (id) => connected.has(id),
    (a, b) => enabled && !blocked.has([a, b].sort().join(':')),
    (id, name, data) => notices.push({ id, name, data }),
    () => now,
    random,
  );
  function connect(id: string) {
    connected.add(id);
    matchmaking.connect(id);
  }
  function disconnect(id: string) {
    connected.delete(id);
    matchmaking.disconnect(id);
  }
  function invariant() {
    let waiting = 0;
    for (const id of connected) {
      const state = matchmaking.state(id);
      const room = rooms.get(id);
      if (state === 'WAITING') {
        waiting++;
        assert.equal(room, undefined);
      }
      if (room) {
        assert.ok(['MATCHED', 'RECONNECTING'].includes(state));
        assert.equal(room.members.length, 2);
        assert.notEqual(room.members[0], room.members[1]);
        for (const member of room.members)
          assert.equal(rooms.get(member), room);
      }
    }
    assert.equal(matchmaking.queueSize, waiting);
  }
  return {
    matchmaking,
    rooms,
    connect,
    disconnect,
    blocked,
    notices,
    invariant,
    advance: (ms: number) => {
      now += ms;
    },
    enable: (value: boolean) => {
      enabled = value;
    },
  };
}
test('all five states, cancel, queue expiry, disconnect and strict reconnect deadline cleanup', () => {
  const e = engine();
  const m = e.matchmaking;
  assert.equal(m.state('a'), 'DISCONNECTED');
  e.connect('a');
  assert.equal(m.state('a'), 'IDLE');
  m.join('a', []);
  assert.equal(m.state('a'), 'WAITING');
  m.cancel('a');
  assert.equal(m.state('a'), 'IDLE');
  assert.equal(m.queueSize, 0);
  m.join('a', []);
  e.advance(60000);
  m.sweep();
  assert.equal(m.state('a'), 'IDLE');
  e.connect('b');
  m.join('a', []);
  m.join('b', []);
  assert.equal(m.state('a'), 'MATCHED');
  e.invariant();
  e.disconnect('a');
  assert.equal(m.state('a'), 'RECONNECTING');
  assert.equal(m.state('b'), 'RECONNECTING');
  e.invariant();
  e.advance(19999);
  e.connect('a');
  assert.equal(m.state('a'), 'MATCHED');
  e.disconnect('a');
  e.advance(20000);
  e.connect('a'); // No sweep first: cannot resurrect an expired room.
  assert.equal(e.rooms.get('a'), undefined);
  assert.equal(m.state('a'), 'IDLE');
  assert.equal(m.state('b'), 'IDLE');
  e.invariant();
  e.disconnect('a');
  assert.equal(m.state('a'), 'DISCONNECTED');
});
test('indexed random selection changes the partner; no self-match or duplicate entries', () => {
  const partners: string[] = [];
  for (const random of [() => 0, (max: number) => Math.max(0, max - 2)]) {
    const e = engine(random);
    const m = e.matchmaking;
    e.enable(false);
    for (const id of ['a', 'b', 'c']) {
      e.connect(id);
      m.join(id, []);
      m.join(id, []);
    }
    assert.equal(m.queueSize, 3);
    e.enable(true);
    e.connect('d');
    m.join('d', []);
    partners.push(e.rooms.peer('d')!);
    assert.match(e.rooms.get('d')!.id, /^[a-f0-9-]{36}$/);
    e.invariant();
  }
  assert.notEqual(partners[0], partners[1]);
});
test('shared interests have priority; mismatch falls back after three seconds and repeated joins do not extend wait', () => {
  const e = engine();
  const m = e.matchmaking;
  e.connect('a');
  e.connect('b');
  m.join('a', ['tea']);
  m.join('b', ['music']);
  assert.equal(m.queueSize, 2);
  e.connect('c');
  m.join('c', ['tea']);
  assert.equal(e.rooms.peer('a'), 'c');
  m.leave('c');
  m.join('a', ['tea']);
  e.advance(2999);
  m.join('b', ['books']);
  assert.equal(e.rooms.get('b'), undefined);
  e.advance(1);
  m.sweep();
  assert.equal(e.rooms.peer('b'), 'a');
  e.invariant();
});
test('skip atomically requeues only the requester; alternatives beat recent peers and old skip packets are harmless', () => {
  const e = engine();
  const m = e.matchmaking;
  for (const id of ['a', 'b', 'c']) e.connect(id);
  m.join('a', []);
  m.join('b', []);
  const original = e.rooms.get('a')!.id;
  m.join('c', []);
  m.skip('a', original);
  assert.equal(e.rooms.peer('a'), 'c');
  assert.equal(m.state('b'), 'IDLE');
  const next = e.rooms.get('a')!.id;
  m.skip('a', original);
  assert.equal(e.rooms.get('a')!.id, next);
  m.leave('a', original);
  assert.equal(e.rooms.get('a')!.id, next);
  m.cancel('a');
  assert.equal(e.rooms.get('a')!.id, next);
  m.join('a', []);
  assert.equal(e.rooms.get('a')!.id, next);
  e.invariant();
  m.leave('a');
  e.blocked.add('b:c');
  m.join('c', []);
  m.join('b', []);
  m.join('a', []);
  assert.equal(e.rooms.peer('a'), 'b'); // c was the immediate previous peer; choose b.
  e.invariant();
});
test('blocked pairs never match and session removal cleans rooms and references', () => {
  const e = engine();
  const m = e.matchmaking;
  e.blocked.add('a:b');
  e.connect('a');
  e.connect('b');
  m.join('a', []);
  m.join('b', []);
  e.advance(4000);
  m.sweep();
  assert.equal(m.queueSize, 2);
  assert.equal(e.rooms.get('a'), undefined);
  e.connect('c');
  m.join('c', []);
  const room = e.rooms.get('c')!;
  const peer = e.rooms.peer('c')!;
  m.forget('c');
  assert.equal(e.rooms.get(peer), undefined);
  assert.equal(m.state('c'), 'DISCONNECTED');
  assert.equal(m.state(peer), 'IDLE');
  assert.ok(room.id);
  e.disconnect('a');
  m.sweep();
  e.invariant();
});
test('simultaneous socket joins, duplicate joins, cancellation and stale skip packets preserve exclusive room membership', async () => {
  const app = await fixture({
    SESSION_CREATE_PER_MINUTE: '100',
    HANDSHAKE_PER_MINUTE: '100',
    HTTP_RATE_PER_MINUTE: '1000',
  });
  try {
    const cookies = await Promise.all(
      Array.from({ length: 12 }, () => app.guest()),
    );
    const clients = await Promise.all(
      cookies.map((cookie) => app.connect(cookie)),
    );
    const ids = cookies.map(
      (cookie) => app.runtime.sessions.fromCookie(cookie).id,
    );
    const matches = clients.map((client) =>
      event<{ conversationId: string }>(client, 'matchmaking:matched'),
    );
    await Promise.all(
      clients.map((client) =>
        ack(client, 'matchmaking:join', { interests: [] }),
      ),
    );
    const matched = await Promise.all(matches);
    assert.equal(new Set(matched.map((match) => match.conversationId)).size, 6);
    for (const id of ids) {
      assert.equal(app.runtime.matchmaking.state(id), 'MATCHED');
      assert.equal(app.runtime.chat.get(id)?.members.length, 2);
    }
    assert.equal(app.runtime.matchmaking.queueSize, 0);
    assert.equal(app.runtime.presence.count, 12);
    const original = app.runtime.chat.get(ids[0]!)!;
    const first = clients[0]!;
    await Promise.all([
      ack(first, 'matchmaking:join', {}),
      ack(first, 'matchmaking:cancel', {}),
      ack(first, 'matchmaking:skip', { conversationId: original.id }),
      ack(first, 'matchmaking:skip', { conversationId: original.id }),
    ]);
    assert.equal(app.runtime.matchmaking.state(ids[0]!), 'WAITING');
    assert.equal(app.runtime.matchmaking.queueSize, 1);
    assert.equal(
      app.runtime.chat.get(original.members.find((id) => id !== ids[0])!),
      undefined,
    );
    await Promise.all([
      ack(first, 'matchmaking:cancel', {}),
      ack(first, 'matchmaking:cancel', {}),
    ]);
    assert.equal(app.runtime.matchmaking.state(ids[0]!), 'IDLE');
    assert.equal(app.runtime.matchmaking.queueSize, 0);
  } finally {
    await app.close();
  }
});
test('competing skip, leave and disconnect events cannot hijack a new room; unknown room fields fail validation', async () => {
  const app = await fixture();
  try {
    const cookies = await Promise.all([app.guest(), app.guest(), app.guest()]);
    const [a, b, c] = await Promise.all(
      cookies.map((cookie) => app.connect(cookie)),
    );
    assert.ok(a && b && c);
    const ids = cookies.map(
      (cookie) => app.runtime.sessions.fromCookie(cookie).id,
    );
    await ack(a, 'matchmaking:join', {});
    await ack(b, 'matchmaking:join', {});
    const old = app.runtime.chat.get(ids[0]!)!.id;
    assert.equal(
      (await ack(c, 'matchmaking:join', { room: old })).code,
      'INVALID_INPUT',
    );
    await ack(c, 'matchmaking:skip', { conversationId: old });
    assert.equal(app.runtime.chat.get(ids[0]!)!.id, old);
    await ack(c, 'matchmaking:join', {});
    await Promise.all([
      ack(a, 'matchmaking:skip', { conversationId: old }),
      ack(b, 'chat:leave', { conversationId: old }),
      ack(a, 'matchmaking:skip', { conversationId: old }),
    ]);
    assert.equal(app.runtime.chat.peer(ids[0]!), ids[2]);
    assert.notEqual(app.runtime.chat.get(ids[0]!)!.id, old);
    const peerLeft = event(c, 'chat:partner-left');
    a.disconnect();
    await peerLeft;
    assert.equal(app.runtime.matchmaking.state(ids[2]!), 'RECONNECTING');
    const resumed = app.client(cookies[0]!);
    const restored = event(resumed, 'matchmaking:matched');
    resumed.connect();
    await restored;
    assert.equal(app.runtime.chat.peer(ids[0]!), ids[2]);
    assert.equal(app.runtime.presence.count, 3);
  } finally {
    await app.close();
  }
});

test('deterministic event interleavings preserve queue and room invariants across joins, skips, cancels, disconnects and sweeps', () => {
  const e = engine((max) => Math.floor(max / 2));
  const m = e.matchmaking;
  const ids = Array.from({ length: 24 }, (_, index) => `guest-${index}`);
  const connected = new Set(ids);
  for (const id of ids) e.connect(id);
  let seed = 14251;
  function random(max: number) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed % max;
  }
  for (let step = 0; step < 2000; step++) {
    const id = ids[random(ids.length)]!;
    if (!connected.has(id)) {
      connected.add(id);
      e.connect(id);
    } else
      switch (random(7)) {
        case 0:
        case 1:
          m.join(id, []);
          break;
        case 2:
          m.cancel(id);
          break;
        case 3: {
          const room = e.rooms.get(id);
          if (room) {
            m.skip(id, room.id);
            m.skip(id, room.id);
          }
          break;
        }
        case 4:
          m.leave(id, e.rooms.get(id)?.id);
          break;
        case 5:
          connected.delete(id);
          e.disconnect(id);
          break;
        case 6:
          e.advance(1000);
          m.sweep();
          break;
      }
    e.invariant();
    const rooms = new Map<string, Set<string>>();
    for (const member of ids) {
      const room = e.rooms.get(member);
      if (!room) continue;
      const members = rooms.get(room.id) ?? new Set<string>();
      members.add(member);
      rooms.set(room.id, members);
    }
    for (const members of rooms.values()) assert.equal(members.size, 2);
  }
  e.advance(61000);
  m.sweep();
  assert.equal(m.queueSize, 0);
  e.invariant();
});

test('message and typing packets from an old conversation cannot cross into a new pairing', async () => {
  const app = await fixture();
  try {
    const cookies = await Promise.all([app.guest(), app.guest(), app.guest()]);
    const [a, b, c] = await Promise.all(
      cookies.map((cookie) => app.connect(cookie)),
    );
    assert.ok(a && b && c);
    const id = app.runtime.sessions.fromCookie(cookies[0]!).id;
    await ack(a, 'matchmaking:join', {});
    await ack(b, 'matchmaking:join', {});
    const old = app.runtime.chat.get(id)!.id;
    await ack(c, 'matchmaking:join', {});
    await ack(a, 'matchmaking:skip', { conversationId: old });
    const current = app.runtime.chat.get(id)!.id;
    assert.notEqual(current, old);
    const received: unknown[] = [];
    c.on('chat:message', (message) => received.push(message));
    c.on('chat:typing', (typing) => received.push(typing));
    assert.equal(
      (
        await ack(a, 'chat:message', {
          clientMessageId: randomUUID(),
          conversationId: old,
          text: 'private to previous peer',
        })
      ).code,
      'NOT_MATCHED',
    );
    assert.equal(
      (await ack(a, 'chat:typing', { conversationId: old, typing: true })).code,
      'NOT_MATCHED',
    );
    assert.deepEqual(received, []);
    const delivered = event<{ text: string }>(c, 'chat:message');
    assert.equal(
      (
        await ack(a, 'chat:message', {
          clientMessageId: randomUUID(),
          conversationId: current,
          text: 'hello to this peer',
        })
      ).ok,
      true,
    );
    assert.equal((await delivered).text, 'hello to this peer');
  } finally {
    await app.close();
  }
});

test('upazila preferences prioritize a shared area and fall back without requiring location', () => {
  const e = engine();
  for (const id of ['a', 'b', 'c']) e.connect(id);
  e.matchmaking.join('a', ['area-durgapur']);
  e.matchmaking.join('b', ['area-sadar']);
  assert.equal(e.matchmaking.queueSize, 2);
  e.matchmaking.join('c', ['area-durgapur']);
  assert.equal(e.rooms.peer('a'), 'c');
  e.matchmaking.leave('c');
  e.matchmaking.join('a', ['area-durgapur']);
  e.advance(3000);
  e.matchmaking.sweep();
  assert.equal(e.rooms.peer('b'), 'a');
  e.invariant();
});

test('direct matching accepts only two eligible idle guests and never steals a queued or active guest', () => {
  const e = engine();
  for (const id of ['a', 'b', 'c']) e.connect(id);
  e.matchmaking.join('c', []);
  assert.equal(e.matchmaking.direct('a', 'c'), false);
  assert.equal(e.matchmaking.direct('a', 'a'), false);
  assert.equal(e.matchmaking.direct('a', 'b'), true);
  const original = e.rooms.get('a')!.id;
  assert.equal(e.matchmaking.direct('a', 'b'), false);
  assert.equal(e.rooms.get('a')!.id, original);
  assert.equal(e.matchmaking.state('c'), 'WAITING');
  e.invariant();
});
