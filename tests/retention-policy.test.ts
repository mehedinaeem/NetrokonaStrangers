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
  assert.match(policy.noticeBn, /সংরক্ষণ করা হয় না/);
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
  assert.match(enabled.noticeEn, /encrypted/);
  assert.match(enabled.noticeBn, /এনক্রিপ্ট/);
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
