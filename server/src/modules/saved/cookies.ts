import { timingSafeEqual } from 'node:crypto';
import type { Environment } from '../../config/env.js';
import { AppError } from '../../core/errors.js';
import { tokenHash } from '../../db/crypto.js';
export const savedCookieName = (env: Environment) =>
  env.NODE_ENV === 'production' ? '__Host-netrokona_saved' : 'netrokona_saved';
export const savedCookieOptions = (env: Environment) => ({
  httpOnly: true,
  secure: env.NODE_ENV === 'production',
  sameSite: 'strict' as const,
  path: '/',
});
export function readSavedCookie(header: string | undefined, env: Environment) {
  if (!header) return null;
  if (header.length > 8192) throw new AppError(401, 'UNAUTHORIZED');
  const name = savedCookieName(env);
  const values = header
    .split(';')
    .map((x) => x.trim())
    .filter((x) => x.split('=')[0] === name);
  if (!values.length) return null;
  const value = values[0]!.slice(name.length + 1);
  if (values.length !== 1 || !/^[A-Za-z0-9_-]{43}$/.test(value))
    throw new AppError(401, 'UNAUTHORIZED');
  return value;
}
export const savedCsrf = (token: string) => tokenHash(`saved-csrf:${token}`);
export function validSavedCsrf(token: string, value: unknown) {
  return (
    typeof value === 'string' &&
    /^[a-f0-9]{64}$/.test(value) &&
    timingSafeEqual(Buffer.from(savedCsrf(token)), Buffer.from(value))
  );
}
