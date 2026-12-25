import type { IncomingMessage } from 'node:http';
import { isIP } from 'node:net';
import type { Environment } from '../config/env.js';
// Only explicit loopback aliases are interchangeable, and only during local development.
// Never accept arbitrary origins based on the request Host or forwarded headers.
export function allowedOrigin(origin: string | undefined, env: Environment) {
  if (origin === env.APP_ORIGIN) return true;
  if (!origin || env.NODE_ENV !== 'development') return false;
  try {
    const configured = new URL(env.APP_ORIGIN);
    const candidate = new URL(origin);
    const loopback = new Set(['localhost', '127.0.0.1']);
    return (
      origin === candidate.origin &&
      loopback.has(configured.hostname) &&
      loopback.has(candidate.hostname) &&
      candidate.protocol === configured.protocol &&
      candidate.port === configured.port
    );
  } catch {
    return false;
  }
}
export function allowedSocketOrigin(req: IncomingMessage, env: Environment) {
  if (req.headers.origin !== undefined)
    return allowedOrigin(req.headers.origin, env);
  // Same-origin browser polling GETs do not always carry an Origin header.
  return (
    req.method === 'GET' &&
    req.headers['sec-fetch-site'] === 'same-origin' &&
    Boolean(req.headers.host) &&
    allowedOrigin(
      `${new URL(env.APP_ORIGIN).protocol}//${req.headers.host}`,
      env,
    )
  );
}
export function remoteAddress(req: IncomingMessage, env: Environment) {
  if (env.TRUST_PROXY_HOPS === 1) {
    const forwarded = req.headers['x-forwarded-for'];
    const candidate =
      typeof forwarded === 'string'
        ? forwarded.split(',').at(-1)?.trim()
        : undefined;
    if (candidate && isIP(candidate)) return candidate;
  }
  return req.socket.remoteAddress ?? 'unknown';
}
export function secureTransport(req: IncomingMessage, env: Environment) {
  if (env.NODE_ENV !== 'production') return true;
  if ('encrypted' in req.socket && req.socket.encrypted === true) return true;
  return (
    env.TRUST_PROXY_HOPS === 1 && req.headers['x-forwarded-proto'] === 'https'
  );
}
