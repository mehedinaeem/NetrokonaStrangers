import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { KeywordClassifier } from '../server/src/modules/moderation/classifier.js';
import { Moderation } from '../server/src/modules/moderation/service.js';
import { REPORT_REASONS, reportRequestSchema } from '../shared/src/index.js';
import { fixture, ack, event } from './helpers.js';
test('bounded multilingual rules cover clear abuse, simple obfuscation and spam without substring matching', () => {
  const classifier = new KeywordClassifier();
  for (const text of [
    'fuck you',
    'FＵＣＫ',
    'fu\u200bck',
    'বোকাচোদা',
    'madarchod',
    'm@darch0d',
    'toke mere felbo',
    'তোকে মেরে ফেলবো',
  ])
    assert.equal(classifier.classify(text).action, 'block', text);
  for (const text of [
    'হ্যালো, কেমন আছো?',
    'campus e cha khabo?',
    'Scunthorpe has a campus',
    'বাংলা বই ☕',
    'classical music',
  ])
    assert.equal(classifier.classify(text).action, 'allow', text);
  assert.equal(
    classifier.classify('https://a https://b https://c https://d').label,
    'spam',
  );
  assert.equal(classifier.classify('offer '.repeat(12)).label, 'spam');
  assert.equal(classifier.classify('a'.repeat(40)).label, 'spam');
});
test('message fingerprints, rejected retry idempotency, finite restrictions and classifier extension', () => {
  let now = 1000000;
  const service = new Moderation(() => now);
  let restrictions = 0;
  service.onRestriction = () => restrictions++;
  service.inspect('a', 'one', 'private benign repeated text');
  service.inspect('a', 'two', 'private benign repeated text');
  assert.throws(
    () => service.inspect('a', 'three', 'private benign repeated text'),
    /MESSAGE_REPEATED/,
  );
  for (let i = 0; i < 10; i++)
    assert.throws(
      () => service.inspect('a', 'three', 'private benign repeated text'),
      /MESSAGE_REPEATED/,
    );
  assert.equal(restrictions, 0);
  assert.throws(
    () => service.inspect('a', 'three', 'changed'),
    /DUPLICATE_CONFLICT/,
  );
  assert.throws(
    () => service.inspect('a', 'four', 'private benign repeated text'),
    /MESSAGE_REPEATED/,
  );
  assert.throws(
    () => service.inspect('a', 'five', 'private benign repeated text'),
    /MESSAGE_REPEATED/,
  );
  assert.equal(restrictions, 1);
  assert.equal(service.canMatch('a', 'b'), false);
  assert.throws(() => service.matchAction('a'), /TEMPORARILY_RESTRICTED/);
  assert.ok(!JSON.stringify(service).includes('private benign repeated text'));
  now += 600001;
  service.inspect('a', 'fresh', 'A fresh hello');
  assert.equal(service.canMatch('a', 'b'), true);
  const custom = new Moderation(() => now, undefined, [
    {
      version: 'test-provider',
      classify: () => ({ action: 'block', label: 'language' }),
    },
  ]);
  assert.throws(
    () => custom.inspect('x', 'id', 'a custom classified string'),
    /CONTENT_BLOCKED/,
  );
});
test('matchmaking churn, bounded attempts, report duplication and blocks are server state', () => {
  let now = 1000000;
  const service = new Moderation(() => now, {
    strikeLimit: 3,
    restrictionMs: 60000,
    matchActions: 4,
  });
  for (let i = 0; i < 4; i++) service.matchAction('a');
  for (let i = 0; i < 3; i++) {
    assert.throws(() => service.matchAction('a'), /RATE_LIMITED/);
    now += 1001;
  }
  assert.ok(service.restricted('a'));
  const undo = service.beginReport('b', 'c', 'room', 'spam');
  assert.throws(
    () => service.beginReport('b', 'c', 'room', 'spam'),
    /ALREADY_REPORTED/,
  );
  undo();
  service.beginReport('b', 'c', 'room', 'spam');
  assert.equal(
    service.restricted('c'),
    undefined,
    'accusations do not automatically punish their target',
  );
  service.block('b', 'c');
  service.block('b', 'c');
  assert.equal(service.canMatch('b', 'c'), false);
  assert.equal(service.canMatch('c', 'b'), false);
  service.remove('b');
  assert.equal(service.canMatch('b', 'c'), true);
  const bounded = new Moderation(() => now);
  for (let i = 0; i < 128; i++) bounded.inspect('x', String(i), 'unique ' + i);
  assert.throws(
    () => bounded.inspect('x', 'overflow', 'another'),
    /RATE_LIMITED/,
  );
});
test('all categories validate, but guest severity, recipient injection and unconsented content are rejected', () => {
  for (const reason of REPORT_REASONS)
    assert.equal(reportRequestSchema.safeParse({ reason }).success, true);
  for (const payload of [
    { reason: 'spam', severity: 'critical' },
    { reason: 'spam', targetId: randomUUID() },
    { reason: 'spam', details: 'private context' },
    { reason: 'spam', evidence: 'excerpt' },
  ])
    assert.equal(reportRequestSchema.safeParse(payload).success, false);
  assert.equal(
    reportRequestSchema.safeParse({
      reason: 'other',
      details: 'context',
      detailsConsent: true,
      evidence: 'excerpt',
      evidenceConsent: true,
    }).success,
    true,
  );
  assert.equal(
    reportRequestSchema.safeParse({
      reason: 'spam',
      details: 'x'.repeat(1001),
      detailsConsent: true,
    }).success,
    false,
  );
});
test('raw socket clients cannot bypass filtering or restrictions; leave, report and block remain usable', async () => {
  const app = await fixture();
  try {
    const first = await app.connect(await app.guest()),
      second = await app.connect(await app.guest());
    const matched = event<{ conversationId: string }>(
      first,
      'matchmaking:matched',
    );
    await ack(first, 'matchmaking:join', {});
    await ack(second, 'matchmaking:join', {});
    const room = await matched;
    let delivered = 0;
    second.on('chat:message', () => delivered++);
    for (const text of ['madarchod', 'বোকাচোদা', 'fuck you'])
      assert.equal(
        (
          await ack(first, 'chat:message', {
            conversationId: room.conversationId,
            clientMessageId: randomUUID(),
            text,
          })
        ).code,
        'CONTENT_BLOCKED',
      );
    assert.equal(delivered, 0);
    assert.equal(
      (await ack(first, 'matchmaking:join', {})).code,
      'TEMPORARILY_RESTRICTED',
    );
    assert.equal(
      (
        await ack(first, 'chat:message', {
          conversationId: room.conversationId,
          clientMessageId: randomUUID(),
          text: 'hello',
        })
      ).code,
      'TEMPORARILY_RESTRICTED',
    );
    assert.equal(
      (
        await ack(first, 'moderation:report', {
          reason: 'other',
          conversationId: room.conversationId,
        })
      ).ok,
      true,
    );
    assert.equal(
      (
        await ack(first, 'moderation:block', {
          conversationId: room.conversationId,
        })
      ).ok,
      true,
    );
    app.advance(600001);
    app.runtime.sweep();
  } finally {
    await app.close();
  }
});
test('cookie-authenticated emergency HTTP exit ends only the guarded pair and permits a bounded last-partner report', async () => {
  const app = await fixture({
    SESSION_IDLE_SECONDS: '600',
    SESSION_ABSOLUTE_SECONDS: '1200',
  });
  try {
    const cookie = await app.guest();
    const first = await app.connect(cookie),
      second = await app.connect(await app.guest());
    const matched = event<{ conversationId: string }>(
      first,
      'matchmaking:matched',
    );
    await ack(first, 'matchmaking:join', {});
    await ack(second, 'matchmaking:join', {});
    const room = await matched;
    assert.equal(
      (
        await app.request(
          '/api/guest/end',
          {
            method: 'POST',
            body: JSON.stringify({ conversationId: randomUUID() }),
          },
          cookie,
        )
      ).status,
      200,
    );
    assert.equal(app.runtime.adminSnapshot().activeConversations, 1);
    assert.equal(
      (
        await app.request('/api/guest/end', {
          method: 'POST',
          body: JSON.stringify({ conversationId: room.conversationId }),
        })
      ).status,
      401,
    );
    const left = event(second, 'chat:partner-left');
    assert.equal(
      (
        await app.request(
          '/api/guest/end',
          {
            method: 'POST',
            body: JSON.stringify({ conversationId: room.conversationId }),
          },
          cookie,
        )
      ).status,
      200,
    );
    await left;
    assert.equal(app.runtime.adminSnapshot().activeConversations, 0);
    assert.equal(
      (
        await ack(first, 'moderation:report', {
          reason: 'threats',
          conversationId: randomUUID(),
        })
      ).code,
      'NOT_MATCHED',
    );
    assert.equal(
      (
        await ack(first, 'moderation:report', {
          reason: 'threats',
          conversationId: room.conversationId,
        })
      ).ok,
      true,
    );
    assert.equal(
      (
        await ack(first, 'moderation:report', {
          reason: 'spam',
          conversationId: room.conversationId,
        })
      ).code,
      'ALREADY_REPORTED',
    );
    app.advance(300001);
    assert.equal(
      (
        await ack(first, 'moderation:block', {
          conversationId: room.conversationId,
        })
      ).code,
      'NOT_MATCHED',
    );
  } finally {
    await app.close();
  }
});

test('exhausting block capacity still ends contact immediately rather than keeping an uncomfortable pair connected', async () => {
  const app = await fixture();
  try {
    const cookie = await app.guest(),
      first = await app.connect(cookie),
      second = await app.connect(await app.guest());
    const matched = event<{ conversationId: string }>(
      first,
      'matchmaking:matched',
    );
    await ack(first, 'matchmaking:join', {});
    await ack(second, 'matchmaking:join', {});
    const room = await matched;
    const id = app.runtime.sessions.fromCookie(cookie).id;
    for (let i = 0; i < 100; i++)
      app.runtime.moderation.block(id, 'capacity-test-' + i);
    assert.equal(
      (
        await ack(first, 'moderation:block', {
          conversationId: room.conversationId,
        })
      ).code,
      'RATE_LIMITED',
    );
    assert.equal(app.runtime.adminSnapshot().activeConversations, 0);
  } finally {
    await app.close();
  }
});
