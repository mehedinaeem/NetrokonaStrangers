import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import type { MessageReceipt, MessageRequest } from '@nazrul-stranger/shared';
import { AppError } from '../../core/errors.js';
export type Conversation = {
  id: string;
  members: readonly [string, string];
  startedAt: number;
};
export type DeliveryRecord = {
  id: string;
  ordinal: number;
  persisted?: boolean;
  persisting?: Promise<void>;
  clientMessageId: string;
  sender: string;
  recipient: string;
  digest: string;
  sentAt: number;
  lastAttemptAt: number;
  deliveredAt?: number;
};
type Room = Conversation & {
  submissions: Map<string, DeliveryRecord>;
  receipts: Map<string, DeliveryRecord>;
  typing: Map<string, number>;
  deliveredCount: number;
};
export class Chat {
  onStart: (room: Conversation) => void = () => {};
  onEnd: (room: Conversation, reason: string) => void = () => {};
  private conversations = new Map<string, Room>();
  private digestKey = randomBytes(32);
  constructor(
    private now: () => number = Date.now,
    private maxMessages = 1000,
  ) {}
  get(id: string): Conversation | undefined {
    return this.conversations.get(id);
  }
  peer(id: string) {
    return this.get(id)?.members.find((member) => member !== id);
  }
  start(first: string, second: string) {
    if (first === second || this.get(first) || this.get(second))
      throw new Error('Conversation invariant failed');
    const room: Room = {
      id: randomUUID(),
      members: [first, second],
      startedAt: this.now(),
      submissions: new Map(),
      receipts: new Map(),
      typing: new Map(),
      deliveredCount: 0,
    };
    this.conversations.set(first, room);
    this.conversations.set(second, room);
    this.onStart(room);
    return room;
  }
  private room(id: string, conversationId: string) {
    const room = this.conversations.get(id);
    if (!room || room.id !== conversationId)
      throw new AppError(409, 'NOT_MATCHED');
    return room;
  }
  private digest(text: string) {
    return createHmac('sha256', this.digestKey).update(text).digest('hex');
  }
  lookup(sender: string, data: MessageRequest) {
    const room = this.room(sender, data.conversationId);
    const record = room.submissions.get(`${sender}:${data.clientMessageId}`);
    if (record && record.digest !== this.digest(data.text))
      throw new AppError(409, 'DUPLICATE_CONFLICT');
    return record;
  }
  record(sender: string, data: MessageRequest) {
    const existing = this.lookup(sender, data);
    if (existing) return existing;
    const room = this.room(sender, data.conversationId);
    if (room.submissions.size >= this.maxMessages)
      throw new AppError(409, 'MESSAGE_LIMIT');
    const record: DeliveryRecord = {
      id: randomUUID(),
      ordinal: room.submissions.size + 1,
      clientMessageId: data.clientMessageId,
      sender,
      recipient: this.peer(sender)!,
      digest: this.digest(data.text),
      sentAt: this.now(),
      lastAttemptAt: -Infinity,
    };
    room.submissions.set(`${sender}:${data.clientMessageId}`, record);
    room.receipts.set(record.id, record);
    return record;
  }
  summary(conversationId: string, record: DeliveryRecord): MessageReceipt {
    return {
      conversationId,
      clientMessageId: record.clientMessageId,
      id: record.id,
      sentAt: record.sentAt,
      delivery: record.deliveredAt === undefined ? 'sent' : 'delivered',
      ...(record.deliveredAt === undefined
        ? {}
        : { deliveredAt: record.deliveredAt }),
    };
  }
  received(recipient: string, conversationId: string, id: string) {
    const room = this.room(recipient, conversationId);
    const record = room.receipts.get(id);
    if (!record || record.recipient !== recipient)
      throw new AppError(409, 'NOT_MATCHED');
    if (record.deliveredAt === undefined) {
      record.deliveredAt = this.now();
      room.deliveredCount++;
    }
    return record;
  }
  deliveryCount(id: string, conversationId: string) {
    return this.room(id, conversationId).deliveredCount;
  }
  longestActiveSeconds() {
    let longest: number | null = null;
    const now = this.now();
    for (const [id, room] of this.conversations) {
      if (id !== room.members[0]) continue;
      const elapsed = Math.max(0, Math.floor((now - room.startedAt) / 1000));
      longest = longest === null ? elapsed : Math.max(longest, elapsed);
    }
    return longest;
  }
  setTyping(id: string, conversationId: string, typing: boolean, ttl: number) {
    const room = this.room(id, conversationId);
    if (typing) room.typing.set(id, this.now() + ttl);
    else room.typing.delete(id);
  }
  clearTyping(id: string) {
    this.conversations.get(id)?.typing.delete(id);
  }
  expireTyping() {
    const updates: { recipient: string; conversationId: string }[] = [];
    // Each room is indexed by two guests; visit it only through its first member.
    for (const [id, room] of this.conversations)
      if (id === room.members[0])
        for (const [sender, deadline] of room.typing)
          if (deadline <= this.now()) {
            room.typing.delete(sender);
            updates.push({
              recipient: room.members.find((member) => member !== sender)!,
              conversationId: room.id,
            });
          }
    return updates;
  }
  end(id: string, reason = 'left') {
    const room = this.conversations.get(id);
    if (room) {
      this.onEnd(room, reason);
      for (const member of room.members) this.conversations.delete(member);
      room.submissions.clear();
      room.receipts.clear();
      room.typing.clear();
    }
    return room;
  }
}
