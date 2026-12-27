import type {
  Server as HttpServer,
  IncomingMessage,
  ServerResponse,
} from 'node:http';
import { Server } from 'socket.io';
import helmet from 'helmet';
import { z } from 'zod';
import {
  blockRequestSchema,
  emptyEventSchema,
  matchRequestSchema,
  conversationGuardSchema,
  leaveRequestSchema,
  messageRequestSchema,
  receivedRequestSchema,
  typingRequestSchema,
  reportRequestSchema,
  type Ack,
} from '@nazrul-stranger/shared';
import type { Environment } from './config/env.js';
import { Runtime, type AppIO } from './core/runtime.js';
import { AppError } from './core/errors.js';
import {
  allowedSocketOrigin,
  allowedOrigin,
  remoteAddress,
  secureTransport,
} from './core/origin.js';
export function createSocketServer(
  server: HttpServer,
  env: Environment,
  runtime: Runtime,
): AppIO {
  const transports = new Map<string, { id: string; tokenHash: string }>();
  const io: AppIO = new Server(server, {
    serveClient: false,
    maxHttpBufferSize: 16 * 1024,
    connectTimeout: 10000,
    pingInterval: 25000,
    pingTimeout: 20000,
    perMessageDeflate: false,
    cors: {
      origin: (origin, callback) => callback(null, allowedOrigin(origin, env)),
      methods: ['GET', 'POST'],
      credentials: true,
    },
    // No connection-state recovery buffer: private messages are never replayed or retained.
    allowRequest: (req, callback) => {
      const allowed =
        !runtime.closing &&
        allowedSocketOrigin(req, env) &&
        secureTransport(req, env);
      callback(null, allowed);
    },
  });
  // Administration uses authenticated REST only; no private socket namespace is exposed.
  io.of('/admin').use((_socket, next) => next(new Error('UNAUTHORIZED')));
  io.engine.use(helmet());
  io.engine.use(
    (
      req: IncomingMessage,
      res: ServerResponse,
      next: (error?: Error) => void,
    ) => {
      res.setHeader('Cache-Control', 'no-store');
      try {
        const key = runtime.limiter.addressKey(remoteAddress(req, env));
        const transportId = new URL(
          req.url ?? '/',
          'http://internal',
        ).searchParams.get('sid');
        const handshake = !transportId;
        if (handshake && io.engine.clientsCount >= env.MAX_CONNECTIONS)
          throw new AppError(503, 'CAPACITY');
        if (
          !runtime.limiter.allow('transport-global', 12000) ||
          (handshake &&
            !runtime.limiter.allow(
              `handshake:${key}`,
              env.HANDSHAKE_PER_MINUTE,
            ))
        )
          throw new AppError(429, 'RATE_LIMITED');
        if (
          runtime.closing ||
          !allowedSocketOrigin(req, env) ||
          !secureTransport(req, env)
        )
          throw new AppError(403, 'FORBIDDEN');
        const session = runtime.sessions.fromCookie(req.headers.cookie);
        if (transportId) {
          const connection = transports.get(transportId);
          if (
            !connection ||
            connection.id !== session.id ||
            connection.tokenHash !== session.tokenHash
          )
            throw new AppError(401, 'UNAUTHORIZED');
        }
        if (handshake && !runtime.limiter.allow(`connect:${session.id}`, 10)) {
          runtime.moderation.violation(session.id, 'connection-rate');
          throw new AppError(429, 'RATE_LIMITED');
        }
        if (!runtime.limiter.allow(`transport:${session.id}`, 900))
          throw new AppError(429, 'RATE_LIMITED');
        next();
      } catch {
        res.writeHead(401, {
          'Content-Type': 'application/json',
          'Cache-Control': 'no-store',
        });
        res.end(JSON.stringify({ error: 'UNAUTHORIZED' }));
      }
    },
  );
  io.engine.on('connection', (connection) => {
    try {
      const session = runtime.sessions.fromCookie(
        connection.request.headers.cookie,
      );
      transports.set(connection.id, {
        id: session.id,
        tokenHash: session.tokenHash,
      });
      connection.once('close', () => transports.delete(connection.id));
    } catch {
      connection.close(true);
    }
  });
  io.use((socket, next) => {
    try {
      const session = runtime.sessions.fromCookie(
        socket.request.headers.cookie,
      );
      socket.data = { guestId: session.id, tokenHash: session.tokenHash };
      runtime.reserve(socket);
      next();
    } catch (error) {
      next(new Error(error instanceof AppError ? error.code : 'UNAUTHORIZED'));
    }
  });
  runtime.attach(io);
  io.on('connection', (socket) => {
    try {
      runtime.observeGuestGeo(
        socket.data.guestId,
        remoteAddress(socket.request, env),
      );
      runtime.connected(socket);
    } catch {
      socket.disconnect(true);
      return;
    }
    const known = new Set([
      'matchmaking:join',
      'matchmaking:cancel',
      'matchmaking:skip',
      'chat:message',
      'chat:received',
      'chat:typing',
      'chat:leave',
      'moderation:report',
      'moderation:block',
    ]);
    // Count every incoming packet, including unknown and invalid event names.
    socket.use((packet, next) => {
      try {
        runtime.authorize(socket);
        const id = socket.data.guestId;
        const emergency = ['chat:leave', 'moderation:block'].includes(
          packet[0],
        );
        if (
          !runtime.limiter.allow(
            emergency ? `safety-events:${id}` : `events:${id}`,
            emergency ? 60 : env.SOCKET_EVENTS_PER_MINUTE,
          ) ||
          !runtime.limiter.allow(
            emergency ? `safety-burst:${id}` : `burst:${id}`,
            20,
            1000,
          )
        )
          throw new AppError(429, 'RATE_LIMITED');
        if (
          !known.has(packet[0]) ||
          packet.length > 3 ||
          (packet.length === 3 && typeof packet[2] !== 'function')
        )
          throw new AppError(400, 'INVALID_INPUT');
        next();
      } catch (error) {
        const code = error instanceof AppError ? error.code : 'INTERNAL_ERROR';
        if (code === 'RATE_LIMITED') {
          runtime.analytics.increment('rateLimited');
          runtime.moderation.violation(socket.data.guestId, 'event-rate');
        }
        const ack = packet.at(-1);
        if (typeof ack === 'function') ack({ ok: false, code });
        runtime.socketError(socket, code);
        // Disconnect abusive senders so they cannot keep consuming packet middleware time.
        socket.disconnect(true);
      }
    });
    async function handle<T>(
      schema: z.ZodType<T>,
      payload: unknown,
      ack: Ack | undefined,
      action: (data: T) => void | Promise<unknown>,
      event: string,
      limit: number,
    ) {
      const reply = typeof ack === 'function' ? ack : undefined;
      try {
        runtime.authorize(socket);
        if (!runtime.limiter.allow(`${event}:${socket.data.guestId}`, limit)) {
          if (event === 'join' || event === 'skip')
            runtime.moderation.violation(
              socket.data.guestId,
              'matchmaking-rate',
            );
          throw new AppError(429, 'RATE_LIMITED');
        }
        const result = schema.safeParse(payload);
        if (!result.success) throw new AppError(400, 'INVALID_INPUT');
        await action(result.data);
        reply?.({ ok: true });
      } catch (error) {
        const code = error instanceof AppError ? error.code : 'INTERNAL_ERROR';
        if (code === 'INTERNAL_ERROR')
          runtime.log('error', 'socket_handler_failed');
        if (code === 'RATE_LIMITED') runtime.analytics.increment('rateLimited');
        reply?.({ ok: false, code });
        runtime.socketError(socket, code);
      }
    }
    socket.on('matchmaking:join', (payload, ack) =>
      handle(
        matchRequestSchema,
        payload,
        ack,
        (data) => runtime.join(socket, data.interests),
        'join',
        10,
      ),
    );
    socket.on('matchmaking:cancel', (payload, ack) =>
      handle(
        emptyEventSchema,
        payload,
        ack,
        () => runtime.cancel(socket),
        'leave',
        20,
      ),
    );
    socket.on('matchmaking:skip', (payload, ack) =>
      handle(
        conversationGuardSchema,
        payload,
        ack,
        (data) => runtime.skip(socket, data.conversationId),
        'skip',
        10,
      ),
    );
    socket.on('chat:message', async (payload, ack) => {
      try {
        runtime.authorize(socket);
        if (
          !runtime.limiter.allow(
            `message:${socket.data.guestId}`,
            env.CHAT_MESSAGES_PER_MINUTE,
          )
        ) {
          runtime.moderation.violation(socket.data.guestId, 'message-rate');
          throw new AppError(429, 'RATE_LIMITED');
        }
        const result = messageRequestSchema.safeParse(payload);
        if (!result.success) throw new AppError(400, 'INVALID_INPUT');
        const message = await runtime.send(socket, result.data);
        if (typeof ack === 'function') ack({ ok: true, message });
      } catch (error) {
        const code = error instanceof AppError ? error.code : 'INTERNAL_ERROR';
        if (code === 'INTERNAL_ERROR')
          runtime.log('error', 'socket_handler_failed');
        if (code === 'RATE_LIMITED') runtime.analytics.increment('rateLimited');
        if (typeof ack === 'function') ack({ ok: false, code });
        runtime.socketError(socket, code);
      }
    });
    socket.on('chat:received', (payload, ack) =>
      handle(
        receivedRequestSchema,
        payload,
        ack,
        (data) => runtime.received(socket, data.conversationId, data.id),
        'receipt',
        180,
      ),
    );
    socket.on('chat:typing', (payload, ack) =>
      handle(
        typingRequestSchema,
        payload,
        ack,
        (data) => runtime.typing(socket, data.typing, data.conversationId),
        'typing',
        120,
      ),
    );
    socket.on('chat:leave', (payload, ack) =>
      handle(
        leaveRequestSchema,
        payload,
        ack,
        (data) => runtime.leave(socket, data.conversationId),
        'end',
        20,
      ),
    );
    socket.on('moderation:report', (payload, ack) =>
      handle(
        reportRequestSchema,
        payload,
        ack,
        (data) => runtime.report(socket, data),
        'report',
        3,
      ),
    );
    socket.on('moderation:block', (payload, ack) =>
      handle(
        blockRequestSchema,
        payload,
        ack,
        (data) => runtime.block(socket, data.conversationId),
        'block',
        10,
      ),
    );
  });
  return io;
}
