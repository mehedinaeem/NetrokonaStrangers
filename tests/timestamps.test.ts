import { test } from 'node:test';
import assert from 'node:assert/strict';
import { databaseDate, databaseIso } from '../server/src/db/timestamps.js';
import {
  SavedRepository,
  type SavedTx,
} from '../server/src/modules/saved/repository.js';
import type { Database } from '../server/src/db/client.js';
import { parseEnv } from '../server/src/config/env.js';
test('database timestamps preserve their instant for PostgreSQL strings and Date objects', () => {
  const utc = '2026-12-25T04:00:00.000Z';
  assert.equal(databaseIso('2026-12-25 04:00:00+00'), utc);
  assert.equal(databaseIso('2026-12-25T10:00:00+06:00'), utc);
  assert.equal(databaseIso(new Date(utc)), utc);
  assert.equal(databaseIso(null), null);
  assert.throws(() => databaseDate('invalid'));
  assert.throws(() => databaseDate(new Date(NaN)));
});
test('returning credential authentication normalizes raw driver timestamps before session expiry checks', async () => {
  const expires = '2027-01-24 04:00:00+00';
  const repo = new SavedRepository(
    {} as Database,
    parseEnv({ NODE_ENV: 'test' }),
  );
  const tx = {
    execute: async () => ({
      rows: [
        {
          id: 'identity',
          device_id: 'device',
          expires_at: expires,
          policy_version: 'version',
        },
      ],
    }),
  } as unknown as SavedTx;
  const actor = await repo.authenticate(tx, 'test-cookie-value');
  assert.ok(actor.expires_at instanceof Date);
  assert.equal(actor.expires_at.toISOString(), '2027-01-24T04:00:00.000Z');
  assert.equal(actor.expires_at.getTime(), Date.parse(expires));
});
