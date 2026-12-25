import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chatReducer, initialModel } from '../client/src/lib/chat-model.js';
import type { ChatMessage, MessageReceipt } from '@nazrul-stranger/shared';
const conversationId = '00000000-0000-4000-8000-000000000001';
const clientMessageId = '00000000-0000-4000-8000-000000000002';
const id = '00000000-0000-4000-8000-000000000003';
function matched() {
  return chatReducer(initialModel, {
    type: 'matched',
    data: { conversationId, startedAt: 100, resumed: false },
  });
}
test('pending messages, echoes, acknowledgments and receipts reconcile into one line without regressing delivery', () => {
  let model = chatReducer(matched(), {
    type: 'enqueue',
    data: {
      id: `pending:${clientMessageId}`,
      conversationId,
      clientMessageId,
      text: 'হ্যালো ☕',
      side: 'self',
      delivery: 'sending',
    },
  });
  const message: ChatMessage = {
    id,
    conversationId,
    clientMessageId,
    text: 'হ্যালো ☕',
    side: 'self',
    sentAt: 200,
  };
  model = chatReducer(model, { type: 'message', data: message, unread: false });
  const receipt: MessageReceipt = {
    id,
    conversationId,
    clientMessageId,
    sentAt: 200,
    delivery: 'sent',
  };
  model = chatReducer(model, {
    type: 'receipt',
    data: { id, conversationId, deliveredAt: 210 },
  });
  model = chatReducer(model, { type: 'ack', data: receipt });
  model = chatReducer(model, { type: 'message', data: message, unread: false });
  model = chatReducer(model, {
    type: 'failed',
    clientMessageId,
    delivery: 'uncertain',
    error: 'REQUEST_TIMEOUT',
  });
  assert.equal(model.messages.length, 1);
  assert.equal(model.messages[0]?.delivery, 'delivered');
  assert.equal(model.messages[0]?.id, id);
  assert.equal(model.messages[0]?.sentAt, 200);
});
test('unread messages count unique unseen incoming lines only and clear with conversation state', () => {
  const incoming: ChatMessage = {
    id,
    conversationId,
    text: '<script>plain text</script>',
    side: 'stranger',
    sentAt: 200,
  };
  let model = chatReducer(matched(), {
    type: 'message',
    data: incoming,
    unread: true,
  });
  model = chatReducer(model, { type: 'message', data: incoming, unread: true });
  assert.equal(model.unread, 1);
  model = chatReducer(model, {
    type: 'message',
    data: { ...incoming, id: 'another' },
    unread: false,
  });
  assert.equal(model.unread, 1);
  assert.equal(
    chatReducer(model, {
      type: 'message',
      data: { ...incoming, conversationId: 'old-room' },
      unread: true,
    }),
    model,
  );
  model = chatReducer(model, {
    type: 'status',
    data: { state: 'IDLE', reason: 'left' },
  });
  assert.equal(model.messages.length, 0);
  assert.equal(model.unread, 0);
  assert.equal(model.room, null);
});
test('current-conversation display memory is bounded and stale receipt/ack events cannot change a new room', () => {
  let model = matched();
  for (let index = 0; index < 240; index++)
    model = chatReducer(model, {
      type: 'message',
      data: {
        id: String(index),
        conversationId,
        text: String(index),
        side: 'stranger',
        sentAt: index,
      },
      unread: false,
    });
  assert.equal(model.messages.length, 200);
  assert.equal(model.messages[0]?.text, '40');
  const next = chatReducer(model, {
    type: 'matched',
    data: { conversationId: 'next-room', startedAt: 300, resumed: false },
  });
  assert.equal(next.messages.length, 0);
  assert.equal(
    chatReducer(next, {
      type: 'receipt',
      data: { id, conversationId, deliveredAt: 400 },
    }),
    next,
  );
  assert.equal(
    chatReducer(next, {
      type: 'ack',
      data: {
        id,
        conversationId,
        clientMessageId,
        sentAt: 200,
        delivery: 'delivered',
        deliveredAt: 210,
      },
    }),
    next,
  );
});
