import type { MessageReceipt } from '@nazrul-stranger/shared';
import { createServer } from 'node:http';
import { once } from 'node:events';
import assert from 'node:assert/strict';
import { io, type Socket } from 'socket.io-client';
import { parseEnv } from '../server/src/config/env.js';
import { Runtime } from '../server/src/core/runtime.js';
import { createApp } from '../server/src/app.js';
import { createSocketServer } from '../server/src/socket.js';
import type { Logger } from '../server/src/core/logger.js';
export async function fixture(
  overrides: NodeJS.ProcessEnv = {},
  log: Logger = () => {},
) {
  let now = 1800000000000;
  const env = parseEnv({
    NODE_ENV: 'test',
    SESSION_IDLE_SECONDS: '60',
    SESSION_ABSOLUTE_SECONDS: '300',
    ...overrides,
  });
  const runtime = new Runtime(env, log, () => now);
  const server = createServer(createApp(env, runtime));
  const sockets = createSocketServer(server, env, runtime);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const base = `http://127.0.0.1:${address.port}`;
  const clients = new Set<Socket>();
  const secureHeaders: Record<string, string> =
    env.NODE_ENV === 'production' ? { 'x-forwarded-proto': 'https' } : {};
  async function request(
    path: string,
    options: RequestInit = {},
    cookie?: string,
  ) {
    const headers = new Headers({ Origin: env.APP_ORIGIN, ...secureHeaders });
    if (options.body) headers.set('Content-Type', 'application/json');
    if (cookie) headers.set('Cookie', cookie);
    new Headers(options.headers).forEach((value, key) =>
      headers.set(key, value),
    );
    return fetch(base + path, { ...options, headers });
  }
  async function guest() {
    const response = await request('/api/guest/session', {
      method: 'POST',
      body: JSON.stringify({ rulesAccepted: true, adult: true }),
    });
    assert.equal(response.status, 201);
    const cookie = response.headers.get('set-cookie')?.split(';')[0];
    assert.ok(cookie);
    return cookie;
  }
  function client(
    cookie?: string,
    origin = env.APP_ORIGIN,
    transports = ['websocket'],
  ) {
    const socket = io(base, {
      transports,
      reconnection: false,
      autoConnect: false,
      timeout: 1500,
      extraHeaders: {
        ...secureHeaders,
        Origin: origin,
        ...(cookie ? { Cookie: cookie } : {}),
      },
    });
    clients.add(socket);
    return socket;
  }
  async function connect(cookie: string, transports?: string[]) {
    const socket = client(cookie, env.APP_ORIGIN, transports);
    const ready = event(socket, 'connect');
    socket.connect();
    await ready;
    return socket;
  }
  async function close() {
    for (const socket of clients) socket.disconnect();
    runtime.shutdown();
    await new Promise<void>((resolve) => sockets.close(() => resolve()));
  }
  return {
    env,
    runtime,
    server,
    sockets,
    base,
    request,
    guest,
    client,
    connect,
    close,
    advance: (ms: number) => {
      now += ms;
    },
  };
}
export function event<T = unknown>(
  socket: Socket,
  eventName: string,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      socket.off(eventName, listener);
      reject(new Error(`Timed out waiting for ${eventName}`));
    }, 2500);
    function listener(payload: T) {
      clearTimeout(timeout);
      resolve(payload);
    }
    socket.once(eventName, listener);
  });
}
export function ack(
  socket: Socket,
  name: string,
  data: unknown,
): Promise<{ ok: boolean; code?: string; message?: MessageReceipt }> {
  return new Promise((resolve, reject) =>
    socket
      .timeout(2000)
      .emit(
        name,
        data,
        (
          error: Error | null,
          result: { ok: boolean; code?: string; message?: MessageReceipt },
        ) => (error ? reject(error) : resolve(result)),
      ),
  );
}
