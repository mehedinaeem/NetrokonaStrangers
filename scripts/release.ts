import {
  deploymentFailure,
  type DeploymentPhase,
} from '../server/src/core/deployment-diagnostics.js';
import { parseEnv } from '../server/src/config/env.js';
import { createDatabase } from '../server/src/db/client.js';
import { migrateDatabase } from '../server/src/db/migrate.js';
import {
  migrationManifest,
  migrationStatus,
} from '../server/src/db/migration-status.js';
import { sql } from 'drizzle-orm';
let phase: DeploymentPhase = 'configuration';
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
  phase = 'database connection';
  const database = createDatabase(
    env.DATABASE_URL,
    env.DB_POOL_MAX,
    env.NODE_ENV === 'production' ? { ca: env.DATABASE_SSL_CA } : undefined,
  );
  try {
    await database.db.execute(sql`SELECT 1`);
    phase = 'database permissions';
    const role = await database.db.execute<{ unsafe: boolean }>(
      sql`SELECT (rolsuper OR rolbypassrls) AS unsafe FROM pg_roles WHERE rolname=current_user`,
    );
    if (role.rows[0]?.unsafe !== false)
      throw new Error(
        'The application database role must enforce row security',
      );
    phase = 'migration history';
    let status = await migrationStatus(database.db);
    if (status.pending.length && command === 'release') {
      phase = 'migration approval';
      if (process.env.MIGRATION_APPROVAL_DIGEST !== status.digest)
        throw new Error(
          'Pending migrations require explicit approval for this migration digest; review the SQL and run the manual deployment with approve_migrations=true',
        );
      phase = 'migration execution';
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
  console.error(deploymentFailure(error, phase));
  process.exitCode = 1;
});
