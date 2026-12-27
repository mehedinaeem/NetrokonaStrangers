import {
  addCounts,
  addGeoCounts,
  cleanupCounts,
} from '../server/src/modules/analytics/store.js';
import {
  dashboard,
  dashboardQuery,
  analyticsCsv,
} from '../server/src/modules/analytics/dashboard.js';
import {
  dayAt,
  midnight,
  lifetimeAt,
} from '../server/src/modules/analytics/metrics.js';
import { migrationStatus } from '../server/src/db/migration-status.js';
import { SavedRepository } from '../server/src/modules/saved/repository.js';
import { savedCase } from '../server/src/modules/saved/admin.js';
import {
  savedCsrf,
  savedCookieName,
} from '../server/src/modules/saved/cookies.js';
import { test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { sql, eq } from 'drizzle-orm';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { io } from 'socket.io-client';
import { createDatabase } from '../server/src/db/client.js';
import { migrateDatabase } from '../server/src/db/migrate.js';
import { Repository } from '../server/src/db/repository.js';
import { Persistence } from '../server/src/db/persistence.js';
import { parseEnv } from '../server/src/config/env.js';
import { Runtime } from '../server/src/core/runtime.js';
import { createApp } from '../server/src/app.js';
import { createSocketServer } from '../server/src/socket.js';
import * as s from '../server/src/db/schema.js';
import { ack, event } from './helpers.js';
const url = process.env.TEST_DATABASE_URL;
if (
  !url ||
  !/^nazrul_(integration|test_[a-z0-9_]+)$/.test(new URL(url).pathname.slice(1))
)
  throw new Error(
    'Set TEST_DATABASE_URL to an isolated nazrul_integration or nazrul_test_* database; these tests truncate application tables',
  );
const database = createDatabase(url, 2);
const { db } = database;
function repository(enabled = false, overrides: NodeJS.ProcessEnv = {}) {
  return new Repository(
    db,
    parseEnv({
      NODE_ENV: 'test',
      ADMIN_REQUIRE_TOTP: 'false',
      DATABASE_URL: url,
      ...(enabled
        ? {
            MESSAGE_RETENTION_MODE: 'moderation',
            RETENTION_OPERATOR_ACK: 'true',
            RETENTION_ENCRYPTION_KEY: '12'.repeat(32),
          }
        : {}),
      ...overrides,
    }),
  );
}
before(async () => {
  await migrateDatabase(db);
  await migrateDatabase(db);
  const role = await db.execute<{ rolsuper: boolean; rolbypassrls: boolean }>(
    sql`SELECT rolsuper,rolbypassrls FROM pg_roles WHERE rolname=current_user`,
  );
  assert.equal(
    role.rows[0]?.rolsuper,
    false,
    'Use a non-superuser so row security is actually tested',
  );
  assert.equal(role.rows[0]?.rolbypassrls, false);
});
beforeEach(async () => {
  await db.execute(
    sql`TRUNCATE analytics_geo,analytics_buckets,saved_identities,messages,reports,blocked_sessions,bans,admin_sessions,audit_logs,chat_sessions,guest_sessions,admins,daily_analytics,settings CASCADE`,
  );
});
after(async () => {
  await database.pool.end();
});
async function seed(repo: Repository, ago = 0) {
  const now = Date.now() - ago;
  const guests = [0, 1].map(() => ({
    id: randomUUID(),
    createdAt: now,
    expiresAt: now + 86400000,
    absoluteExpiresAt: now + 86400000,
    policyVersion: repo.policy.version,
    tokenHash: 'not-persisted',
  }));
  await repo.guest(guests[0]!);
  await repo.guest(guests[1]!);
  const room = {
    id: randomUUID(),
    members: [guests[0]!.id, guests[1]!.id] as const,
    startedAt: now,
  };
  await repo.startChat(room, repo.env.MESSAGE_RETENTION_MODE === 'moderation');
  return { guests, room };
}
test('migrations create all schemas, constraints/indexes and fail-closed message row security', async () => {
  const rows = await db.execute<{ table_name: string }>(
    sql`SELECT table_name FROM information_schema.tables WHERE table_schema='public'`,
  );
  for (const name of [
    'guest_sessions',
    'chat_sessions',
    'messages',
    'reports',
    'blocked_sessions',
    'bans',
    'admins',
    'admin_sessions',
    'audit_logs',
    'daily_analytics',
    'settings',
  ])
    assert.ok(
      rows.rows.some((row) => row.table_name === name),
      name,
    );
  const security = await db.execute<{
    relrowsecurity: boolean;
    relforcerowsecurity: boolean;
  }>(
    sql`SELECT relrowsecurity,relforcerowsecurity FROM pg_class WHERE oid='messages'::regclass`,
  );
  assert.equal(security.rows[0]?.relrowsecurity, true);
  assert.equal(security.rows[0]?.relforcerowsecurity, true);
  const columns = await db.execute<{ column_name: string }>(
    sql`SELECT column_name FROM information_schema.columns WHERE table_schema='public'`,
  );
  assert.ok(
    !columns.rows.some((row) =>
      /ip_address|fingerprint|user_agent|email|phone|student_id/.test(
        row.column_name,
      ),
    ),
  );
});
test('default-disabled content keeps metrics/reports/blocks, not message rows or raw credentials', async () => {
  const repo = repository();
  await repo.initialize();
  const { guests, room } = await seed(repo);
  const data = {
    id: randomUUID(),
    room,
    sender: guests[0]!.id,
    sentAt: Date.now(),
    text: 'Ordinary private transcript must not be stored',
    sequence: 1,
  };
  await repo.message(data);
  await repo.message(data);
  const messageRows = await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT set_config('nazrul.cleanup','on',true)`);
    return tx.select().from(s.messages);
  });
  assert.equal(messageRows.length, 0);
  await repo.report(room.id, guests[0]!.id, guests[1]!.id, 'spam');
  await repo.block(guests[0]!, guests[1]!);
  await repo.endChat(room, room.startedAt + 12500, 'left');
  const [chat] = await db.select().from(s.chatSessions);
  assert.equal(chat?.messageCount, 1);
  assert.equal(chat?.durationSeconds, 12);
  assert.equal(chat?.endReason, 'left');
  const [stats] = await db.select().from(s.dailyAnalytics);
  assert.equal(stats?.guestCount, 2);
  assert.equal(stats?.chatCount, 1);
  assert.equal(stats?.messageCount, 1);
  assert.equal(stats?.reportCount, 1);
  assert.equal(stats?.durationSeconds, 12);
  assert.equal((await db.select().from(s.blockedSessions)).length, 1);
  assert.ok(
    !JSON.stringify(await db.select().from(s.guestSessions)).includes(
      'not-persisted',
    ),
  );
  await assert.rejects(() =>
    db.insert(s.blockedSessions).values({
      blockerId: guests[0]!.id,
      blockedId: guests[0]!.id,
      expiresAt: new Date(Date.now() + 1000),
    }),
  );
});
test('encrypted content is accessible only for assigned open reports with authenticated moderators and an audit record', async () => {
  const repo = repository(true);
  await repo.initialize();
  const { guests, room } = await seed(repo);
  const text = 'গোপন কথা ☕ <script>literal</script>';
  await repo.message({
    id: randomUUID(),
    room,
    sender: guests[0]!.id,
    sentAt: Date.now(),
    text,
    sequence: 1,
  });
  assert.equal(
    (await db.select().from(s.messages)).length,
    0,
    'unscoped selects must not see encrypted content',
  );
  const report = await repo.report(
    room.id,
    guests[1]!.id,
    guests[0]!.id,
    'harassment',
  );
  await repo.createAdmin('mod_one', 'a-long-test-password-123', 'moderator');
  const token = await repo.authenticateAdmin(
    'mod_one',
    'a-long-test-password-123',
  );
  await assert.rejects(
    () => repo.readContent(token, report, 'investigate_report'),
    /FORBIDDEN/,
  );
  await repo.assignReport(token, report);
  const content = await repo.readContent(token, report, 'investigate_report');
  assert.equal(content[0]?.text, text);
  const logs = await db.select().from(s.auditLogs);
  assert.ok(
    logs.some(
      (row) => row.action === 'content_access' && row.outcome === 'allowed',
    ),
  );
  assert.ok(logs.some((row) => row.action === 'content_access_denied'));
  assert.ok(!JSON.stringify(logs).includes(text));
  await assert.rejects(
    () => repo.readContent(token, report, 'curiosity'),
    /FORBIDDEN/,
  );
  await assert.rejects(
    () => repo.readContent('invalid', report, 'investigate_report'),
    /FORBIDDEN/,
  );
  await repo.createAdmin('audit_only', 'another-long-test-password', 'auditor');
  const auditToken = await repo.authenticateAdmin(
    'audit_only',
    'another-long-test-password',
  );
  await assert.rejects(
    () => repo.readContent(auditToken, report, 'investigate_report'),
    /FORBIDDEN/,
  );
  await repo.decideReport(token, report, 'banned');
  assert.equal((await repo.activeBans())[0]?.id, guests[0]!.id);
  await assert.rejects(
    () => repo.readContent(token, report, 'investigate_report'),
    /FORBIDDEN/,
  );
  await db.update(s.adminSessions).set({
    createdAt: new Date(Date.now() - 7200000),
    expiresAt: new Date(Date.now() - 3600000),
  });
  await assert.rejects(() => repo.assignReport(token, report), /FORBIDDEN/);
});
test('retention bounds, database caps, disable-time purge and audit failure protect content', async () => {
  const repo = repository(true, { DB_MAX_MESSAGE_ROWS: '1' });
  await repo.initialize();
  const { guests, room } = await seed(repo);
  const data = {
    id: randomUUID(),
    room,
    sender: guests[0]!.id,
    sentAt: Date.now(),
    text: 'encrypted message at capacity',
    sequence: 1,
  };
  await repo.message(data);
  await assert.rejects(() =>
    repo.message({
      ...data,
      id: randomUUID(),
      sequence: 2,
      text: 'must not exceed cap',
    }),
  );
  assert.equal((await db.select().from(s.chatSessions))[0]?.messageCount, 1);
  await repo.message(data);
  const disabled = repository();
  await disabled.initialize();
  const rows = await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT set_config('nazrul.cleanup','on',true)`);
    return tx.select().from(s.messages);
  });
  assert.equal(
    rows.length,
    0,
    'disabling content retention purges existing ciphertext',
  );
  await assert.rejects(() =>
    db.insert(s.guestSessions).values({
      id: randomUUID(),
      createdAt: new Date(),
      expiresAt: new Date(Date.now() + 1000),
      absoluteExpiresAt: new Date(Date.now() + 1000),
      retainedUntil: new Date(Date.now() + 31 * 86400000),
      policyVersion: 'invalid',
    }),
  );
  assert.throws(() =>
    repository(true, { MODERATION_CONTENT_RETENTION_HOURS: '0' }),
  );
  assert.throws(() =>
    repository(true, { MODERATION_CONTENT_RETENTION_HOURS: '73' }),
  );
  assert.throws(() => repository(true, { RETENTION_OPERATOR_ACK: 'false' }));
});
test('expired content is unreadable before cleanup and expired data is physically removed', async () => {
  const repo = repository(true, {
    MODERATION_CONTENT_RETENTION_HOURS: '1',
    ANALYTICS_RETENTION_DAYS: '1',
  });
  await repo.initialize();
  const { guests, room } = await seed(repo, 3 * 3600000);
  await repo.message({
    id: randomUUID(),
    room,
    sender: guests[0]!.id,
    sentAt: Date.now() - 2 * 3600000,
    text: 'already expired encrypted text',
    sequence: 1,
  });
  const report = await repo.report(
    room.id,
    guests[0]!.id,
    guests[1]!.id,
    'spam',
  );
  await repo.createAdmin('moderator', 'a-long-password-for-test', 'moderator');
  const token = await repo.authenticateAdmin(
    'moderator',
    'a-long-password-for-test',
  );
  await repo.assignReport(token, report);
  assert.equal(
    (await repo.readContent(token, report, 'investigate_report')).length,
    0,
  );
  const now = Date.now() - 8 * 86400000;
  const old = {
    id: randomUUID(),
    createdAt: now,
    expiresAt: now + 3600000,
    absoluteExpiresAt: now + 86400000,
    tokenHash: 'never-store-this',
  };
  await repo.guest(old);
  await db
    .insert(s.dailyAnalytics)
    .values({ day: new Date(now).toISOString().slice(0, 10) })
    .onConflictDoNothing();
  assert.ok((await repo.cleanup()) >= 2);
  assert.equal(
    (
      await db
        .select()
        .from(s.guestSessions)
        .where(eq(s.guestSessions.id, old.id))
    ).length,
    0,
  );
  const rows = await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT set_config('nazrul.cleanup','on',true)`);
    return tx.select().from(s.messages);
  });
  assert.equal(rows.length, 0);
  assert.ok(
    (await db.select().from(s.dailyAnalytics)).every(
      (row) =>
        row.day >= new Date(Date.now() - 86400000).toISOString().slice(0, 10),
    ),
  );
});
test('persistent metadata and disclosure are integrated with live HTTP/session/match/message/report/end flows', async () => {
  const repo = repository(true);
  const persistence = new Persistence(repo, () => {});
  await persistence.start();
  const runtime = new Runtime(repo.env, () => {}, Date.now, persistence);
  const server = createServer(createApp(repo.env, runtime));
  const sockets = createSocketServer(server, repo.env, runtime);
  const clients: ReturnType<typeof io>[] = [];
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const base = `http://127.0.0.1:${address.port}`;
  const request = (path: string, body?: unknown) =>
    fetch(base + path, {
      method: body ? 'POST' : 'GET',
      headers: {
        Origin: repo.env.APP_ORIGIN,
        'Content-Type': 'application/json',
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  try {
    const policy = await (await request('/api/policy')).json();
    assert.equal(policy.contentRetention, 'moderation');
    assert.match(policy.noticeEn, /encrypted/);
    assert.equal(
      (
        await request('/api/guest/session', {
          adult: true,
          rulesAccepted: true,
        })
      ).status,
      409,
    );
    for (let index = 0; index < 2; index++) {
      const response = await request('/api/guest/session', {
        adult: true,
        rulesAccepted: true,
        policyVersion: policy.version,
      });
      assert.equal(response.status, 201);
      const cookie = response.headers.get('set-cookie')!.split(';')[0]!;
      const socket = io(base, {
        autoConnect: false,
        transports: ['websocket'],
        reconnection: false,
        extraHeaders: { Origin: repo.env.APP_ORIGIN, Cookie: cookie },
      });
      clients.push(socket);
      const ready = event(socket, 'connect');
      socket.connect();
      await ready;
    }
    const [first, second] = clients;
    assert.ok(first && second);
    const matched = event<{ conversationId: string }>(
      first,
      'matchmaking:matched',
    );
    await ack(first, 'matchmaking:join', {});
    await ack(second, 'matchmaking:join', {});
    const room = await matched;
    const message = event<{ id: string }>(second, 'chat:message');
    const payload = {
      conversationId: room.conversationId,
      clientMessageId: randomUUID(),
      text: 'persisted and disclosed ☕',
    };
    const accepted = await ack(first, 'chat:message', payload);
    assert.equal(accepted.ok, true);
    await message;
    await ack(first, 'chat:message', payload);
    await ack(second, 'moderation:report', { reason: 'spam' });
    const response = await request('/api/guest/session', {
      adult: true,
      rulesAccepted: true,
      policyVersion: policy.version,
    });
    const third = io(base, {
      autoConnect: false,
      transports: ['websocket'],
      reconnection: false,
      extraHeaders: {
        Origin: repo.env.APP_ORIGIN,
        Cookie: response.headers.get('set-cookie')!.split(';')[0]!,
      },
    });
    clients.push(third);
    const thirdReady = event(third, 'connect');
    third.connect();
    await thirdReady;
    await ack(third, 'matchmaking:join', {});
    const receivedByThird: unknown[] = [];
    third.on('chat:message', (data) => receivedByThird.push(data));
    const original = repo.message.bind(repo);
    let release!: () => void;
    let started!: () => void;
    const waiting = new Promise<void>((resolve) => {
      release = resolve;
    });
    const inDatabase = new Promise<void>((resolve) => {
      started = resolve;
    });
    repo.message = async (data) => {
      started();
      await waiting;
      return original(data);
    };
    const oldMessage = ack(first, 'chat:message', {
      conversationId: room.conversationId,
      clientMessageId: randomUUID(),
      text: 'must never reach the next stranger',
    });
    await inDatabase;
    const matchedNext = event<{ conversationId: string }>(
      first,
      'matchmaking:matched',
    );
    await ack(first, 'matchmaking:skip', {
      conversationId: room.conversationId,
    });
    const next = await matchedNext;
    release();
    assert.equal((await oldMessage).code, 'NOT_MATCHED');
    await ack(third, 'matchmaking:cancel', {});
    assert.deepEqual(receivedByThird, []);
    await ack(first, 'chat:leave', { conversationId: next.conversationId });

    await persistence.close();
    const [chat] = await db
      .select()
      .from(s.chatSessions)
      .where(eq(s.chatSessions.id, room.conversationId));
    assert.equal(chat?.messageCount, 2);
    assert.ok(chat?.endedAt);
    assert.equal(chat?.retentionMode, 'moderation');
    assert.equal((await db.select().from(s.reports)).length, 1);
    assert.equal((await request('/api/admin')).status, 401);
  } finally {
    for (const client of clients) client.disconnect();
    runtime.shutdown();
    await new Promise<void>((resolve) => sockets.close(() => resolve()));
    await persistence.close();
  }
});

test('audit capacity failures deny content access rather than returning unaudited text', async () => {
  const repo = repository(true);
  await repo.initialize();
  const { guests, room } = await seed(repo);
  await repo.message({
    id: randomUUID(),
    room,
    sender: guests[0]!.id,
    sentAt: Date.now(),
    text: 'must never return without audit',
    sequence: 1,
  });
  await repo.createAdmin('assigned_mod', 'a-long-test-password', 'moderator');
  const token = await repo.authenticateAdmin(
    'assigned_mod',
    'a-long-test-password',
  );
  const report = await repo.report(
    room.id,
    guests[1]!.id,
    guests[0]!.id,
    'threats',
  );
  await repo.assignReport(token, report);
  const auditCount = (await db.select().from(s.auditLogs)).length;
  await db
    .update(s.settings)
    .set({ value: { maxRowsPerTable: auditCount, messageRows: 10000 } })
    .where(eq(s.settings.key, 'capacity'));
  await assert.rejects(() =>
    repo.readContent(token, report, 'investigate_report'),
  );
  assert.equal((await db.select().from(s.auditLogs)).length, auditCount);
  assert.equal((await db.select().from(s.messages)).length, 0);
});

// Staff tests share this isolated database sequentially with the persistence cases above.
async function staffFixture(production = false) {
  const env = parseEnv({
    NODE_ENV: production ? 'production' : 'test',
    DATABASE_URL: url,
    APP_ORIGIN: production ? 'https://campus.example' : 'http://localhost:5173',
    TRUST_PROXY_HOPS: production ? '1' : '0',
    ADMIN_ENCRYPTION_KEY: '34'.repeat(32),
    MESSAGE_RETENTION_MODE: 'moderation',
    RETENTION_ENCRYPTION_KEY: '12'.repeat(32),
    RETENTION_OPERATOR_ACK: 'true',
  });
  const repo = new Repository(db, env);
  const persistence = new Persistence(repo, () => {});
  await persistence.start();
  const runtime = new Runtime(env, () => {}, Date.now, persistence);
  await runtime.administration.load();
  const http = createServer(createApp(env, runtime));
  const sockets = createSocketServer(http, env, runtime);
  http.listen(0, '127.0.0.1');
  await once(http, 'listening');
  const addr = http.address();
  assert.ok(addr && typeof addr !== 'string');
  const base = `http://127.0.0.1:${addr.port}`;
  const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ',
    password = 'A long staff-only test password!';
  const ids: Record<string, string> = {};
  for (const role of ['administrator', 'moderator', 'auditor'] as const) {
    ids[role] = await repo.createAdmin(role, password, role);
    await repo.setAdminTotp(role, secret);
  }
  const headers = {
    Origin: env.APP_ORIGIN,
    ...(production ? { 'x-forwarded-proto': 'https' } : {}),
  };
  async function request(
    path: string,
    body?: unknown,
    cookie?: string,
    csrf?: string,
    extra: Record<string, string> = {},
  ) {
    return fetch(base + '/api/admin' + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        ...headers,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(cookie ? { Cookie: cookie } : {}),
        ...(csrf ? { 'X-CSRF-Token': csrf } : {}),
        ...extra,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }
  async function login(role = 'administrator') {
    const { totp } =
      await import('../server/src/modules/administration/totp.js');
    const code = totp(secret, Math.floor(Date.now() / 30000));
    const response = await request('/login', {
      username: role,
      password,
      code,
    });
    assert.equal(response.status, 200);
    const details = (await response.json()) as {
      csrf: string;
      id: string;
      role: string;
      expiresAt: string;
    };
    return {
      code,
      cookie: response.headers.get('set-cookie')!.split(';')[0]!,
      csrf: details.csrf,
      details,
      response,
    };
  }
  async function close() {
    runtime.shutdown();
    await new Promise<void>((r) => sockets.close(() => r()));
    await persistence.close();
  }
  return {
    env,
    repo,
    persistence,
    runtime,
    base,
    request,
    login,
    close,
    ids,
    secret,
    password,
  };
}
test('staff HTTP authentication, secure cookie, TOTP replay, CSRF, logout and session expiry', async () => {
  const f = await staffFixture(true);
  try {
    const redirect = await fetch(f.base + '/admin/login', {
      redirect: 'manual',
    });
    assert.equal(redirect.status, 308);
    assert.equal(
      redirect.headers.get('location'),
      'https://campus.example/admin/login',
    );
    for (const path of [
      '/overview',
      '/guests',
      '/conversations',
      '/reports',
      '/analytics',
      '/bans',
      '/audit',
      '/settings',
      '/session',
    ])
      assert.equal((await f.request(path)).status, 401, path);
    assert.equal(
      (
        await f.request(
          '/overview',
          undefined,
          'nazrul_guest=' + 'a'.repeat(43),
        )
      ).status,
      401,
    );
    assert.equal(
      (
        await f.request('/login', {
          username: 'administrator',
          password: f.password,
        })
      ).status,
      401,
    );
    const session = await f.login();
    const cookieHeader = session.response.headers.get('set-cookie')!;
    assert.match(cookieHeader, /^__Host-nazrul_admin=/);
    assert.match(cookieHeader, /HttpOnly/);
    assert.match(cookieHeader, /Secure/);
    assert.match(cookieHeader, /SameSite=Strict/);
    assert.equal('token' in session.details, false);
    assert.equal(
      (
        await f.request('/login', {
          username: 'administrator',
          password: f.password,
          code: session.code,
        })
      ).status,
      401,
      'same OTP cannot be replayed',
    );
    assert.equal(
      (await f.request('/overview', undefined, session.cookie)).status,
      200,
    );
    assert.equal(
      (
        await f.request(
          '/overview',
          undefined,
          session.cookie + '; ' + session.cookie,
        )
      ).status,
      401,
    );
    assert.equal((await f.request('/logout', {}, session.cookie)).status, 403);
    assert.equal(
      (
        await f.request('/logout', {}, session.cookie, session.csrf, {
          Origin: 'https://evil.example',
        })
      ).status,
      403,
    );
    assert.equal(
      (await f.request('/logout', {}, session.cookie, session.csrf)).status,
      200,
    );
    assert.equal(
      (await f.request('/overview', undefined, session.cookie)).status,
      401,
    );
    const other = await f.login('auditor');
    await db.execute(
      sql`UPDATE admin_sessions SET created_at=now()-interval '9 hours',expires_at=now()-interval '1 hour' WHERE admin_id=${f.ids.auditor}`,
    );
    assert.equal(
      (await f.request('/overview', undefined, other.cookie)).status,
      401,
    );
    const audits = await db.execute(
      sql`SELECT action,outcome FROM audit_logs WHERE action IN ('login','logout')`,
    );
    assert.ok(
      audits.rows.some((r) => r.action === 'login' && r.outcome === 'denied'),
    );
    assert.ok(audits.rows.some((r) => r.action === 'logout'));
  } finally {
    await f.close();
  }
});
test('staff role matrix, guest isolation, assignment, audited evidence/content and deletion', async () => {
  const f = await staffFixture();
  try {
    const { guests, room } = await seed(f.repo);
    await f.repo.message({
      id: randomUUID(),
      room,
      sender: guests[0]!.id,
      sentAt: Date.now(),
      text: 'private retained case text',
      sequence: 1,
    });
    const id = await f.repo.report(
      room.id,
      guests[0]!.id,
      guests[1]!.id,
      'spam',
      'voluntary evidence <script>',
    );
    const admin = await f.login(),
      mod = await f.login('moderator'),
      auditor = await f.login('auditor');
    for (const role of [admin, mod, auditor])
      for (const path of [
        '/overview',
        '/guests',
        '/conversations',
        '/reports',
        '/bans',
        '/analytics',
        '/audit',
      ]) {
        const r = await f.request(path, undefined, role.cookie);
        assert.equal(r.status, 200);
        const text = await r.text();
        assert.ok(!text.includes('private retained case text'));
        assert.ok(!text.includes('voluntary evidence'));
        assert.ok(!text.includes('password_hash'));
        assert.ok(!text.includes('totp_secret'));
      }
    for (const role of [mod, auditor])
      assert.equal(
        (await f.request('/settings', undefined, role.cookie)).status,
        403,
      );
    const read = { id, purpose: 'investigate_report' };
    assert.equal(
      (await f.request('/reports/content', read, auditor.cookie, auditor.csrf))
        .status,
      403,
    );
    assert.equal(
      (await f.request('/reports/content', read, mod.cookie, mod.csrf)).status,
      403,
    );
    assert.equal(
      (await f.request('/reports/evidence', read, mod.cookie, mod.csrf)).status,
      403,
    );
    assert.equal(
      (await f.request('/reports/assign', { id }, mod.cookie, mod.csrf)).status,
      200,
    );
    const content = await f.request(
      '/reports/content',
      read,
      mod.cookie,
      mod.csrf,
    );
    assert.equal(content.status, 200);
    assert.match(await content.text(), /private retained case text/);
    const evidence = await f.request(
      '/reports/evidence',
      read,
      mod.cookie,
      mod.csrf,
    );
    assert.equal(evidence.status, 200);
    assert.match(await evidence.text(), /voluntary evidence/);
    assert.equal(
      (
        await f.request(
          '/reports/content',
          { ...read, purpose: 'curiosity' },
          admin.cookie,
          admin.csrf,
        )
      ).status,
      400,
    );
    assert.equal(
      (await f.request('/reports/delete-content', { id }, mod.cookie, mod.csrf))
        .status,
      403,
    );
    assert.equal(
      (
        await f.request(
          '/reports/delete-content',
          { id },
          admin.cookie,
          admin.csrf,
        )
      ).status,
      200,
    );
    const deleted = await f.request(
      '/reports/content',
      read,
      admin.cookie,
      admin.csrf,
    );
    assert.deepEqual((await deleted.json()).messages, []);
    assert.equal(
      (await f.request('/reports/evidence', read, admin.cookie, admin.csrf))
        .status,
      200,
    );
    assert.equal(
      (
        await f.request(
          '/reports/decide',
          { id, decision: 'warned' },
          mod.cookie,
          mod.csrf,
        )
      ).status,
      200,
    );
    assert.equal(
      (await f.request('/reports/content', read, mod.cookie, mod.csrf)).status,
      403,
    );
    const logs = await db.execute(
      sql`SELECT action,target FROM audit_logs WHERE action IN ('content_access','content_access_denied','data_deleted','report_decision')`,
    );
    assert.ok(logs.rows.some((r) => r.action === 'data_deleted'));
    assert.ok(logs.rows.some((r) => r.target === 'user-submitted-evidence'));
  } finally {
    await f.close();
  }
});
test('staff settings enforce roles, bounded inputs, retention prerequisites and live maintenance/limits', async () => {
  const f = await staffFixture();
  try {
    const admin = await f.login(),
      auditor = await f.login('auditor');
    const current = await (
      await f.request('/settings', undefined, admin.cookie)
    ).json();
    const next = {
      ...current.configured,
      maintenance: true,
      maxMessageLength: 300,
      announcement: 'Campus maintenance',
      retentionHours: 12,
    };
    assert.equal(
      (await f.request('/settings', next, auditor.cookie, auditor.csrf)).status,
      403,
    );
    assert.equal(
      (
        await f.request(
          '/settings',
          { ...next, retentionHours: 0 },
          admin.cookie,
          admin.csrf,
        )
      ).status,
      400,
    );
    assert.equal(
      (
        await f.request(
          '/settings',
          { ...next, databaseUrl: 'leak' },
          admin.cookie,
          admin.csrf,
        )
      ).status,
      400,
    );
    assert.equal(
      (await f.request('/settings', next, admin.cookie, admin.csrf)).status,
      200,
    );
    for (const text of ['ক'.repeat(2000), 'খ'.repeat(2000)])
      assert.equal(
        (
          await f.request(
            '/settings',
            { ...next, communityRules: text },
            admin.cookie,
            admin.csrf,
          )
        ).status,
        200,
        'valid Bengali rules and their audit diffs stay within byte bounds',
      );
    assert.equal(f.env.MAX_MESSAGE_LENGTH, 300);
    assert.equal(
      f.env.MODERATION_CONTENT_RETENTION_HOURS,
      24,
      'retention changes wait for restart',
    );
    const publicData = await (await fetch(f.base + '/api/platform')).json();
    assert.equal(publicData.announcement, 'Campus maintenance');
    assert.equal(publicData.maintenance, true);
    assert.ok(!JSON.stringify(publicData).includes('34'.repeat(32)));
    const guest = await fetch(f.base + '/api/guest/session', {
      method: 'POST',
      headers: { Origin: f.env.APP_ORIGIN, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        adult: true,
        rulesAccepted: true,
        policyVersion: f.repo.policy.version,
      }),
    });
    assert.equal(guest.status, 503);
    const { loadPlatformSettings } =
      await import('../server/src/modules/administration/settings.js');
    await loadPlatformSettings(db, f.env);
    assert.equal(f.env.MODERATION_CONTENT_RETENTION_HOURS, 12);
  } finally {
    await f.close();
  }
});
test('staff bans/revocation, query bounds, account deactivation and throttled logins', async () => {
  const f = await staffFixture();
  try {
    const admin = await f.login(),
      auditor = await f.login('auditor');
    const { guests } = await seed(f.repo);
    const ban = { guestId: guests[0]!.id, minutes: 15, reason: 'spam' };
    assert.equal(
      (await f.request('/bans', ban, auditor.cookie, auditor.csrf)).status,
      403,
    );
    assert.equal(
      (await f.request('/bans', ban, admin.cookie, admin.csrf)).status,
      200,
    );
    assert.ok(f.persistence.banned.has(guests[0]!.id));
    const bans = await (
      await f.request('/bans', undefined, admin.cookie)
    ).json();
    assert.equal(bans.rows.length, 1);
    assert.equal(
      (
        await f.request(
          '/bans/revoke',
          { id: bans.rows[0].id, reason: 'rules-violation' },
          admin.cookie,
          admin.csrf,
        )
      ).status,
      200,
    );
    assert.ok(!f.persistence.banned.has(guests[0]!.id));
    for (const path of [
      '/guests?page=-1',
      '/conversations?page=999999',
      '/audit?search=' + 'x'.repeat(65),
    ])
      assert.equal(
        (await f.request(path, undefined, admin.cookie)).status,
        400,
      );
    await db
      .update(s.admins)
      .set({ active: false })
      .where(eq(s.admins.id, f.ids.auditor!));
    assert.equal(
      (await f.request('/session', undefined, auditor.cookie)).status,
      401,
    );
    let limited = false;
    for (let i = 0; i < 7; i++) {
      const res = await f.request('/login', {
        username: 'missing',
        password: 'wrong password',
      });
      if (res.status === 429) {
        assert.equal(res.headers.get('retry-after'), '900');
        limited = true;
        break;
      }
      assert.equal(res.status, 401);
    }
    assert.equal(limited, true);
  } finally {
    await f.close();
  }
});

test('admin sockets are denied, credentials cannot substitute for guest cookies, and audit failure closes evidence access', async () => {
  const f = await staffFixture();
  const clients: ReturnType<typeof io>[] = [];
  try {
    const admin = await f.login();
    const guestResponse = await fetch(f.base + '/api/guest/session', {
      method: 'POST',
      headers: { Origin: f.env.APP_ORIGIN, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        adult: true,
        rulesAccepted: true,
        policyVersion: f.repo.policy.version,
      }),
    });
    assert.equal(guestResponse.status, 201);
    const guestCookie = guestResponse.headers.get('set-cookie')!.split(';')[0]!;
    for (const [namespace, cookie] of [
      ['', admin.cookie],
      ['/admin', guestCookie],
    ] as const) {
      const socket = io(f.base + namespace, {
        autoConnect: false,
        reconnection: false,
        transports: ['websocket'],
        extraHeaders: { Origin: f.env.APP_ORIGIN, Cookie: cookie },
      });
      clients.push(socket);
      const denied = event<Error>(socket, 'connect_error');
      socket.connect();
      assert.ok((await denied).message);
      assert.equal(socket.connected, false);
    }
    const { guests, room } = await seed(f.repo);
    const reportId = await f.repo.report(
      room.id,
      guests[0]!.id,
      guests[1]!.id,
      'spam',
      'secret submitted evidence',
    );
    const current = await db.execute<{ count: number }>(
      sql`SELECT count(*)::int AS count FROM audit_logs`,
    );
    await db
      .update(s.settings)
      .set({
        value: { maxRowsPerTable: current.rows[0]!.count, messageRows: 10000 },
      })
      .where(eq(s.settings.key, 'capacity'));
    const denied = await f.request(
      '/reports/evidence',
      { id: reportId, purpose: 'investigate_report' },
      admin.cookie,
      admin.csrf,
    );
    assert.equal(denied.status, 500);
    assert.ok(!(await denied.text()).includes('secret submitted evidence'));
  } finally {
    for (const c of clients) c.close();
    await f.close();
  }
});

test('safety case context, severity triage and bounded moderator notes are encrypted, purpose-scoped and audited', async () => {
  const f = await staffFixture();
  try {
    const { guests, room } = await seed(f.repo);
    const id = await f.repo.report(
      room.id,
      guests[0]!.id,
      guests[1]!.id,
      'private-information',
      'voluntary evidence only',
      'Private optional report context',
    );
    const [stored] = await db
      .select()
      .from(s.reports)
      .where(eq(s.reports.id, id));
    assert.equal(stored!.severity, 'high');
    assert.ok(
      !stored!.detailsCiphertext!.includes('Private optional report context'),
    );
    const admin = await f.login(),
      mod = await f.login('moderator'),
      auditor = await f.login('auditor');
    const purpose = { id, purpose: 'investigate_report' };
    assert.equal(
      (
        await f.request(
          '/reports/context',
          purpose,
          auditor.cookie,
          auditor.csrf,
        )
      ).status,
      403,
    );
    assert.equal(
      (await f.request('/reports/context', purpose, mod.cookie, mod.csrf))
        .status,
      403,
    );
    assert.equal(
      (
        await f.request(
          '/reports/notes',
          { id, note: 'unauthorized' },
          mod.cookie,
          mod.csrf,
        )
      ).status,
      403,
    );
    assert.equal(
      (await f.request('/reports/assign', { id }, mod.cookie, mod.csrf)).status,
      200,
    );
    assert.equal(
      (
        await f.request(
          '/reports/triage',
          { id, severity: 'critical' },
          mod.cookie,
          mod.csrf,
        )
      ).status,
      200,
    );
    assert.equal(
      (
        await f.request(
          '/reports/triage',
          { id, severity: 'invented' },
          admin.cookie,
          admin.csrf,
        )
      ).status,
      400,
    );
    assert.equal(
      (
        await f.request(
          '/reports/notes',
          { id, note: 'x'.repeat(501) },
          mod.cookie,
          mod.csrf,
        )
      ).status,
      400,
    );
    for (let i = 0; i < 10; i++)
      assert.equal(
        (
          await f.request(
            '/reports/notes',
            { id, note: 'Private staff reasoning ' + i + ' <script>' },
            mod.cookie,
            mod.csrf,
          )
        ).status,
        200,
      );
    assert.equal(
      (
        await f.request(
          '/reports/notes',
          { id, note: 'overflow' },
          mod.cookie,
          mod.csrf,
        )
      ).status,
      409,
    );
    const context = await (
      await f.request('/reports/context', purpose, mod.cookie, mod.csrf)
    ).json();
    assert.equal(context.details, 'Private optional report context');
    assert.equal(context.notes.length, 10);
    assert.equal(context.notes[0].authorId, f.ids.moderator);
    const list = await f.request(
      '/reports?filter=critical',
      undefined,
      admin.cookie,
    );
    assert.equal(list.status, 200);
    const text = await list.text();
    assert.ok(text.includes(id));
    assert.ok(!text.includes('Private optional'));
    assert.ok(!text.includes('Private staff reasoning'));
    const notes = await db
      .select({ ciphertext: s.reports.notesCiphertext })
      .from(s.reports)
      .where(eq(s.reports.id, id));
    assert.ok(!notes[0]!.ciphertext!.includes('Private staff reasoning'));
    const audits = await db.execute(
      sql`SELECT action FROM audit_logs WHERE report_id=${id}`,
    );
    assert.ok(audits.rows.some((r) => r.action === 'report_triaged'));
    assert.equal(
      audits.rows.filter((r) => r.action === 'moderator_note').length,
      10,
    );
    assert.equal(
      (
        await f.request(
          '/reports/decide',
          { id, decision: 'restricted', minutes: 15 },
          mod.cookie,
          mod.csrf,
        )
      ).status,
      200,
    );
    assert.equal(
      (await f.request('/reports/context', purpose, mod.cookie, mod.csrf))
        .status,
      403,
    );
    const ban = await db.select().from(s.bans).where(eq(s.bans.reportId, id));
    assert.equal(ban.length, 1);
    assert.ok(ban[0]!.expiresAt.getTime() - Date.now() <= 900000);
  } finally {
    await f.close();
  }
});
async function safetyGuests(f: Awaited<ReturnType<typeof staffFixture>>) {
  const sockets: ReturnType<typeof io>[] = [];
  const cookies: string[] = [];
  for (let i = 0; i < 2; i++) {
    const response = await fetch(f.base + '/api/guest/session', {
      method: 'POST',
      headers: { Origin: f.env.APP_ORIGIN, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        adult: true,
        rulesAccepted: true,
        policyVersion: f.repo.policy.version,
      }),
    });
    assert.equal(response.status, 201);
    const cookie = response.headers.get('set-cookie')!.split(';')[0]!;
    cookies.push(cookie);
    const socket = io(f.base, {
      autoConnect: false,
      reconnection: false,
      transports: ['websocket'],
      extraHeaders: { Origin: f.env.APP_ORIGIN, Cookie: cookie },
    });
    sockets.push(socket);
    const connected = event(socket, 'connect');
    socket.connect();
    await connected;
  }
  const matched = event<{ conversationId: string }>(
    sockets[0]!,
    'matchmaking:matched',
  );
  await ack(sockets[0]!, 'matchmaking:join', {});
  await ack(sockets[1]!, 'matchmaking:join', {});
  return { sockets, cookies, room: await matched };
}
test('automatic restrictions persist metadata without chat text, preserve guest safety access, and permit staff revocation', async () => {
  const f = await staffFixture();
  let peers: Awaited<ReturnType<typeof safetyGuests>> | undefined;
  try {
    peers = await safetyGuests(f);
    const [first, second] = peers.sockets;
    let received = 0;
    second!.on('chat:message', () => received++);
    for (const text of ['madarchod', 'বোকাচোদা', 'fuck you'])
      assert.equal(
        (
          await ack(first!, 'chat:message', {
            conversationId: peers.room.conversationId,
            clientMessageId: randomUUID(),
            text,
          })
        ).code,
        'CONTENT_BLOCKED',
      );
    await f.persistence.run(async () => {});
    assert.equal(received, 0);
    const [ban] = await db.select().from(s.bans);
    assert.equal(ban!.automatic, true);
    assert.ok(f.runtime.moderation.restricted(ban!.guestSessionId));
    assert.ok(
      !f.persistence.banned.has(ban!.guestSessionId),
      'automatic temporary restrictions do not revoke the guest credential',
    );
    assert.equal(
      (await ack(first!, 'matchmaking:join', {})).code,
      'TEMPORARILY_RESTRICTED',
    );
    assert.equal(
      (
        await ack(first!, 'moderation:report', {
          conversationId: peers.room.conversationId,
          reason: 'other',
          details: 'A voluntary context',
          detailsConsent: true,
        })
      ).ok,
      true,
    );
    const mod = await f.login('moderator');
    assert.equal(
      (
        await f.request(
          '/bans/revoke',
          { id: ban!.id, reason: 'other' },
          mod.cookie,
          mod.csrf,
        )
      ).status,
      200,
    );
    assert.equal(
      f.runtime.moderation.restricted(ban!.guestSessionId),
      undefined,
    );
    assert.equal((await ack(first!, 'matchmaking:join', {})).ok, true);
    const audits = await db.execute(
      sql`SELECT action,target,reason FROM audit_logs WHERE action='automatic_restriction'`,
    );
    assert.equal(audits.rows.length, 1);
    assert.ok(!JSON.stringify(audits.rows).includes('fuck you'));
    const counts = await db
      .select()
      .from(s.chatSessions)
      .where(eq(s.chatSessions.id, peers.room.conversationId));
    assert.equal(counts[0]!.messageCount, 0);
  } finally {
    for (const socket of peers?.sockets ?? []) socket.close();
    await f.close();
  }
});
test('block ends contact before a delayed failing database write; stale old-room messages remain unauthorized', async () => {
  const f = await staffFixture();
  let peers: Awaited<ReturnType<typeof safetyGuests>> | undefined;
  let release: (() => void) | undefined;
  const original = f.repo.block.bind(f.repo);
  try {
    peers = await safetyGuests(f);
    const [first, second] = peers.sockets;
    const paused = new Promise<void>((resolve) => {
      release = resolve;
    });
    let enteredResolve!: () => void;
    const entered = new Promise<void>((r) => {
      enteredResolve = r;
    });
    f.repo.block = async () => {
      enteredResolve();
      await paused;
      throw new Error('simulated database outage');
    };
    const left = event(second!, 'chat:partner-left');
    const blocked = ack(first!, 'moderation:block', {
      conversationId: peers.room.conversationId,
    });
    await left;
    await entered;
    assert.equal(f.runtime.adminSnapshot().activeConversations, 0);
    assert.equal(
      (
        await ack(second!, 'chat:message', {
          conversationId: peers.room.conversationId,
          clientMessageId: randomUUID(),
          text: 'old room injection',
        })
      ).code,
      'NOT_MATCHED',
    );
    release?.();
    assert.equal((await blocked).code, 'BLOCK_NOT_PERSISTED');
    const ids = f.runtime.sessions.metadata().map((g) => g.id);
    assert.equal(f.runtime.moderation.canMatch(ids[0]!, ids[1]!), false);
  } finally {
    release?.();
    f.repo.block = original;
    for (const socket of peers?.sockets ?? []) socket.close();
    await f.close();
  }
});

test('retained-content authorization locks staff, credential and case state until its audit commits', async () => {
  const repo = repository(true);
  await repo.initialize();
  const { guests, room } = await seed(repo);
  await repo.message({
    id: randomUUID(),
    room,
    sender: guests[0]!.id,
    sentAt: Date.now(),
    text: 'case-scoped content',
    sequence: 1,
  });
  const report = await repo.report(
    room.id,
    guests[1]!.id,
    guests[0]!.id,
    'harassment',
  );
  const actor = await repo.createAdmin(
    'race_moderator',
    'A strong temporary test password!',
    'moderator',
  );
  const token = await repo.authenticateAdmin(
    'race_moderator',
    'A strong temporary test password!',
  );
  await repo.assignReport(token, report);
  const original = (
    Reflect.get(repo, 'audit') as (...args: unknown[]) => Promise<string>
  ).bind(repo);
  let entered: () => void = () => {},
    release: () => void = () => {};
  const reached = new Promise<void>((resolve) => {
    entered = resolve;
  });
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  Object.defineProperty(repo, 'audit', {
    value: async (...args: unknown[]) => {
      const value = await original(...args);
      entered();
      await gate;
      return value;
    },
    configurable: true,
  });
  const reading = repo.readContent(token, report, 'investigate_report');
  try {
    await reached;
    for (const query of [
      sql`SELECT id FROM admins WHERE id=${actor} FOR UPDATE NOWAIT`,
      sql`SELECT id FROM admin_sessions WHERE admin_id=${actor} FOR UPDATE NOWAIT`,
      sql`SELECT id FROM reports WHERE id=${report} FOR UPDATE NOWAIT`,
    ]) {
      await assert.rejects(db.execute(query), (error: unknown) => {
        const detail = error as { code?: string; cause?: { code?: string } };
        return detail.code === '55P03' || detail.cause?.code === '55P03';
      });
    }
  } finally {
    release();
  }
  assert.equal((await reading)[0]?.text, 'case-scoped content');
  await db
    .update(s.admins)
    .set({ active: false })
    .where(eq(s.admins.id, actor));
  await assert.rejects(
    repo.readContent(token, report, 'investigate_report'),
    /FORBIDDEN/,
  );
});

test('Saved Strangers persists cookie identities, isolates history, requires mutual consent, audits case access and cascades deletion', async () => {
  const repo = repository(false, {
    SAVED_STRANGERS_ENABLED: 'true',
    SAVED_ENCRYPTION_KEY: '45'.repeat(32),
    HTTP_RATE_PER_MINUTE: '1000',
  });
  const persistence = new Persistence(repo, () => {});
  await persistence.start();
  const runtime = new Runtime(repo.env, () => {}, Date.now, persistence);
  await runtime.saved!.initialize();
  const server = createServer(createApp(repo.env, runtime));
  const sockets = createSocketServer(server, repo.env, runtime);
  const clients: ReturnType<typeof io>[] = [];
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const base = `http://127.0.0.1:${address.port}`;
  type Visitor = {
    cookie: string;
    token: string;
    id: string;
    socket: ReturnType<typeof io>;
  };
  async function request(
    path: string,
    visitor?: Visitor,
    body?: unknown,
    csrf = true,
  ) {
    return fetch(base + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        Origin: repo.env.APP_ORIGIN,
        'Content-Type': 'application/json',
        ...(visitor
          ? {
              Cookie: visitor.cookie,
              ...(csrf ? { 'X-CSRF-Token': savedCsrf(visitor.token) } : {}),
            }
          : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }
  async function visitor(): Promise<Visitor> {
    const response = await request('/api/guest/session', undefined, {
      adult: true,
      rulesAccepted: true,
      policyVersion: repo.policy.version,
    });
    assert.equal(response.status, 201);
    const cookie = response.headers
      .getSetCookie()
      .map((c) => c.split(';')[0])
      .join('; ');
    const name = savedCookieName(repo.env);
    const token = cookie
      .split('; ')
      .find((c) => c.startsWith(name + '='))!
      .slice(name.length + 1);
    const identity = await (
      await fetch(base + '/api/saved/session', { headers: { Cookie: cookie } })
    ).json();
    const socket = io(base, {
      autoConnect: false,
      transports: ['websocket'],
      reconnection: false,
      extraHeaders: { Cookie: cookie, Origin: repo.env.APP_ORIGIN },
    });
    clients.push(socket);
    const connected = new Promise<void>((resolve, reject) => {
      socket.once('connect', () => resolve());
      socket.once('connect_error', reject);
    });
    socket.connect();
    await connected;
    return { cookie, token, id: identity.id, socket };
  }
  let survivor: Visitor | undefined;
  try {
    assert.equal(
      (
        await request('/api/guest/session', undefined, {
          adult: true,
          rulesAccepted: true,
          policyVersion: 'malformed',
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await request('/api/guest/session', undefined, {
          adult: true,
          rulesAccepted: true,
          policyVersion: '0'.repeat(64),
        })
      ).status,
      409,
    );
    const a = await visitor(),
      b = await visitor(),
      c = await visitor();
    survivor = b;
    assert.equal(
      runtime.saved!.bindings.size,
      3,
      'each new browser must have a live identity binding',
    );
    assert.equal(
      new Set([a.id, b.id, c.id]).size,
      3,
      'separate browser contexts must have separate persistent identities',
    );
    assert.equal(
      runtime.presence.count,
      3,
      'all three authenticated guests must remain connected',
    );
    for (const v of [a, b, c]) {
      assert.equal(
        v.socket.connected,
        true,
        'guest must remain connected before matchmaking',
      );
      const guest = runtime.sessions.fromCookie(v.cookie);
      assert.equal(
        runtime.saved!.valid(guest.id),
        true,
        'returning identity must remain valid',
      );
      assert.equal(
        runtime.matchmaking.state(guest.id),
        'IDLE',
        'guest must be idle before joining',
      );
    }
    const ma = event<{ conversationId: string }>(
      a.socket,
      'matchmaking:matched',
    );
    const mb = event(b.socket, 'matchmaking:matched');
    const [joinA, joinB, room] = await Promise.all([
      ack(a.socket, 'matchmaking:join', {}),
      ack(b.socket, 'matchmaking:join', {}),
      ma,
      mb,
    ]);
    assert.equal(joinA.ok, true, 'first saved guest join must be acknowledged');
    assert.equal(
      joinB.ok,
      true,
      'second saved guest join must be acknowledged',
    );
    const sent = await ack(a.socket, 'chat:message', {
      conversationId: room.conversationId,
      clientMessageId: randomUUID(),
      text: 'private saved history',
    });
    assert.equal(sent.ok, true);
    const message = sent.message!;
    assert.equal(
      (await db.select().from(s.savedMessages)).length,
      0,
      'forced RLS blocks context-free content reads',
    );
    assert.equal(
      (await db.select().from(s.savedSecurity)).length,
      0,
      'security data has no context-free read path',
    );
    assert.equal(
      (await request('/api/saved/messages/' + room.conversationId, c)).status,
      404,
    );
    assert.equal(
      (
        await request(
          '/api/saved/strangers',
          a,
          { conversationId: room.conversationId },
          false,
        )
      ).status,
      403,
    );
    assert.equal(
      (
        await request('/api/saved/strangers', a, {
          conversationId: room.conversationId,
          nickname: 'Local friend',
        })
      ).status,
      200,
    );
    let list = await (await request('/api/saved/strangers', a)).json();
    assert.equal(list.strangers[0].mutual, false);
    assert.equal(list.strangers[0].online, null);
    assert.equal(
      (await request('/api/saved/action', a, { id: b.id, action: 'invite' }))
        .status,
      403,
    );
    assert.equal(
      (
        await request('/api/saved/strangers', b, {
          conversationId: room.conversationId,
        })
      ).status,
      200,
    );
    list = await (await request('/api/saved/strangers', a)).json();
    assert.equal(list.strangers[0].mutual, true);
    assert.equal(list.strangers[0].online, true);
    const ciphertext = await db
      .select()
      .from(s.savedLinks)
      .where(eq(s.savedLinks.owner, a.id));
    assert.notEqual(ciphertext[0]!.nickname, 'Local friend');
    await ack(b.socket, 'chat:received', {
      conversationId: room.conversationId,
      id: message.id,
    });
    let history = await (
      await request('/api/saved/messages/' + room.conversationId, b)
    ).json();
    assert.equal(history.messages[0].text, 'private saved history');
    assert.ok(history.messages[0].deliveredAt);
    assert.equal(history.messages[0].readAt, null);
    assert.equal(
      (
        await request('/api/saved/read', a, {
          conversationId: room.conversationId,
          messageIds: [message.id],
        })
      ).status,
      200,
    );
    history = await (
      await request('/api/saved/messages/' + room.conversationId, b)
    ).json();
    assert.equal(history.messages[0].readAt, null);
    assert.equal(
      (
        await request('/api/saved/read', b, {
          conversationId: room.conversationId,
          messageIds: [message.id],
        })
      ).status,
      200,
    );
    history = await (
      await request('/api/saved/messages/' + room.conversationId, a)
    ).json();
    assert.ok(history.messages[0].readAt);
    await ack(b.socket, 'chat:received', {
      conversationId: room.conversationId,
      id: message.id,
    });
    await request('/api/saved/read', b, {
      conversationId: room.conversationId,
      messageIds: [message.id],
    });
    const [receiptTotals] = await db
      .select()
      .from(s.analyticsBuckets)
      .where(eq(s.analyticsBuckets.kind, 'lifetime'));
    assert.equal(receiptTotals?.accepted_messages, 1);
    assert.equal(receiptTotals?.delivered_messages, 1);
    assert.equal(receiptTotals?.read_messages, 1);

    await ack(a.socket, 'chat:leave', { conversationId: room.conversationId });
    assert.equal(
      (await request('/api/saved/action', a, { id: b.id, action: 'invite' }))
        .status,
      200,
    );
    list = await (await request('/api/saved/strangers', b)).json();
    const invitation = list.invitations[0];
    assert.ok(invitation);
    assert.equal(
      (
        await request('/api/saved/invitations', c, {
          id: invitation.id,
          accept: true,
        })
      ).status,
      404,
    );
    assert.equal(
      (
        await request('/api/saved/invitations', b, {
          id: invitation.id,
          accept: true,
        })
      ).status,
      200,
    );
    assert.ok(runtime.chat.get(runtime.saved!.guest(a.id)!));
    assert.equal(
      (
        await request('/api/saved/invitations', b, {
          id: invitation.id,
          accept: true,
        })
      ).status,
      404,
    );
    assert.equal(
      (await request('/api/saved/action', a, { id: b.id, action: 'block' }))
        .status,
      200,
    );
    assert.equal(runtime.chat.get(runtime.saved!.guest(a.id)!), undefined);
    assert.equal(
      runtime.saved!.eligible(
        runtime.saved!.guest(a.id)!,
        runtime.saved!.guest(b.id)!,
      ),
      false,
    );
    assert.equal(
      (
        await request('/api/saved/report', b, {
          id: a.id,
          conversationId: room.conversationId,
          reason: 'spam',
        })
      ).status,
      200,
    );
    const [report] = await db
      .select()
      .from(s.reports)
      .where(eq(s.reports.targetIdentityId, a.id));
    assert.ok(report);
    await repo.createAdmin(
      'saved_admin',
      'strong-password-for-saved-admin',
      'administrator',
    );
    await repo.createAdmin(
      'saved_auditor',
      'strong-password-for-saved-audit',
      'auditor',
    );
    const admin = await repo.authenticateAdmin(
      'saved_admin',
      'strong-password-for-saved-admin',
    );
    const auditor = await repo.authenticateAdmin(
      'saved_auditor',
      'strong-password-for-saved-audit',
    );
    await assert.rejects(savedCase(runtime, auditor, report.id, 'messages'));
    const reviewed = await savedCase(runtime, admin, report.id, 'messages');
    assert.equal(reviewed.rows.length, 1);
    const security = await savedCase(runtime, admin, report.id, 'security');
    assert.equal(security.rows.length, 1);
    assert.match(JSON.stringify(security), /127\.0\.0\.1/);
    const audits = await db.select().from(s.auditLogs);
    assert.doesNotMatch(
      JSON.stringify(audits),
      /private saved history|127\.0\.0\.1/,
    );
    assert.equal(
      (await request('/api/saved/delete-identity', a, { confirm: true }))
        .status,
      200,
    );
    assert.equal(
      (
        await db
          .select()
          .from(s.savedCredentials)
          .where(eq(s.savedCredentials.identityId, a.id))
      ).length,
      0,
    );
    assert.equal(
      (
        await db
          .select()
          .from(s.savedConversations)
          .where(eq(s.savedConversations.first, a.id))
      ).length,
      0,
    );
    assert.equal(
      (await db.select().from(s.savedLinks).where(eq(s.savedLinks.peer, a.id)))
        .length,
      0,
    );
    assert.equal(
      (await db.select().from(s.reports).where(eq(s.reports.id, report.id)))[0]!
        .targetIdentityId,
      null,
    );
  } finally {
    for (const socket of clients) socket.disconnect();
    runtime.shutdown();
    await new Promise<void>((resolve) => sockets.close(() => resolve()));
    await persistence.close();
  }
  // A new process invalidates live credentials, but the durable cookie credential survives.
  assert.ok(survivor);
  await repo.initialize();
  const restored = await new SavedRepository(db, repo.env).identity(
    survivor.token,
    repo.policy.version,
  );
  assert.equal(restored.actor.id, survivor.id);
});

test('release preflight validates the real applied migration ledger and refuses a changed checksum', async () => {
  const status = await migrationStatus(db);
  assert.equal(status.pending.length, 0);
  const first = await db.execute<{ id: number; hash: string }>(
    sql`SELECT id,hash FROM drizzle.__drizzle_migrations ORDER BY created_at,id LIMIT 1`,
  );
  const original = first.rows[0]!;
  try {
    await db.execute(
      sql`UPDATE drizzle.__drizzle_migrations SET hash=${'0'.repeat(64)} WHERE id=${original.id}`,
    );
    await assert.rejects(migrationStatus(db), /Applied migrations differ/);
  } finally {
    await db.execute(
      sql`UPDATE drizzle.__drizzle_migrations SET hash=${original.hash} WHERE id=${original.id}`,
    );
  }
});

test('aggregate counters deduplicate retries and receipts, survive metadata deletion/restarts, and exclude private text', async () => {
  const repo = repository();
  await repo.initialize();
  const { guests, room } = await seed(repo);
  const data = {
    id: randomUUID(),
    room,
    sender: guests[0]!.id,
    sentAt: Date.now(),
    text: 'never expose this private বাংলা text',
    sequence: 1,
  };
  await repo.message(data);
  await repo.message(data);
  await repo.delivery(room.id, 1);
  await repo.delivery(room.id, 1);
  await repo.delivery(room.id, 0);
  await repo.endChat(room, room.startedAt + 12000, 'left');
  await repo.endChat(room, room.startedAt + 12000, 'left');
  const [life] = await db
    .select()
    .from(s.analyticsBuckets)
    .where(eq(s.analyticsBuckets.kind, 'lifetime'));
  assert.equal(life?.guest_sessions, 2);
  assert.equal(life?.new_sessions, 2);
  assert.equal(life?.conversations_started, 1);
  assert.equal(life?.conversations_ended, 1);
  assert.equal(life?.accepted_messages, 1);
  assert.equal(life?.delivered_messages, 1);
  assert.equal(life?.read_messages, 0);
  assert.equal(life?.successful_conversations, 1);
  assert.equal(life?.duration_seconds, 12);
  assert.equal(life?.longest_duration_seconds, 12);
  assert.equal(life?.max_conversation_messages, 1);
  assert.equal(life?.dur_under_30s, 1);
  await assert.rejects(() =>
    db
      .update(s.chatSessions)
      .set({ deliveredCount: 2 })
      .where(eq(s.chatSessions.id, room.id)),
  );
  await db.delete(s.guestSessions);
  await db.delete(s.chatSessions);
  await repo.initialize();
  const [after] = await db
    .select()
    .from(s.analyticsBuckets)
    .where(eq(s.analyticsBuckets.kind, 'lifetime'));
  assert.equal(after?.accepted_messages, 1);
  assert.equal(
    after?.observedFrom.toISOString(),
    life?.observedFrom.toISOString(),
  );
  assert.ok(!JSON.stringify(after).includes(data.text));
  assert.ok(!JSON.stringify(after).includes(guests[0]!.id));
  const count = (
    await db.execute(sql`SELECT count(*)::integer AS count FROM messages`)
  ).rows[0];
  assert.equal(count?.count, 0);
});

test('hour/day/lifetime aggregates enforce Dhaka boundaries, retention, concurrency, capacity and counter bounds', async () => {
  const at = new Date('2025-01-01T18:15:00Z');
  await db.transaction((tx) =>
    addCounts(tx, at, { visits: 1, mobile_visits: 1 }, 3),
  );
  const old = await db.select().from(s.analyticsBuckets);
  assert.equal(
    old.find((row) => row.kind === 'day')?.bucket.toISOString(),
    '2025-01-01T18:00:00.000Z',
  );
  assert.equal(
    old.find((row) => row.kind === 'hour')?.bucket.toISOString(),
    '2025-01-01T18:00:00.000Z',
  );
  await Promise.all(
    Array.from({ length: 10 }, () =>
      db.transaction((tx) =>
        addCounts(tx, new Date(), { visits: 1, desktop_visits: 1 }, 7),
      ),
    ),
  );
  await db.transaction((tx) => cleanupCounts(tx, 30));
  const [life] = await db
    .select()
    .from(s.analyticsBuckets)
    .where(eq(s.analyticsBuckets.kind, 'lifetime'));
  assert.equal(life?.visits, 11);
  assert.equal(life?.peak_concurrency, 7);
  assert.ok(
    !(await db.select().from(s.analyticsBuckets)).some(
      (row) =>
        row.kind !== 'lifetime' &&
        row.bucket < new Date(Date.now() - 31 * 86400000),
    ),
  );
  await assert.rejects(() =>
    db.transaction((tx) => addCounts(tx, new Date(), { visits: -1 })),
  );
  await assert.rejects(() =>
    db
      .insert(s.analyticsBuckets)
      .values({ kind: 'day', bucket: new Date('2026-01-01T00:00:00Z') }),
  );
  await assert.rejects(() => db.update(s.analyticsBuckets).set({ visits: -1 }));
  await db.delete(s.analyticsBuckets);
  await db.execute(
    sql`INSERT INTO analytics_buckets(kind,bucket) SELECT 'hour', '2025-01-01T00:00:00Z'::timestamptz+g*interval '1 hour' FROM generate_series(0,1199) g`,
  );
  await assert.rejects(() =>
    db
      .insert(s.analyticsBuckets)
      .values({ kind: 'lifetime', bucket: lifetimeAt }),
  );
});

test('analytics API requires staff auth, validates dates, exports aggregates and labels unavailable history honestly', async () => {
  const f = await staffFixture();
  try {
    assert.equal((await f.request('/analytics?range=today')).status, 401);
    const admin = await f.login();
    for (const path of [
      '?range=custom&start=2026-02-30&end=2026-03-01',
      '?range=custom&start=2099-01-01&end=2099-01-02',
      '?range=today&recipient=secret',
      '?range=custom&start=2026-02-02&end=2026-01-01',
    ])
      assert.equal(
        (await f.request('/analytics' + path, undefined, admin.cookie)).status,
        400,
        path,
      );
    await f.repo.count({
      visits: 4,
      mobile_visits: 3,
      desktop_visits: 1,
      os_android: 3,
      os_windows: 1,
      browser_facebook: 1,
      browser_messenger: 1,
      browser_chrome: 2,
      screen_small: 2,
      screen_desktop: 2,
      mode_pwa: 1,
      mode_browser: 3,
      geo_domestic_visits: 3,
      geo_international_visits: 1,
      geo_domestic_conversations: 1,
      accepted_messages: 5,
      delivered_messages: 2,
      duration_seconds: 390,
      duration_samples: 2,
      dur_1_5m: 1,
      dur_5_15m: 1,
    });
    await db.transaction((tx) =>
      addCounts(
        tx,
        new Date(),
        {},
        { longestDurationSeconds: 320, maxConversationMessages: 14 },
      ),
    );
    await db.transaction((tx) =>
      addGeoCounts(tx, new Date(), [
        {
          dimension: 'country',
          countryCode: 'BD',
          label: 'Bangladesh',
          visits: 3,
          conversations: 1,
        },
        {
          dimension: 'bd_district',
          countryCode: 'BD',
          label: 'Netrokona',
          visits: 2,
          conversations: 1,
        },
        {
          dimension: 'bd_district',
          countryCode: 'BD',
          label: 'Uncertain / Unresolved',
          visits: 1,
          conversations: 0,
        },
        {
          dimension: 'country',
          countryCode: 'US',
          label: 'United States',
          visits: 1,
          conversations: 0,
        },
      ]),
    );
    await assert.rejects(() =>
      db.transaction((tx) =>
        addGeoCounts(tx, new Date(), [
          {
            dimension: 'country',
            countryCode: 'INVALID',
            label: 'Bad',
            visits: 1,
            conversations: 0,
          },
        ]),
      ),
    );
    const auditor = await f.login('auditor');
    const response = await f.request(
      '/analytics?range=today',
      undefined,
      auditor.cookie,
    );
    assert.equal(response.status, 200);
    assert.match(response.headers.get('cache-control') ?? '', /no-store/);
    const data = await response.json();
    assert.equal(data.timezone, 'Asia/Dhaka');
    assert.equal(data.totals.counts.visits, 4);
    assert.equal(data.periods.lifetime.counts.accepted_messages, 5);
    assert.equal(data.conversations.longestByPeriod.today, 320);
    assert.equal(data.conversations.longestByPeriod.lifetime, 320);
    assert.equal(data.conversations.maxMessages, 14);
    assert.equal(data.conversations.medianMethod, 'histogram');
    assert.ok(data.conversations.medianSeconds >= 60);
    assert.equal(data.geography.split.domesticVisits, 3);
    assert.equal(data.geography.split.internationalVisits, 1);
    assert.equal(data.geography.bdDistricts[0].label, 'Netrokona');
    assert.equal(
      data.geography.bdDistricts.find(
        (d: { label: string }) => d.label === 'Uncertain / Unresolved',
      )?.uncertain,
      true,
    );
    assert.equal(
      data.devices.browsers.find((b: { key: string }) => b.key === 'messenger')
        ?.count,
      1,
    );
    assert.equal(
      data.devices.modes.find((m: { key: string }) => m.key === 'pwa')?.count,
      1,
    );
    assert.equal(data.capabilities.read, false);
    assert.equal(data.capabilities.returning, false);
    assert.equal(data.coverage.complete, false);
    assert.equal(data.server.writesAvailable, true);
    const unavailable = await dashboard(
      f.runtime,
      dashboardQuery.parse({
        range: 'custom',
        start: '2020-01-01',
        end: '2020-01-02',
      }),
    );
    assert.equal(unavailable.totals.counts, null);
    assert.deepEqual(unavailable.series, []);
    const csv = await f.request(
      '/analytics?range=all&format=csv',
      undefined,
      auditor.cookie,
    );
    assert.equal(csv.status, 200);
    assert.match(csv.headers.get('content-type') ?? '', /text\/csv/);
    const text = await csv.text();
    assert.match(text, /accepted_messages/);
    assert.ok(!text.includes(admin.cookie));
    assert.equal(
      analyticsCsv(data),
      await (
        await f.request(
          '/analytics?range=today&format=csv',
          undefined,
          auditor.cookie,
        )
      ).text(),
    );
    const today = midnight(dayAt(Date.now()));
    await db.execute(
      sql`UPDATE analytics_buckets SET observed_from=${new Date(today.getTime() - 86400000)} WHERE kind='lifetime'`,
    );
    const full = await dashboard(
      f.runtime,
      dashboardQuery.parse({ range: 'today' }),
    );
    assert.equal(full.coverage.complete, true);
    f.runtime.count({ match_attempts: 1 });
    f.runtime.count({ failed_matches: 1 });
    f.runtime.shutdown();
    await f.persistence.close();
    const [life] = await db
      .select()
      .from(s.analyticsBuckets)
      .where(eq(s.analyticsBuckets.kind, 'lifetime'));
    assert.equal(life?.match_attempts, 1);
    assert.equal(life?.failed_matches, 1);
  } finally {
    await f.close();
  }
});

test('persistent analytics survive restarts, redeployments and expired guest/chat metadata cleanup', async () => {
  const env = parseEnv({
    NODE_ENV: 'test',
    ADMIN_REQUIRE_TOTP: 'false',
    DATABASE_URL: url,
  });
  const repo1 = new Repository(db, env);
  const persistence1 = new Persistence(repo1, () => {});
  await persistence1.start();
  await repo1.createAdmin(
    'deploy_admin',
    'strong-password-for-deploy-check',
    'administrator',
  );
  const runtime1 = new Runtime(env, () => {}, Date.now, persistence1);
  // Buffer visits, device/OS/browser/screen/PWA counts and geo counts before shutdown.
  runtime1.count({
    visits: 5,
    mobile_visits: 3,
    desktop_visits: 2,
    os_android: 3,
    os_windows: 2,
    browser_chrome: 3,
    browser_facebook: 1,
    browser_messenger: 1,
    screen_small: 3,
    screen_desktop: 2,
    mode_pwa: 2,
    mode_browser: 3,
  });
  runtime1.countGeo(
    {
      scope: 'domestic',
      countryCode: 'BD',
      country: 'Bangladesh',
      region: 'Mymensingh Division',
      city: 'Netrokona',
      district: 'Netrokona',
    },
    'visits',
  );
  runtime1.countGeo(
    {
      scope: 'international',
      countryCode: 'US',
      country: 'United States',
      region: 'California',
      city: 'San Jose',
      district: null,
    },
    'visits',
  );
  const { guests, room } = await seed(repo1);
  await repo1.touchGuest(guests[0]!.id, 9);
  await repo1.message({
    id: randomUUID(),
    room,
    sender: guests[0]!.id,
    sentAt: room.startedAt + 5000,
    text: 'hello',
    sequence: 1,
  });
  await repo1.delivery(room.id, 1);
  await repo1.endChat(room, room.startedAt + 245000, 'left');

  // Create a second active conversation left open when the dyno restarts.
  const openRoom = {
    id: randomUUID(),
    members: [guests[0]!.id, guests[1]!.id] as const,
    startedAt: Date.now() - 120000,
  };
  await repo1.startChat(openRoom, false);
  await repo1.message({
    id: randomUUID(),
    room: openRoom,
    sender: guests[1]!.id,
    sentAt: openRoom.startedAt + 90000,
    text: 'still active at deploy',
    sequence: 1,
  });

  // Orderly shutdown flushes buffered counts and geo aggregates before closing.
  runtime1.shutdown();
  await persistence1.close();

  // Simulate metadata expiry before redeployment cleanup runs (preserving chat_times/guest_times invariants).
  await db.execute(
    sql`UPDATE chat_sessions SET started_at=started_at-interval '8 days',ended_at=ended_at-interval '8 days',last_activity_at=last_activity_at-interval '8 days',retained_until=now()-interval '1 hour' WHERE ended_at IS NOT NULL`,
  );

  // Boot a fresh runtime (simulating a new Heroku deployment / dyno restart).
  const repo2 = new Repository(db, env);
  const persistence2 = new Persistence(repo2, () => {});
  await persistence2.start();
  const runtime2 = new Runtime(env, () => {}, Date.now, persistence2);

  // Expire remaining metadata and run cleanup again.
  await db.execute(
    sql`UPDATE chat_sessions SET started_at=started_at-interval '8 days',ended_at=ended_at-interval '8 days',last_activity_at=last_activity_at-interval '8 days',retained_until=now()-interval '1 hour'`,
  );
  await db.execute(
    sql`UPDATE guest_sessions SET created_at=created_at-interval '8 days',expires_at=expires_at-interval '8 days',absolute_expires_at=absolute_expires_at-interval '8 days',retained_until=now()-interval '1 hour'`,
  );
  await repo2.cleanup();
  assert.equal((await db.select().from(s.guestSessions)).length, 0);
  assert.equal((await db.select().from(s.chatSessions)).length, 0);

  // Boot a third instance to ensure interrupted-chat accounting never double counts.
  const repo3 = new Repository(db, env);
  await repo3.initialize();

  const todayData = await dashboard(
    runtime2,
    dashboardQuery.parse({ range: 'today' }),
  );
  const allData = await dashboard(
    runtime2,
    dashboardQuery.parse({ range: 'all' }),
  );
  assert.equal(todayData.totals.counts?.visits, 5);
  assert.equal(allData.totals.counts?.visits, 5);
  assert.equal(allData.periods.week.counts?.visits, 5);
  assert.equal(allData.periods.month.counts?.visits, 5);
  assert.equal(allData.totals.counts?.guest_sessions, 2);
  assert.equal(allData.totals.counts?.conversations_started, 2);
  assert.equal(allData.totals.counts?.conversations_ended, 2);
  assert.equal(allData.totals.counts?.accepted_messages, 2);
  assert.equal(allData.totals.counts?.delivered_messages, 1);
  assert.equal(allData.totals.counts?.duration_seconds, 245 + 90);
  assert.equal(allData.conversations.longestByPeriod.lifetime, 245);
  assert.equal(allData.conversations.longestByPeriod.today, 245);
  assert.equal(allData.totals.peak, 9);
  assert.equal(allData.live.allTimePeakConcurrency, 9);
  assert.equal(allData.geography.split?.domesticVisits, 1);
  assert.equal(allData.geography.split?.internationalVisits, 1);
  assert.equal(allData.geography.bdDistricts[0]?.label, 'Netrokona');
  assert.equal(
    allData.devices.browsers.find((b) => b.key === 'facebook')?.count,
    1,
  );
  assert.equal(
    allData.devices.browsers.find((b) => b.key === 'messenger')?.count,
    1,
  );
  assert.equal(allData.devices.modes.find((m) => m.key === 'pwa')?.count, 2);
  // Existing admin account survived restarts and cleanup.
  assert.equal((await db.select().from(s.admins)).length, 1);

  runtime2.shutdown();
  await persistence2.close();
});

test('historical recovery backfills retained database records once without duplicate counting or inventing missing data', async () => {
  const env = parseEnv({
    NODE_ENV: 'test',
    ADMIN_REQUIRE_TOTP: 'false',
    DATABASE_URL: url,
  });
  const now = Date.now();
  const yesterdayDay = new Date(now - 86400000).toISOString().slice(0, 10);
  const threeDaysAgoDay = new Date(now - 3 * 86400000)
    .toISOString()
    .slice(0, 10);
  const yesterdayMid = new Date(yesterdayDay + 'T12:00:00Z');
  const retainedUntil = new Date(now + 5 * 86400000);

  // Seed historical retained tables as if upgrading from a pre-analytics_buckets deployment.
  await db.insert(s.dailyAnalytics).values([
    {
      day: threeDaysAgoDay,
      activeGuestCount: 10,
      peakConcurrency: 6,
      guestCount: 14,
      chatCount: 5,
      messageCount: 40,
      reportCount: 1,
      durationSeconds: 900,
    },
    {
      day: yesterdayDay,
      activeGuestCount: 12,
      peakConcurrency: 11,
      guestCount: 20,
      chatCount: 8,
      messageCount: 75,
      reportCount: 2,
      durationSeconds: 1500,
    },
  ]);
  const g1 = randomUUID(),
    g2 = randomUUID(),
    c1 = randomUUID();
  await db.insert(s.guestSessions).values([
    {
      id: g1,
      createdAt: yesterdayMid,
      expiresAt: new Date(yesterdayMid.getTime() + 1800000),
      absoluteExpiresAt: new Date(yesterdayMid.getTime() + 86400000),
      retainedUntil,
      policyVersion: 'legacy',
      lastActiveAt: yesterdayMid,
    },
    {
      id: g2,
      createdAt: yesterdayMid,
      expiresAt: new Date(yesterdayMid.getTime() + 1800000),
      absoluteExpiresAt: new Date(yesterdayMid.getTime() + 86400000),
      retainedUntil,
      policyVersion: 'legacy',
      lastActiveAt: yesterdayMid,
    },
  ]);
  await db.insert(s.chatSessions).values({
    id: c1,
    firstGuestId: g1,
    secondGuestId: g2,
    startedAt: yesterdayMid,
    endedAt: new Date(yesterdayMid.getTime() + 640000),
    lastActivityAt: new Date(yesterdayMid.getTime() + 640000),
    durationSeconds: 640,
    messageCount: 23,
    deliveredCount: 19,
    endReason: 'left',
    retentionMode: 'disabled',
    policyVersion: 'legacy',
    retainedUntil,
  });
  await db.insert(s.reports).values({
    chatSessionId: c1,
    reporterGuestId: g1,
    targetGuestId: g2,
    reason: 'spam',
    status: 'resolved',
    decision: 'warned',
    decidedAt: new Date(yesterdayMid.getTime() + 700000),
    createdAt: yesterdayMid,
    expiresAt: retainedUntil,
  });
  await db.insert(s.bans).values({
    guestSessionId: g2,
    reason: 'spam',
    createdAt: yesterdayMid,
    expiresAt: retainedUntil,
  });

  const repo = new Repository(db, env);
  await repo.initialize();

  // Repeat initialize() twice more to simulate repeated restarts/deployments.
  await repo.initialize();
  await repo.initialize();

  const [life] = await db
    .select()
    .from(s.analyticsBuckets)
    .where(eq(s.analyticsBuckets.kind, 'lifetime'));
  assert.equal(life?.guest_sessions, 34);
  assert.equal(life?.conversations_started, 13);
  assert.equal(life?.conversations_ended, 1);
  assert.equal(life?.accepted_messages, 115);
  assert.equal(life?.delivered_messages, 19);
  assert.equal(life?.reports, 3);
  assert.equal(life?.resolved_reports, 1);
  assert.equal(life?.restrictions, 1);
  assert.equal(life?.duration_seconds, 2400);
  assert.equal(life?.longest_duration_seconds, 640);
  assert.equal(life?.max_conversation_messages, 23);
  assert.equal(life?.peak_concurrency, 11);
  // Never invent unrecorded visit, device or geo counts from legacy rows.
  assert.equal(life?.visits, 0);
  assert.equal(life?.mobile_visits, 0);
  assert.equal(life?.geo_domestic_visits, 0);
  // Retained source tables were never truncated or deleted.
  assert.equal((await db.select().from(s.dailyAnalytics)).length, 2);

  const persistence = new Persistence(repo, () => {});
  const runtime = new Runtime(env, () => {}, Date.now, persistence);
  const weekView = await dashboard(
    runtime,
    dashboardQuery.parse({ range: '7days' }),
  );
  assert.equal(weekView.totals.counts?.accepted_messages, 115);
  assert.equal(weekView.conversations.longestDurationSeconds, 640);
  assert.equal(weekView.totals.peak, 11);
  runtime.shutdown();
  await persistence.close();
});
