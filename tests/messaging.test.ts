import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fixture, ack, event } from './helpers.js';
import type { ChatMessage, MessageRequest } from '@nazrul-stranger/shared';
async function pair(app: Awaited<ReturnType<typeof fixture>>) {
  const cookies = [await app.guest(), await app.guest()];
  const first = await app.connect(cookies[0]!);
  const second = await app.connect(cookies[1]!);
  const match = event<{ conversationId: string }>(first, 'matchmaking:matched');
  await ack(first, 'matchmaking:join', {});
  await ack(second, 'matchmaking:join', {});
  const { conversationId } = await match;
  return {
    first,
    second,
    cookies,
    conversationId,
    payload: (text = 'চা আর adda ☕ 🌿'): MessageRequest => ({
      conversationId,
      clientMessageId: randomUUID(),
      text,
    }),
  };
}
test('server IDs, timestamps, sender acknowledgments and recipient-only delivery receipts contain no guest identifiers', async () => {
  const app = await fixture();
  try {
    const { first, second, conversationId, payload } = await pair(app);
    const delivered = event<ChatMessage>(second, 'chat:message');
    const self = event<ChatMessage>(first, 'chat:message');
    const data = payload();
    const response = await ack(first, 'chat:message', data);
    assert.equal(response.ok, true);
    assert.ok(response.message);
    assert.equal(response.message.delivery, 'sent');
    assert.match(response.message.id, /^[a-f0-9-]{36}$/);
    assert.notEqual(response.message.id, data.clientMessageId);
    assert.equal(response.message.sentAt, app.runtime.now());
    const message = await delivered;
    assert.equal(message.text, data.text);
    assert.equal(message.id, response.message.id);
    assert.equal(message.side, 'stranger');
    assert.deepEqual(Object.keys(message).sort(), [
      'conversationId',
      'id',
      'sentAt',
      'side',
      'text',
    ]);
    assert.equal((await self).side, 'self');
    assert.equal(
      (await ack(first, 'chat:received', { conversationId, id: message.id }))
        .code,
      'NOT_MATCHED',
    );
    const receipt = event(first, 'chat:receipt');
    assert.deepEqual(
      await ack(second, 'chat:received', { conversationId, id: message.id }),
      { ok: true },
    );
    assert.deepEqual(await receipt, {
      conversationId,
      id: message.id,
      deliveredAt: app.runtime.now(),
    });
    const repeated = await ack(first, 'chat:message', data);
    assert.equal(repeated.message?.delivery, 'delivered');
    assert.equal(repeated.message?.id, message.id);
  } finally {
    await app.close();
  }
});
test('lost acknowledgments and retry redelivery reuse IDs and timestamps; conflicting retry bodies are rejected', async () => {
  const app = await fixture();
  try {
    const { first, second, payload, conversationId } = await pair(app);
    const received: ChatMessage[] = [];
    second.on('chat:message', (message) => received.push(message));
    const data = payload('a private retry');
    const original = await ack(first, 'chat:message', data);
    assert.ok(original.message);
    const retry = await ack(first, 'chat:message', data);
    assert.deepEqual(retry, original);
    assert.equal(received.length, 1);
    assert.equal(
      (
        await ack(first, 'chat:message', {
          ...data,
          text: 'changed after sending',
        })
      ).code,
      'DUPLICATE_CONFLICT',
    );
    app.advance(1500);
    const redelivered = event(second, 'chat:message');
    const afterReconnect = await ack(first, 'chat:message', data);
    await redelivered;
    assert.equal(afterReconnect.message?.id, original.message.id);
    assert.equal(afterReconnect.message?.sentAt, original.message.sentAt);
    assert.equal(new Set(received.map((message) => message.id)).size, 1);
    await ack(second, 'chat:received', {
      conversationId,
      id: original.message.id,
    });
    app.advance(1500);
    await ack(first, 'chat:message', data);
    assert.equal(received.length, 2, 'delivered messages are not rebroadcast');
  } finally {
    await app.close();
  }
});
test('reconnection retries are scoped to the same current room, with no public history or stored plaintext', async () => {
  const app = await fixture();
  try {
    const { first, second, cookies, conversationId, payload } = await pair(app);
    const data = payload('private content is never retained server side');
    const original = await ack(first, 'chat:message', data);
    assert.ok(original.message);
    const id = app.runtime.sessions.fromCookie(cookies[0]).id;
    const serialized = JSON.stringify(
      app.runtime.chat.get(id),
      (_key, value: unknown) =>
        value instanceof Map ? [...value.values()] : value,
    );
    assert.ok(!serialized.includes(data.text));
    assert.ok(!serialized.includes('"text":'));
    const offline = event(second, 'chat:partner-left');
    first.disconnect();
    await offline;
    const resumed = app.client(cookies[0]);
    const matched = event(resumed, 'matchmaking:matched');
    resumed.connect();
    await matched;
    const retried = await ack(resumed, 'chat:message', data);
    assert.equal(retried.message?.id, original.message.id);
    const receipt = event(resumed, 'chat:receipt');
    await ack(second, 'chat:received', {
      conversationId,
      id: original.message.id,
    });
    await receipt;
    for (const path of [
      '/api/conversations',
      '/api/chat/history',
      `/api/chat/${conversationId}`,
    ])
      assert.equal((await app.request(path)).status, 404);
    await ack(resumed, 'chat:leave', { conversationId });
    assert.equal(app.runtime.chat.get(id), undefined);
    assert.equal(
      (await ack(resumed, 'chat:message', data)).code,
      'NOT_MATCHED',
    );
  } finally {
    await app.close();
  }
});
test('configured text bounds, valid Bangla/emoji and rejection of malformed text, rich payloads and identity spoofing', async () => {
  const app = await fixture({ MAX_MESSAGE_LENGTH: '5' });
  try {
    const { first, second, payload } = await pair(app);
    assert.equal((await ack(first, 'chat:message', payload('বাংলা'))).ok, true);
    assert.equal(
      (await ack(first, 'chat:message', payload('😊\nhi'))).ok,
      true,
    );
    for (const text of ['', '   ', '123456', '\u0000', '\ud800'])
      assert.equal(
        (await ack(first, 'chat:message', payload(text))).code,
        'INVALID_INPUT',
      );
    for (const extra of [
      { html: '<b>hi</b>' },
      { image: 'https://example.com/a.jpg' },
      { file: {} },
      { recipient: second.id },
      { id: randomUUID(), sentAt: 1 },
    ])
      assert.equal(
        (await ack(first, 'chat:message', { ...payload('hello'), ...extra }))
          .code,
        'INVALID_INPUT',
      );
    assert.equal(
      (await ack(first, 'chat:message', { ...payload('hi'), text: 123 })).code,
      'INVALID_INPUT',
    );
  } finally {
    await app.close();
  }
});
test('message minute/burst limits and bounded metadata reject flooding without evicting retry keys', async () => {
  const rate = await fixture({ CHAT_MESSAGES_PER_MINUTE: '2' });
  try {
    const { first, payload } = await pair(rate);
    for (let index = 0; index < 2; index++)
      assert.equal((await ack(first, 'chat:message', payload())).ok, true);
    assert.equal(
      (await ack(first, 'chat:message', payload())).code,
      'RATE_LIMITED',
    );
  } finally {
    await rate.close();
  }
  const burst = await fixture({ CHAT_MESSAGE_BURST: '1' });
  try {
    const { first, payload } = await pair(burst);
    assert.equal((await ack(first, 'chat:message', payload())).ok, true);
    assert.equal(
      (await ack(first, 'chat:message', payload())).code,
      'RATE_LIMITED',
    );
  } finally {
    await burst.close();
  }
  const bounded = await fixture({ MAX_MESSAGES_PER_CONVERSATION: '1' });
  try {
    const { first, payload } = await pair(bounded);
    const data = payload();
    const original = await ack(first, 'chat:message', data);
    assert.equal(original.ok, true);
    assert.equal(
      (await ack(first, 'chat:message', payload())).code,
      'MESSAGE_LIMIT',
    );
    assert.deepEqual(await ack(first, 'chat:message', data), original);
  } finally {
    await bounded.close();
  }
});
test('typing indicators expire and receipt/message injection from another room is denied', async () => {
  const app = await fixture({ TYPING_TIMEOUT_MS: '1000' });
  try {
    const { first, second, conversationId, payload } = await pair(app);
    const stranger = await app.connect(await app.guest());
    const typing = event(second, 'chat:typing');
    await ack(first, 'chat:typing', { conversationId, typing: true });
    assert.deepEqual(await typing, { conversationId, typing: true });
    const stopped = event(second, 'chat:typing');
    app.advance(1000);
    app.runtime.sweep();
    assert.deepEqual(await stopped, { conversationId, typing: false });
    const accepted = await ack(first, 'chat:message', payload());
    assert.ok(accepted.message);
    assert.equal(
      (
        await ack(stranger, 'chat:received', {
          conversationId,
          id: accepted.message.id,
        })
      ).code,
      'NOT_MATCHED',
    );
    assert.equal(
      (await ack(stranger, 'chat:message', payload('intrusion'))).code,
      'NOT_MATCHED',
    );
    const ended = event(second, 'chat:partner-left');
    await ack(first, 'chat:leave', { conversationId });
    await ended;
    assert.equal(
      (
        await ack(second, 'chat:received', {
          conversationId,
          id: accepted.message.id,
        })
      ).code,
      'NOT_MATCHED',
    );
  } finally {
    await app.close();
  }
});

test('concurrent retry packets collapse to one submission and retry keys cannot impersonate the other sender', async () => {
  const app = await fixture();
  try {
    const { first, second, payload } = await pair(app);
    const incoming: ChatMessage[] = [];
    second.on('chat:message', (message) => incoming.push(message));
    const data = payload('one logical message');
    const responses = await Promise.all(
      Array.from({ length: 6 }, () => ack(first, 'chat:message', data)),
    );
    assert.ok(responses.every((response) => response.ok));
    assert.equal(
      new Set(responses.map((response) => response.message?.id)).size,
      1,
    );
    assert.equal(incoming.length, 1);
    assert.equal(app.runtime.analytics.snapshot().messages, 1);
    const own = event<ChatMessage>(first, 'chat:message');
    const opposite = await ack(second, 'chat:message', {
      ...data,
      text: 'a different sender owns this text',
    });
    assert.equal(opposite.ok, true);
    assert.notEqual(opposite.message?.id, responses[0]?.message?.id);
    const received = await own;
    assert.equal(received.side, 'stranger');
    assert.equal('clientMessageId' in received, false);
    assert.equal(received.text, 'a different sender owns this text');
  } finally {
    await app.close();
  }
});
