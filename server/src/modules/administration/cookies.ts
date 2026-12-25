import { timingSafeEqual } from 'node:crypto';
import { tokenHash } from '../../db/crypto.js';
import type { Environment } from '../../config/env.js';
import { AppError } from '../../core/errors.js';
export const adminCookieName = (env: Environment) =>
  env.NODE_ENV === 'production' ? '__Host-nazrul_admin' : 'nazrul_admin';
export const adminCookieOptions = (env: Environment) => ({
  httpOnly: true,
  secure: env.NODE_ENV === 'production',
  sameSite: 'strict' as const,
  path: '/',
});
export function readAdminCookie(header: string | undefined, env: Environment) {
  if (!header || header.length > 8192) throw new AppError(401, 'UNAUTHORIZED');
  const name = adminCookieName(env);
  const matches = header
    .split(';')
    .map((p) => p.trim())
    .filter((p) => p.split('=')[0] === name);
  const token = matches[0]?.slice(name.length + 1);
  if (matches.length !== 1 || !token || !/^[A-Za-z0-9_-]{43}$/.test(token))
    throw new AppError(401, 'UNAUTHORIZED');
  return token;
}
export const csrfToken = (token: string) => tokenHash(`admin-csrf:${token}`);
export function validCsrf(token: string, value: unknown) {
  return (
    typeof value === 'string' &&
    /^[a-f0-9]{64}$/.test(value) &&
    timingSafeEqual(Buffer.from(csrfToken(token)), Buffer.from(value))
  );
}
