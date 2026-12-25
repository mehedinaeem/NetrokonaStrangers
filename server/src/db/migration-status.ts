import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { readMigrationFiles } from 'drizzle-orm/migrator';
import { sql } from 'drizzle-orm';
import type { Database } from './client.js';
export function migrationManifest(folder = resolve('server/drizzle')) {
  const migrations = readMigrationFiles({ migrationsFolder: folder }).map(
    (m) => ({
      hash: m.hash,
      timestamp: m.folderMillis,
    }),
  );
  if (
    !migrations.length ||
    migrations.some(
      (m, i) =>
        !Number.isSafeInteger(m.timestamp) ||
        (i > 0 && m.timestamp <= migrations[i - 1]!.timestamp),
    )
  )
    throw new Error(
      'Migration journal must contain strictly increasing timestamps',
    );
  return {
    migrations,
    digest: createHash('sha256')
      .update(JSON.stringify(migrations))
      .digest('hex'),
  };
}
export function pendingMigrations(
  expected: ReturnType<typeof migrationManifest>['migrations'],
  applied: { hash: string; created_at: string | number }[],
) {
  if (
    applied.length > expected.length ||
    applied.some(
      (m, i) =>
        m.hash !== expected[i]?.hash ||
        Number(m.created_at) !== expected[i]?.timestamp,
    )
  )
    throw new Error(
      'Applied migrations differ from the reviewed migration journal; refusing release',
    );
  return expected.slice(applied.length);
}
export async function migrationStatus(db: Database) {
  const manifest = migrationManifest();
  const table = await db.execute<{ name: string | null }>(
    sql`SELECT to_regclass('drizzle.__drizzle_migrations')::text AS name`,
  );
  const applied = table.rows[0]?.name
    ? (
        await db.execute<{ hash: string; created_at: string }>(
          sql`SELECT hash,created_at FROM drizzle.__drizzle_migrations ORDER BY created_at,id`,
        )
      ).rows
    : [];
  return {
    ...manifest,
    pending: pendingMigrations(manifest.migrations, applied),
  };
}
