import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  totp,
  verifyTotp,
  createTotpSecret,
} from '../server/src/modules/administration/totp.js';
import {
  readAdminCookie,
  csrfToken,
  validCsrf,
  adminCookieName,
  adminCookieOptions,
} from '../server/src/modules/administration/cookies.js';
import { parseEnv } from '../server/src/config/env.js';
import { reportRequestSchema } from '../shared/src/index.js';
test('RFC 6238 SHA-1 vector, window, replay and malformed-code defenses', () => {
  const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
  assert.equal(totp(secret, 1), '287082');
  assert.equal(verifyTotp(secret, '287082', 0, 59000), 1);
  assert.equal(verifyTotp(secret, '287082', 1, 59000), null);
  assert.equal(verifyTotp(secret, '287082', 0, 150000), null);
  assert.equal(verifyTotp(secret, '12345x', 0, 59000), null);
  assert.match(createTotpSecret(), /^[A-Z2-7]{32}$/);
  assert.notEqual(createTotpSecret(), createTotpSecret());
});
test('staff cookies are separate, strict, duplicate-resistant and CSRF is cookie-bound', () => {
  const env = parseEnv({});
  const token = 'a'.repeat(43);
  assert.equal(readAdminCookie(`nazrul_admin=${token}`, env), token);
  for (const cookie of [
    undefined,
    'nazrul_guest=' + token,
    'nazrul_admin=bad',
    `nazrul_admin=${token}; nazrul_admin=${token}`,
  ])
    assert.throws(() => readAdminCookie(cookie, env));
  assert.equal(validCsrf(token, csrfToken(token)), true);
  assert.equal(validCsrf('b'.repeat(43), csrfToken(token)), false);
  assert.equal(validCsrf(token, 'x'), false);
  const prod = parseEnv({
    NODE_ENV: 'production',
    APP_ORIGIN: 'https://example.com',
    DATABASE_URL: 'postgresql://localhost/test',
  });
  assert.equal(adminCookieName(prod), '__Host-nazrul_admin');
  assert.deepEqual(adminCookieOptions(prod), {
    httpOnly: true,
    secure: true,
    sameSite: 'strict',
    path: '/',
  });
});
test('evidence is optional, strictly bounded and requires explicit consent', () => {
  assert.equal(reportRequestSchema.safeParse({ reason: 'spam' }).success, true);
  assert.equal(
    reportRequestSchema.safeParse({ reason: 'spam', evidence: 'excerpt' })
      .success,
    false,
  );
  assert.equal(
    reportRequestSchema.safeParse({
      reason: 'spam',
      evidence: 'excerpt',
      evidenceConsent: true,
    }).success,
    true,
  );
  assert.equal(
    reportRequestSchema.safeParse({
      reason: 'spam',
      evidence: 'x'.repeat(2001),
      evidenceConsent: true,
    }).success,
    false,
  );
  assert.equal(
    reportRequestSchema.safeParse({ reason: 'spam', transcript: 'covert' })
      .success,
    false,
  );
});
