import { parseEnv } from '../server/src/config/env.js';
import { createDatabase } from '../server/src/db/client.js';
import { migrateDatabase } from '../server/src/db/migrate.js';
import {
  migrationManifest,
  migrationStatus,
} from '../server/src/db/migration-status.js';
import { sql } from 'drizzle-orm';
async function main() {
  const command = process.argv[2] ?? 'release';
  if (command === 'digest') {
    console.info(migrationManifest().digest);
    return;
  }
  if (!['release', 'status'].includes(command))
    throw new Error('Use release, status or digest');
  const env = parseEnv(process.env);
  if (command === 'release' && env.NODE_ENV !== 'production')
    throw new Error('Production release requires NODE_ENV=production');
  if (!env.DATABASE_URL)
    throw new Error('A database is required before releasing');
  if (
    env.NODE_ENV === 'production' &&
    (env.TRUST_PROXY_HOPS !== 1 || !env.ADMIN_ENCRYPTION_KEY)
  )
    throw new Error(
      'Production release requires TRUST_PROXY_HOPS=1 and ADMIN_ENCRYPTION_KEY',
    );
  const database = createDatabase(
    env.DATABASE_URL,
    env.DB_POOL_MAX,
    env.NODE_ENV === 'production' ? { ca: env.DATABASE_SSL_CA } : undefined,
  );
  try {
    const role = await database.db.execute<{ unsafe: boolean }>(
      sql`SELECT (rolsuper OR rolbypassrls) AS unsafe FROM pg_roles WHERE rolname=current_user`,
    );
    if (role.rows[0]?.unsafe !== false)
      throw new Error(
        'The application database role must enforce row security',
      );
    let status = await migrationStatus(database.db);
    if (status.pending.length && command === 'release') {
      if (process.env.MIGRATION_APPROVAL_DIGEST !== status.digest)
        throw new Error(
          'Pending migrations require explicit approval for this migration digest; review the SQL and run the manual deployment with approve_migrations=true',
        );
      await migrateDatabase(database.db);
      status = await migrationStatus(database.db);
      if (status.pending.length)
        throw new Error('Migrations remain pending; refusing release');
    }
    console.info(
      `${status.pending.length} pending migrations. Migration digest: ${status.digest}`,
    );
    if (command === 'status' && status.pending.length) process.exitCode = 1;
  } finally {
    await database.pool.end();
  }
}
void main().catch((error: unknown) => {
  // Database errors can contain connection/query details; expose only our static deployment errors.
  const safe =
    error instanceof Error &&
    (error.message.startsWith('Production release requires') ||
      error.message.startsWith('Pending migrations require') ||
      error.message.startsWith('Applied migrations differ') ||
      error.message ===
        'The application database role must enforce row security');
  console.error(
    safe
      ? error.message
      : 'Release check failed. Verify configuration, certificate trust, database access and reviewed migrations.',
  );
  process.exitCode = 1;
});
