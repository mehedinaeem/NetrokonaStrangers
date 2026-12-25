import { useCallback, useEffect, useReducer, useRef } from 'react';
import { chatReducer, initialModel } from './chat-model';
import { io, type Socket } from 'socket.io-client';
import {
  sessionResponseSchema,
  platformResponseSchema,
  type ClientEvents,
  type ServerEvents,
  type Interest,
  type ErrorCode,
  type MessageRequest,
  type MessageAck,
} from '@nazrul-stranger/shared';
type ChatSocket = Socket<ServerEvents, ClientEvents>;
export function useChat(notify?: (kind: 'message' | 'match') => void) {
  const notifyRef = useRef(notify);
  useEffect(() => {
    notifyRef.current = notify;
  }, [notify]);
  const [model, dispatch] = useReducer(chatReducer, initialModel);
  const socketRef = useRef<ChatSocket | null>(null);
  const roomRef = useRef<string | null>(null);
  const intent = useRef(false);
  const interests = useRef<Interest[]>([]);
  const pending = useRef(false);
  const alive = useRef(true);
  const abortRef = useRef<AbortController | null>(null);
  const expiryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const handleError = useCallback(
    (code: string) =>
      dispatch({ type: 'patch', data: { error: code, busy: false } }),
    [],
  );
  type Outgoing = {
    payload: MessageRequest;
    attempts: number;
    delivered: boolean;
    timer?: ReturnType<typeof setTimeout>;
    inFlight: boolean;
  };
  const outgoing = useRef(new Map<string, Outgoing>());
  const serverIds = useRef(new Map<string, string>());
  const seen = useRef(new Set<string>());
  const reading = useRef(false);
  const typingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const typingTtl = useRef(3500);
  const sendAttempt = useRef<(entry: Outgoing) => void>(() => {});
  const clearMessages = useCallback(() => {
    for (const entry of outgoing.current.values()) {
      if (entry.timer) clearTimeout(entry.timer);
      entry.payload.text = '';
      entry.delivered = true;
    }
    outgoing.current.clear();
    seen.current.clear();
    serverIds.current.clear();
    if (typingTimer.current) clearTimeout(typingTimer.current);
  }, []);
  const attempt = useCallback((entry: Outgoing) => {
    const socket = socketRef.current;
    const { clientMessageId, conversationId } = entry.payload;
    if (
      entry.inFlight ||
      entry.delivered ||
      roomRef.current !== conversationId ||
      outgoing.current.get(clientMessageId) !== entry
    )
      return;
    if (!socket?.connected) {
      dispatch({
        type: 'failed',
        clientMessageId,
        delivery: 'uncertain',
        error: 'CONNECTION_LOST',
      });
      return;
    }
    if (entry.timer) clearTimeout(entry.timer);
    entry.inFlight = true;
    entry.attempts++;
    dispatch({ type: 'failed', clientMessageId, delivery: 'sending' });
    const complete = (
      error: Error | null,
      result?: Parameters<MessageAck>[0],
    ) => {
      entry.inFlight = false;
      if (
        !alive.current ||
        roomRef.current !== conversationId ||
        outgoing.current.get(clientMessageId) !== entry ||
        entry.delivered
      )
        return;
      if (error || !result) {
        dispatch({
          type: 'failed',
          clientMessageId,
          delivery: 'uncertain',
          error: 'REQUEST_TIMEOUT',
        });
        if (entry.attempts < 3)
          entry.timer = setTimeout(() => sendAttempt.current(entry), 1500);
        return;
      }
      if (!result.ok) {
        dispatch({
          type: 'failed',
          clientMessageId,
          delivery: 'failed',
          error: result.code,
        });
        return;
      }
      serverIds.current.set(result.message.id, clientMessageId);
      dispatch({ type: 'ack', data: result.message });
      if (result.message.delivery === 'delivered') {
        entry.delivered = true;
        outgoing.current.delete(clientMessageId);
      } else if (entry.attempts < 3)
        entry.timer = setTimeout(() => sendAttempt.current(entry), 4500);
    };
    void socket
      .timeout(4000)
      .emitWithAck('chat:message', entry.payload)
      .then(
        (result) => complete(null, result),
        () => complete(new Error('REQUEST_TIMEOUT')),
      );
  }, []);
  useEffect(() => {
    sendAttempt.current = attempt;
  }, [attempt]);
  const markRead = useCallback(() => {
    if (document.visibilityState === 'visible' && document.hasFocus())
      dispatch({ type: 'patch', data: { unread: 0 } });
  }, []);
  const setReading = useCallback((value: boolean) => {
    reading.current = value;
    if (value && document.visibilityState === 'visible' && document.hasFocus())
      dispatch({ type: 'patch', data: { unread: 0 } });
  }, []);
  useEffect(() => {
    document.title = model.unread
      ? `(${model.unread}) Netrokona Strangers`
      : 'Netrokona Strangers';
  }, [model.unread]);
  const openSocket = useCallback(() => {
    if (socketRef.current) {
      if (!socketRef.current.connected) socketRef.current.connect();
      return socketRef.current;
    }
    const socket: ChatSocket = io({
      autoConnect: false,
      withCredentials: true,
      reconnectionAttempts: 5,
      reconnectionDelay: 2000,
      reconnectionDelayMax: 10000,
      timeout: 8000,
    });
    socketRef.current = socket;
    socket.on('connect', () => {
      dispatch({
        type: 'patch',
        data: { connected: true, busy: false, error: null },
      });
      if (intent.current)
        socket.emit('matchmaking:join', { interests: interests.current });
    });
    socket.on('matchmaking:state', (status) => {
      if (['IDLE', 'WAITING', 'DISCONNECTED'].includes(status.state)) {
        if (roomRef.current)
          dispatch({
            type: 'patch',
            data: {
              lastConversationId: roomRef.current,
              lastConversationExpiresAt: Date.now() + 300000,
            },
          });
        roomRef.current = null;
        clearMessages();
      }
      if (status.reason === 'timeout') intent.current = false;
      dispatch({ type: 'status', data: status });
    });
    socket.on('platform:update', (data) => {
      const value = platformResponseSchema.safeParse(data);
      if (value.success) {
        if (value.data.maintenance) intent.current = false;
        window.dispatchEvent(
          new CustomEvent('nazrul:platform', { detail: value.data }),
        );
      }
    });
    socket.on('matchmaking:matched', (room) => {
      if (!room.resumed && roomRef.current !== room.conversationId)
        notifyRef.current?.('match');
      if (roomRef.current !== room.conversationId) clearMessages();
      roomRef.current = room.conversationId;
      intent.current = false;
      dispatch({ type: 'matched', data: room });
      for (const entry of outgoing.current.values())
        if (entry.attempts < 3 && !entry.delivered) sendAttempt.current(entry);
    });
    socket.on('matchmaking:waiting', () => {
      intent.current = true;
      dispatch({ type: 'status', data: { state: 'WAITING' } });
    });
    socket.on('moderation:restriction', ({ until }) => {
      intent.current = false;
      dispatch({
        type: 'patch',
        data: { restrictionUntil: until, error: 'TEMPORARILY_RESTRICTED' },
      });
    });
    socket.on('presence:update', ({ online }) =>
      dispatch({ type: 'patch', data: { online } }),
    );
    socket.on('chat:config', (config) => {
      typingTtl.current = config.typingTimeoutMs;
      dispatch({
        type: 'patch',
        data: {
          maxMessageLength: config.maxMessageLength,
          typingTimeoutMs: config.typingTimeoutMs,
          serverOffset: config.serverTime - Date.now(),
        },
      });
    });
    socket.on('chat:message', (message) => {
      if (message.conversationId !== roomRef.current) return;
      if (message.side === 'self')
        serverIds.current.set(message.id, message.clientMessageId);
      if (message.side === 'stranger') {
        // Acknowledge receipt even on redelivery; suppress duplicate rendering for the entire current room.
        if (socket.connected)
          socket.emit('chat:received', {
            conversationId: message.conversationId,
            id: message.id,
          });
        if (seen.current.has(message.id)) return;
        seen.current.add(message.id);
        notifyRef.current?.('message');
      }
      dispatch({
        type: 'message',
        data: message,
        unread:
          !reading.current ||
          document.visibilityState !== 'visible' ||
          !document.hasFocus(),
      });
      if (typingTimer.current) clearTimeout(typingTimer.current);
    });
    socket.on('chat:receipt', (receipt) => {
      if (receipt.conversationId !== roomRef.current) return;
      dispatch({ type: 'receipt', data: receipt });
      for (const [key, entry] of outgoing.current) {
        // Self echoes and acknowledgments map the public server ID to the sender's retry key.
        if (serverIds.current.get(receipt.id) === key) {
          entry.delivered = true;
          if (entry.timer) clearTimeout(entry.timer);
          outgoing.current.delete(key);
        }
      }
    });
    socket.on('chat:typing', (data) => {
      if (data.conversationId !== roomRef.current) return;
      if (typingTimer.current) clearTimeout(typingTimer.current);
      dispatch({ type: 'patch', data: { typing: data.typing } });
      if (data.typing)
        typingTimer.current = setTimeout(
          () => dispatch({ type: 'patch', data: { typing: false } }),
          typingTtl.current,
        );
    });
    socket.on('app:error', ({ code }) => handleError(code));
    socket.on('session:ended', ({ reason }) => {
      intent.current = false;
      roomRef.current = null;
      clearMessages();
      dispatch({ type: 'status', data: { state: 'DISCONNECTED' } });
      dispatch({
        type: 'patch',
        data: {
          accepted: false,
          error:
            reason === 'shutdown' ? 'SERVICE_RESTARTED' : 'SESSION_EXPIRED',
          connected: false,
        },
      });
      socket.disconnect();
    });
    socket.on('disconnect', () =>
      dispatch({
        type: 'patch',
        data: { connected: false, online: null, typing: false },
      }),
    );
    socket.on('connect_error', (error) => {
      handleError(
        error.message === 'ALREADY_CONNECTED'
          ? 'ALREADY_CONNECTED'
          : 'CONNECTION_LOST',
      );
      dispatch({ type: 'patch', data: { connected: false, online: null } });
      void fetch('/api/guest/session', {
        credentials: 'same-origin',
        signal: abortRef.current?.signal,
      })
        .then((response) => {
          if (response.status === 401 && alive.current) {
            intent.current = false;
            socket.disconnect();
            clearMessages();
            dispatch({ type: 'status', data: { state: 'DISCONNECTED' } });
            dispatch({
              type: 'patch',
              data: { accepted: false, error: 'SESSION_EXPIRED' },
            });
          }
        })
        .catch(() => {});
    });
    socket.connect();
    return socket;
  }, [handleError, clearMessages]);
  const scheduleExpiry = useCallback(
    (expiresAt: number) => {
      if (expiryTimer.current) clearTimeout(expiryTimer.current);
      expiryTimer.current = setTimeout(
        () => {
          intent.current = false;
          socketRef.current?.disconnect();
          roomRef.current = null;
          clearMessages();
          dispatch({ type: 'status', data: { state: 'DISCONNECTED' } });
          dispatch({
            type: 'patch',
            data: {
              accepted: false,
              error: 'SESSION_EXPIRED',
              connected: false,
            },
          });
        },
        Math.max(0, expiresAt - Date.now()),
      );
    },
    [clearMessages],
  );
  useEffect(() => {
    alive.current = true;
    const abort = new AbortController();
    abortRef.current = abort;
    void fetch('/api/guest/session', {
      credentials: 'same-origin',
      signal: abort.signal,
    })
      .then(async (response) => {
        if (!response.ok) return;
        const session = sessionResponseSchema.parse(await response.json());
        if (abort.signal.aborted) return;
        scheduleExpiry(session.expiresAt);
        dispatch({ type: 'patch', data: { accepted: true } });
        openSocket();
      })
      .catch(() => {})
      .finally(() => {
        if (!abort.signal.aborted)
          dispatch({ type: 'patch', data: { ready: true } });
      });
    return () => {
      alive.current = false;
      abort.abort();
      socketRef.current?.disconnect();
      socketRef.current = null;
      clearMessages();
      if (expiryTimer.current) clearTimeout(expiryTimer.current);
    };
  }, [openSocket, scheduleExpiry, clearMessages]);
  const start = useCallback(
    async (
      selected: Interest[],
      policyVersion?: string,
      randomMatch = true,
    ) => {
      if (pending.current) return;
      pending.current = true;
      interests.current = selected;
      intent.current = randomMatch;
      dispatch({ type: 'patch', data: { busy: true, error: null } });
      try {
        const create = () =>
          fetch('/api/guest/session', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              rulesAccepted: true,
              adult: true,
              policyVersion,
            }),
            signal: abortRef.current?.signal,
          });
        let response = await create();
        // The first 401 clears a stale cookie; this click already carries fresh consent.
        if (response.status === 401) response = await create();
        if (!response.ok)
          throw new Error(
            response.status === 429
              ? 'RATE_LIMITED'
              : response.status === 403
                ? 'ORIGIN_NOT_ALLOWED'
                : 'SERVICE_UNAVAILABLE',
          );
        const session = sessionResponseSchema.parse(await response.json());
        if (!alive.current) return;
        scheduleExpiry(session.expiresAt);
        dispatch({ type: 'patch', data: { accepted: true } });
        const socket = openSocket();
        if (socket.connected && randomMatch)
          socket.emit('matchmaking:join', { interests: selected });
      } catch (error) {
        intent.current = false;
        if (alive.current)
          handleError(
            error instanceof Error ? error.message : 'SERVICE_UNAVAILABLE',
          );
      } finally {
        pending.current = false;
        if (alive.current) dispatch({ type: 'patch', data: { busy: false } });
      }
    },
    [handleError, openSocket, scheduleExpiry],
  );
  const request = useCallback(
    <K extends Exclude<keyof ClientEvents, 'chat:message'>>(
      name: K,
      data: Parameters<ClientEvents[K]>[0],
    ) => {
      const socket = socketRef.current;
      if (!socket?.connected) {
        handleError('CONNECTION_LOST');
        return Promise.resolve(false);
      }
      return new Promise<boolean>((resolve) => {
        // Typed event wrappers keep callback signatures aligned without storing outgoing packets offline.
        const emit = socket.timeout(5000).emit as (
          event: K,
          payload: Parameters<ClientEvents[K]>[0],
          callback: (
            error: Error | null,
            result?: { ok: boolean; code?: ErrorCode },
          ) => void,
        ) => void;
        emit.call(socket.timeout(5000), name, data, (error, result) => {
          if (error || !result?.ok) {
            handleError(result?.code ?? 'REQUEST_TIMEOUT');
            resolve(false);
          } else {
            dispatch({ type: 'patch', data: { error: null } });
            resolve(true);
          }
        });
      });
    },
    [handleError],
  );
  const cancel = useCallback(() => {
    intent.current = false;
    return request('matchmaking:cancel', {});
  }, [request]);
  const leave = useCallback(() => {
    intent.current = false;
    const id = roomRef.current;
    clearMessages();
    roomRef.current = null;
    dispatch({ type: 'clear' });
    if (id)
      dispatch({
        type: 'patch',
        data: {
          lastConversationId: id,
          lastConversationExpiresAt: Date.now() + 300000,
        },
      });
    return fetch('/api/guest/end', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(id ? { conversationId: id } : {}),
    })
      .then((r) => {
        if (!r.ok) {
          return request('chat:leave', id ? { conversationId: id } : {});
        }
        return true;
      })
      .catch(() => {
        return request('chat:leave', id ? { conversationId: id } : {});
      });
  }, [request, clearMessages]);
  const skip = useCallback(() => {
    const id = roomRef.current;
    if (!id) return Promise.resolve(false);
    return request('matchmaking:skip', { conversationId: id });
  }, [request]);
  const find = useCallback(() => {
    intent.current = true;
    return request('matchmaking:join', { interests: interests.current });
  }, [request]);
  const send = useCallback(
    (text: string) => {
      const conversationId = roomRef.current;
      if (!conversationId || !socketRef.current?.connected)
        return Promise.resolve(false);
      if (outgoing.current.size >= 200) {
        handleError('CAPACITY');
        return Promise.resolve(false);
      }
      const clientMessageId = crypto.randomUUID();
      const entry: Outgoing = {
        payload: { conversationId, clientMessageId, text },
        attempts: 0,
        delivered: false,
        inFlight: false,
      };
      outgoing.current.set(clientMessageId, entry);
      dispatch({
        type: 'enqueue',
        data: {
          id: `pending:${clientMessageId}`,
          conversationId,
          clientMessageId,
          text,
          side: 'self',
          delivery: 'sending',
        },
      });
      sendAttempt.current(entry);
      return Promise.resolve(true);
    },
    [handleError],
  );
  const retry = useCallback((clientMessageId: string) => {
    const entry = outgoing.current.get(clientMessageId);
    if (!entry || entry.payload.conversationId !== roomRef.current) return;
    entry.attempts = 0;
    sendAttempt.current(entry);
  }, []);
  const lastTyping = useRef(0);
  const typingSent = useRef(false);
  const typing = useCallback((value: boolean) => {
    const socket = socketRef.current;
    const conversationId = roomRef.current;
    if (!socket?.connected || !conversationId) return;
    if (
      value
        ? !typingSent.current || Date.now() - lastTyping.current > 1500
        : typingSent.current
    ) {
      typingSent.current = value;
      lastTyping.current = Date.now();
      socket.volatile.emit('chat:typing', { typing: value, conversationId });
    }
  }, []);

  const reconnect = useCallback(() => {
    if (!model.accepted) return;
    dispatch({ type: 'patch', data: { busy: true, error: null } });
    openSocket().connect();
  }, [model.accepted, openSocket]);
  return {
    ...model,
    reconnect,
    start,
    cancel,
    leave,
    skip,
    find,
    send,
    typingEvent: typing,
    request,
    retry,
    markRead,
    setReading,
  };
}
export type ChatController = ReturnType<typeof useChat>;
