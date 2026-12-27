import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseEnv } from '../server/src/config/env.js';
import { retentionPolicy } from '../server/src/db/policy.js';
import { retentionPolicySchema } from '../shared/src/index.js';
test('default content storage is disabled and notices contain no encryption keys or credentials', () => {
  const policy = retentionPolicy(parseEnv({}));
  retentionPolicySchema.parse(policy);
  assert.equal(policy.contentRetention, 'disabled');
  assert.equal(policy.retentionHours, 0);
  assert.match(policy.noticeEn, /not stored/);
  const env = parseEnv({
    DATABASE_URL: 'postgresql://localhost/example',
    MESSAGE_RETENTION_MODE: 'moderation',
    MODERATION_CONTENT_RETENTION_HOURS: '12',
    RETENTION_OPERATOR_ACK: 'true',
    RETENTION_ENCRYPTION_KEY: 'ab'.repeat(32),
  });
  const enabled = retentionPolicy(env);
  assert.equal(enabled.retentionHours, 12);
  assert.notEqual(enabled.version, policy.version);
  assert.match(enabled.noticeEn, /12 hours/);
  assert.ok(!JSON.stringify(enabled).includes(env.RETENTION_ENCRYPTION_KEY!));
});
test('retention refuses indefinite windows, missing operator acknowledgment, and unavailable encryption/database configuration', () => {
  for (const input of [
    { MESSAGE_RETENTION_MODE: 'forever' },
    { MESSAGE_RETENTION_MODE: 'moderation' },
    { MODERATION_CONTENT_RETENTION_HOURS: '0' },
    { MODERATION_CONTENT_RETENTION_HOURS: '73' },
    { REPORT_RETENTION_DAYS: '0' },
    { GUEST_METADATA_RETENTION_DAYS: '31' },
    { DB_POOL_MAX: '6' },
  ])
    assert.throws(() => parseEnv(input));
});

test('both languages disclose configured retention, reporting and anonymity limits in every storage mode', () => {
  const base = {
    DATABASE_URL: 'postgresql://localhost/example',
    REPORT_RETENTION_DAYS: '9',
    GUEST_METADATA_RETENTION_DAYS: '3',
    CHAT_METADATA_RETENTION_DAYS: '4',
  };
  const moderation = {
    MESSAGE_RETENTION_MODE: 'moderation',
    MODERATION_CONTENT_RETENTION_HOURS: '12',
    RETENTION_OPERATOR_ACK: 'true',
    RETENTION_ENCRYPTION_KEY: 'ab'.repeat(32),
  };
  const saved = {
    SAVED_STRANGERS_ENABLED: 'true',
    SAVED_ENCRYPTION_KEY: 'cd'.repeat(32),
    SAVED_HISTORY_DAYS: '2',
    SAVED_IDENTITY_DAYS: '20',
    SAVED_SECURITY_DAYS: '3',
  };
  const policies = [
    base,
    { ...base, ...moderation },
    { ...base, ...saved },
    { ...base, ...saved, ...moderation },
  ].map((input) => retentionPolicy(parseEnv(input)));
  for (const [index, policy] of policies.entries()) {
    retentionPolicySchema.parse(policy);
    assert.match(policy.noticeEn, /consent.*report.*9 days/);
    assert.match(policy.noticeBn, /সম্মতি.*রিপোর্ট.*9 দিন/);
    assert.match(
      policy.noticeEn,
      /not absolute anonymity or end-to-end encryption/,
    );
    assert.match(policy.noticeBn, /সম্পূর্ণ অজ্ঞাত.*এন্ড-টু-এন্ড/);
    assert.match(
      policy.noticeEn,
      /approximate IP-derived country, region, city and Bangladesh district counts.*without storing raw IP addresses or GPS coordinates/,
    );
    assert.match(
      policy.noticeEn,
      /coarse device, OS, browser, screen-size and PWA-mode categories without device fingerprinting/,
    );
    assert.match(policy.noticeBn, /আনুমানিক দেশ, অঞ্চল, শহর ও বাংলাদেশের জেলার/);
    assert.match(policy.noticeBn, /ফিঙ্গারপ্রিন্টিং ছাড়া/);
    if (index >= 2) {
      assert.match(
        policy.noticeEn,
        /encrypted storage of message text.*2 days/,
      );
      assert.match(policy.noticeBn, /বার্তার লেখা.*2 দিন এনক্রিপ্ট/);
      assert.match(policy.noticeEn, /20 days.*losing the cookie loses access/);
      assert.match(policy.noticeBn, /20 দিন.*কুকি হারালে/);
      assert.match(policy.noticeEn, /security logs.*3 days/);
      assert.match(policy.noticeBn, /3 দিন.*নিরাপত্তা লগ/);
      assert.match(policy.noticeEn, /open report, authorization and an audit/);
    } else if (index === 1) {
      assert.match(policy.noticeEn, /moderation.*12 hours/);
      assert.match(policy.noticeBn, /মডারেশনের.*12 ঘণ্টা/);
    } else {
      assert.match(policy.noticeEn, /Ordinary conversation text is not stored/);
      assert.match(policy.noticeBn, /সাধারণ কথোপকথনের লেখা সংরক্ষণ করা হয় না/);
    }
    if (index < 2) {
      assert.match(policy.noticeEn, /metadata.*3\/4 days/);
      assert.match(policy.noticeBn, /মেটাডেটা.*3\/4 দিন/);
    }
    assert.ok(!JSON.stringify(policy).includes('ab'.repeat(32)));
    assert.ok(!JSON.stringify(policy).includes('cd'.repeat(32)));
  }
  assert.equal(new Set(policies.map((p) => p.version)).size, policies.length);
});
