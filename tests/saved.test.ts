import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import {
  readSavedCookie,
  savedCookieName,
  savedCookieOptions,
  savedCsrf,
  validSavedCsrf,
} from '../server/src/modules/saved/cookies.js';
import { parseEnv } from '../server/src/config/env.js';
import { retentionPolicy } from '../server/src/db/policy.js';
import {
  savedActionSchema,
  savePartnerSchema,
  savedInviteSchema,
  savedReportSchema,
} from '../shared/src/index.js';
import { Runtime } from '../server/src/core/runtime.js';
import { SavedService } from '../server/src/modules/saved/service.js';
import type { Persistence } from '../server/src/db/persistence.js';
import { fixture } from './helpers.js';

test('returning credentials are strict cookie-only bearer secrets with cookie-bound CSRF', () => {
  const env = parseEnv({ NODE_ENV: 'test' }),
    token = randomBytes(32).toString('base64url'),
    other = randomBytes(32).toString('base64url');
  const name = savedCookieName(env);
  assert.equal(readSavedCookie(undefined, env), null);
  assert.equal(readSavedCookie(`unrelated=x; ${name}=${token}`, env), token);
  for (const cookie of [
    `${name}=${token}; ${name}=${token}`,
    `${name}=forged`,
    `${name}=${token}x`,
    'x'.repeat(8193),
  ])
    assert.throws(() => readSavedCookie(cookie, env));
  assert.equal(validSavedCsrf(token, savedCsrf(token)), true);
  assert.equal(validSavedCsrf(token, savedCsrf(other)), false);
  assert.equal(validSavedCsrf(token, undefined), false);
  assert.equal(
    savedCookieName({ ...env, NODE_ENV: 'production' }),
    '__Host-netrokona_saved',
  );
  assert.deepEqual(savedCookieOptions({ ...env, NODE_ENV: 'production' }), {
    httpOnly: true,
    secure: true,
    sameSite: 'strict',
    path: '/',
  });
});
test('persistent storage requires an encryption key/database and changes both privacy notices and consent version', () => {
  const base = { NODE_ENV: 'test', SAVED_STRANGERS_ENABLED: 'true' };
  assert.throws(() => parseEnv(base));
  assert.throws(() =>
    parseEnv({ ...base, DATABASE_URL: 'postgresql://localhost/test' }),
  );
  const enabled = parseEnv({
    ...base,
    DATABASE_URL: 'postgresql://localhost/test',
    SAVED_ENCRYPTION_KEY: 'ab'.repeat(32),
  });
  const policy = retentionPolicy(enabled);
  assert.match(policy.noticeEn, /encrypted storage of message text/);
  assert.match(policy.noticeEn, /IP address/);
  assert.match(policy.noticeBn, /আইপি/);
  assert.doesNotMatch(
    policy.noticeEn,
    /Ordinary conversation text is not stored/,
  );
  assert.notEqual(
    policy.version,
    retentionPolicy(parseEnv({ NODE_ENV: 'test' })).version,
  );
  assert.notEqual(
    policy.version,
    retentionPolicy({ ...enabled, SAVED_HISTORY_DAYS: 2 }).version,
  );
  assert.throws(() =>
    parseEnv({
      ...base,
      DATABASE_URL: 'postgresql://localhost/test',
      SAVED_ENCRYPTION_KEY: 'ab'.repeat(32),
      SAVED_SECURITY_DAYS: '8',
    }),
  );
});
test('saved controls reject forged partner fields and bound nicknames/invitations/report inputs', () => {
  const id = randomUUID();
  assert.equal(
    savePartnerSchema.safeParse({ conversationId: id, nickname: 'বন্ধু' })
      .success,
    true,
  );
  assert.equal(
    savePartnerSchema.safeParse({ conversationId: id, recipient: id }).success,
    false,
  );
  assert.equal(
    savePartnerSchema.safeParse({
      conversationId: id,
      nickname: 'a'.repeat(41),
    }).success,
    false,
  );
  assert.equal(
    savedActionSchema.safeParse({ id, action: 'invite', room: id }).success,
    false,
  );
  assert.equal(
    savedInviteSchema.safeParse({ id, accept: true, sender: id }).success,
    false,
  );
  assert.equal(
    savedReportSchema.safeParse({ id, reason: 'spam', severity: 'critical' })
      .success,
    false,
  );
});
function liveSaved(beforeCommit: () => void = () => {}) {
  const runtime = new Runtime(parseEnv({ NODE_ENV: 'test' }), () => {});
  let consumed = false;
  const firstIdentity = randomUUID(),
    secondIdentity = randomUUID();
  const fakePersistence = {
    banned: new Set<string>(),
    repository: {
      db: {
        transaction: async (job: (tx: unknown) => Promise<unknown>) => {
          const result = await job({
            execute: async () => ({
              rows: consumed
                ? []
                : ((consumed = true),
                  [{ sender: firstIdentity, recipient: secondIdentity }]),
            }),
          });
          beforeCommit();
          return result;
        },
      },
    },
    run: async (job: () => Promise<unknown>) => job(),
    event: () => {},
  } as unknown as Persistence;
  Object.defineProperty(runtime, 'persistence', { value: fakePersistence });
  const saved = new SavedService(runtime);
  Object.defineProperty(runtime, 'saved', { value: saved });
  const guests = [
    runtime.sessions.create().session,
    runtime.sessions.create().session,
  ] as const;
  for (const [i, guest] of guests.entries()) {
    runtime.presence.add(guest.id);
    runtime.matchmaking.connect(guest.id);
    saved.bindings.set(guest.id, {
      id: i === 0 ? firstIdentity : secondIdentity,
      device_id: randomUUID(),
      expires_at: new Date(Date.now() + 60000),
      policy_version: 'test',
    });
  }
  saved.repository.authenticate = async () => saved.bindings.get(guests[1].id)!;
  saved.repository.mutual = async () => {};
  return { runtime, saved, guests, firstIdentity, secondIdentity };
}
test('direct chat consumes an invitation before synchronous pairing; replay cannot create another room', async () => {
  let committed = false;
  const f = liveSaved(() => {
    assert.equal(f.runtime.chat.get(f.guests[0].id), undefined);
    committed = true;
  });
  await f.saved.accept('cookie-only-test-token', randomUUID(), true);
  assert.equal(committed, true);
  assert.equal(f.runtime.chat.peer(f.guests[0].id), f.guests[1].id);
  const id = f.runtime.chat.get(f.guests[0].id)!.id;
  await assert.rejects(
    f.saved.accept('cookie-only-test-token', randomUUID(), true),
  );
  assert.equal(f.runtime.chat.get(f.guests[0].id)!.id, id);
  f.runtime.shutdown();
});
test('block or expiry while invitation commit yields prevents pairing; declining never pairs', async () => {
  const blocked = liveSaved(() =>
    blocked.saved.blockLive(blocked.firstIdentity, blocked.secondIdentity),
  );
  await assert.rejects(blocked.saved.accept('test-token', randomUUID(), true));
  assert.equal(blocked.runtime.chat.get(blocked.guests[0].id), undefined);
  blocked.runtime.shutdown();
  const expired = liveSaved(() => {
    expired.saved.bindings.get(expired.guests[1].id)!.expires_at = new Date(0);
  });
  await assert.rejects(expired.saved.accept('test-token', randomUUID(), true));
  assert.equal(expired.runtime.chat.get(expired.guests[0].id), undefined);
  expired.runtime.shutdown();
  const declined = liveSaved();
  await declined.saved.accept('test-token', randomUUID(), false);
  assert.equal(declined.runtime.chat.get(declined.guests[0].id), undefined);
  declined.runtime.shutdown();
});
test('feature-off endpoints disclose availability without returning identities or enabling persistence', async () => {
  const f = await fixture();
  try {
    const response = await fetch(f.base + '/api/saved/session');
    const value = await response.json();
    assert.equal(value.enabled, false);
    assert.equal(value.id, undefined);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal((await fetch(f.base + '/api/saved/strangers')).status, 503);
  } finally {
    await f.close();
  }
});

test('removing consent during invitation commit invalidates acceptance even after its temporary block is cleared', async () => {
  const f = liveSaved(() => {
    f.saved.blockLive(f.firstIdentity, f.secondIdentity);
    f.saved.clearRemovedBlock(f.firstIdentity, f.secondIdentity);
  });
  await assert.rejects(f.saved.accept('test-token', randomUUID(), true));
  assert.equal(f.runtime.chat.get(f.guests[0].id), undefined);
  f.runtime.shutdown();
});
