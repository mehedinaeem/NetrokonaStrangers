import {
  DEFAULT_TEXT_LENGTH,
  type ChatMessage,
  type DeliveryReceipt,
  type MessageReceipt,
  type MatchmakingStatus,
  type MatchedPayload,
} from '@nazrul-stranger/shared';
export type MessageStatus =
  'sending' | 'sent' | 'delivered' | 'failed' | 'uncertain';
export type UiMessage = {
  id: string;
  conversationId: string;
  clientMessageId?: string;
  text: string;
  side: 'self' | 'stranger';
  sentAt?: number;
  delivery?: MessageStatus;
  error?: string;
};
export type Model = {
  status: MatchmakingStatus;
  room: MatchedPayload | null;
  lastConversationId?: string;
  lastConversationExpiresAt?: number;
  restrictionUntil?: number;
  messages: UiMessage[];
  typing: boolean;
  unread: number;
  online: number | null;
  connected: boolean;
  busy: boolean;
  error: string | null;
  accepted: boolean;
  ready: boolean;
  maxMessageLength: number;
  typingTimeoutMs: number;
  serverOffset: number;
};
export const initialModel: Model = {
  status: { state: 'DISCONNECTED' },
  room: null,
  messages: [],
  typing: false,
  unread: 0,
  online: null,
  connected: false,
  busy: false,
  error: null,
  accepted: false,
  ready: false,
  maxMessageLength: DEFAULT_TEXT_LENGTH,
  typingTimeoutMs: 3500,
  serverOffset: 0,
};
export type Action =
  | { type: 'patch'; data: Partial<Model> }
  | { type: 'status'; data: MatchmakingStatus }
  | { type: 'matched'; data: MatchedPayload }
  | { type: 'message'; data: ChatMessage; unread: boolean }
  | { type: 'enqueue'; data: UiMessage }
  | { type: 'ack'; data: MessageReceipt }
  | { type: 'receipt'; data: DeliveryReceipt }
  | {
      type: 'failed';
      clientMessageId: string;
      delivery: 'failed' | 'uncertain' | 'sending';
      error?: string;
    }
  | { type: 'clear' };
export function chatReducer(model: Model, action: Action): Model {
  switch (action.type) {
    case 'patch':
      return { ...model, ...action.data };
    case 'status':
      return {
        ...model,
        status: action.data,
        typing: false,
        ...(['IDLE', 'WAITING', 'DISCONNECTED'].includes(action.data.state)
          ? { room: null, messages: [], unread: 0 }
          : {}),
      };
    case 'matched':
      return {
        ...model,
        room: action.data,
        messages:
          model.room?.conversationId === action.data.conversationId
            ? model.messages
            : [],
        unread:
          model.room?.conversationId === action.data.conversationId
            ? model.unread
            : 0,
        typing: false,
        error: null,
      };
    case 'clear':
      return {
        ...model,
        messages: [],
        room: null,
        typing: false,
        unread: 0,
        error: null,
      };
    case 'enqueue':
      return {
        ...model,
        messages: [...model.messages.slice(-199), action.data],
      };
    case 'message': {
      if (model.room?.conversationId !== action.data.conversationId)
        return model;
      const message = action.data;
      const previous = model.messages.find(
        (entry) =>
          entry.id === message.id ||
          (message.side === 'self' &&
            entry.clientMessageId === message.clientMessageId),
      );
      const next: UiMessage = {
        ...message,
        delivery:
          message.side === 'self'
            ? previous?.delivery === 'delivered'
              ? 'delivered'
              : 'sent'
            : undefined,
      };
      return {
        ...model,
        messages: previous
          ? model.messages.map((entry) => (entry === previous ? next : entry))
          : [...model.messages.slice(-199), next],
        unread:
          model.unread +
          (!previous && message.side === 'stranger' && action.unread ? 1 : 0),
        typing: false,
      };
    }
    case 'ack':
      return model.room?.conversationId !== action.data.conversationId
        ? model
        : {
            ...model,
            messages: model.messages.map((entry) =>
              entry.side === 'self' &&
              entry.clientMessageId === action.data.clientMessageId
                ? {
                    ...entry,
                    id: action.data.id,
                    sentAt: action.data.sentAt,
                    delivery:
                      entry.delivery === 'delivered'
                        ? 'delivered'
                        : action.data.delivery,
                    error: undefined,
                  }
                : entry,
            ),
          };
    case 'receipt':
      return model.room?.conversationId !== action.data.conversationId
        ? model
        : {
            ...model,
            messages: model.messages.map((entry) =>
              entry.side === 'self' && entry.id === action.data.id
                ? { ...entry, delivery: 'delivered', error: undefined }
                : entry,
            ),
          };
    case 'failed':
      return {
        ...model,
        messages: model.messages.map((entry) =>
          entry.clientMessageId === action.clientMessageId &&
          entry.delivery !== 'delivered'
            ? { ...entry, delivery: action.delivery, error: action.error }
            : entry,
        ),
      };
  }
}
