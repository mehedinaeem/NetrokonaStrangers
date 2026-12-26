import { parseEnv } from '../server/src/config/env.js';
import {
  deploymentFailure,
  type DeploymentPhase,
} from '../server/src/core/deployment-diagnostics.js';
import { createDatabase } from '../server/src/db/client.js';
import { migrationStatus } from '../server/src/db/migration-status.js';
import { sql } from 'drizzle-orm';
let phase: DeploymentPhase = 'configuration';
async function main() {
  // Only explicit --stdin accepts Heroku config JSON; it is never stored, echoed or written to disk.
  let input = process.env;
  if (process.argv.includes('--stdin')) {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of process.stdin) {
      const bytes = Buffer.from(chunk);
      size += bytes.length;
      if (size > 1048576) throw new Error('Invalid diagnostic input');
      chunks.push(bytes);
    }
    const parsed: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
      throw new Error('Invalid diagnostic input');
    const entries = Object.entries(parsed);
    if (entries.some(([, v]) => typeof v !== 'string'))
      throw new Error('Invalid diagnostic input');
    input = Object.fromEntries(entries);
  }
  const env = parseEnv(input);
  if (env.NODE_ENV !== 'production')
    throw new Error('Production release requires NODE_ENV=production');
  if (!env.DATABASE_URL)
    throw new Error('A database is required before releasing');
  if (env.TRUST_PROXY_HOPS !== 1 || !env.ADMIN_ENCRYPTION_KEY)
    throw new Error(
      'Production release requires TRUST_PROXY_HOPS=1 and ADMIN_ENCRYPTION_KEY',
    );
  console.info('Configuration format: valid. Secret values are not displayed.');
  phase = 'database connection';
  const database = createDatabase(env.DATABASE_URL, 1, {
    ca: env.DATABASE_SSL_CA,
  });
  try {
    await database.db.execute(sql`SELECT 1`);
    console.info(
      'Database connection: successful with TLS certificate verification enabled.',
    );
    phase = 'database permissions';
    const role = await database.db.execute<{ unsafe: boolean }>(
      sql`SELECT (rolsuper OR rolbypassrls) AS unsafe FROM pg_roles WHERE rolname=current_user`,
    );
    if (role.rows[0]?.unsafe !== false)
      throw new Error(
        'The application database role must enforce row security',
      );
    console.info('Database role: row-security checks enforced.');
    phase = 'migration history';
    const status = await migrationStatus(database.db);
    console.info(`Migration history: valid; ${status.pending.length} pending.`);
    console.info(
      `Approval matches this checkout: ${input.MIGRATION_APPROVAL_DIGEST === status.digest ? 'yes' : 'no'}.`,
    );
    console.info(
      'Read-only check complete. No migrations, configuration changes or deletions were performed.',
    );
  } finally {
    await database.pool.end();
  }
}
void main().catch((error: unknown) => {
  console.error(deploymentFailure(error, phase));
  process.exitCode = 1;
});
