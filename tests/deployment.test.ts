import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  migrationManifest,
  pendingMigrations,
} from '../server/src/db/migration-status.js';
test('release migration checks accept only the exact applied prefix and reject altered or future database history', () => {
  const expected = [
    { hash: 'first', timestamp: 100 },
    { hash: 'second', timestamp: 200 },
  ];
  assert.deepEqual(pendingMigrations(expected, []), expected);
  assert.deepEqual(
    pendingMigrations(expected, [{ hash: 'first', created_at: '100' }]),
    [expected[1]],
  );
  assert.deepEqual(
    pendingMigrations(expected, [
      { hash: 'first', created_at: 100 },
      { hash: 'second', created_at: 200 },
    ]),
    [],
  );
  assert.throws(() =>
    pendingMigrations(expected, [{ hash: 'altered', created_at: 100 }]),
  );
  assert.throws(() =>
    pendingMigrations(expected, [{ hash: 'first', created_at: 101 }]),
  );
  assert.throws(() =>
    pendingMigrations([], [{ hash: 'first', created_at: 100 }]),
  );
});
test('migration approvals change when SQL or journal ordering changes and invalid order fails closed', () => {
  const folder = mkdtempSync(join(tmpdir(), 'netrokona-migrations-'));
  try {
    mkdirSync(join(folder, 'meta'));
    const writeJournal = (times: number[]) =>
      writeFileSync(
        join(folder, 'meta/_journal.json'),
        JSON.stringify({
          entries: times.map((when, idx) => ({
            when,
            idx,
            tag: `000${idx}`,
            breakpoints: true,
          })),
        }),
      );
    writeJournal([100]);
    writeFileSync(join(folder, '0000.sql'), 'SELECT 1;\n');
    const first = migrationManifest(folder).digest;
    assert.equal(migrationManifest(folder).digest, first);
    writeFileSync(join(folder, '0000.sql'), 'SELECT 2;\n');
    assert.notEqual(migrationManifest(folder).digest, first);
    writeJournal([100, 50]);
    writeFileSync(join(folder, '0001.sql'), 'SELECT 3;\n');
    assert.throws(() => migrationManifest(folder));
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test('deployment cannot run outside the protected GitHub main workflow and does not print credentials', async () => {
  const { execFile } = await import('node:child_process');
  const { promisify } = await import('node:util');
  const run = promisify(execFile);
  const secret = 'test-only-never-a-real-token';
  try {
    await run(process.execPath, ['scripts/heroku-deploy.mjs'], {
      env: {
        PATH: process.env.PATH,
        GITHUB_ACTIONS: 'false',
        HEROKU_API_KEY: secret,
      },
    });
    assert.fail('unguarded deployment must not succeed');
  } catch (error) {
    const result = error as { stdout?: string; stderr?: string; code?: number };
    assert.equal(result.code, 1);
    assert.match(
      result.stderr ?? '',
      /restricted to the verified main-branch workflow/,
    );
    assert.ok(
      !((result.stdout ?? '') + (result.stderr ?? '')).includes(secret),
    );
  }
});

test('local CI gate refuses missing or nonlocal databases before running checks and never prints credentials', async () => {
  const { execFile } = await import('node:child_process');
  const { promisify } = await import('node:util');
  const run = promisify(execFile);
  const secret = 'local-gate-secret-fixture';
  for (const url of [
    '',
    `postgresql://operator:${secret}@production.example/nazrul_integration`,
    `postgresql://operator:${secret}@localhost/production`,
  ]) {
    try {
      await run(process.execPath, ['scripts/check-ci.mjs'], {
        env: { PATH: process.env.PATH, TEST_DATABASE_URL: url },
      });
      assert.fail(
        'an unsafe or missing local test database must block the gate',
      );
    } catch (error) {
      const result = error as {
        stdout?: string;
        stderr?: string;
        code?: number;
      };
      assert.equal(result.code, 1);
      assert.match(result.stderr ?? '', /TEST_DATABASE_URL/);
      assert.ok(
        !((result.stdout ?? '') + (result.stderr ?? '')).includes(secret),
      );
      assert.ok(!(result.stdout ?? '').includes('Checking:'));
    }
  }
});
