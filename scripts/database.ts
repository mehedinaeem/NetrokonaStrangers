import { loadPlatformSettings } from '../server/src/modules/administration/settings.js';
import { createTotpSecret } from '../server/src/modules/administration/totp.js';
import { z } from 'zod';
import { existsSync } from 'node:fs';
import { parseEnv } from '../server/src/config/env.js';
import { createDatabase } from '../server/src/db/client.js';
import { migrateDatabase } from '../server/src/db/migrate.js';
import { Repository } from '../server/src/db/repository.js';
if (existsSync('.env')) process.loadEnvFile('.env');
const command = process.argv[2];
const env = parseEnv(process.env);
if (!env.DATABASE_URL) throw new Error('DATABASE_URL is required');
const database = createDatabase(
  env.DATABASE_URL,
  env.DB_POOL_MAX,
  env.NODE_ENV === 'production' ? { ca: env.DATABASE_SSL_CA } : undefined,
);
try {
  if (command !== 'migrate') await loadPlatformSettings(database.db, env);
  const repo = new Repository(database.db, env);
  if (command === 'migrate') {
    await migrateDatabase(database.db);
    console.info('Database migrations applied');
  } else if (command === 'init') {
    await repo.configure();
    console.info(
      'Database settings initialized; no administrator or ordinary user was created',
    );
  } else if (command === 'cleanup') {
    await repo.configure();
    console.info(`Expired rows removed: ${await repo.cleanup()}`);
  } else if (command === 'admin') {
    if (!process.env.ADMIN_USERNAME || !process.env.ADMIN_PASSWORD)
      throw new Error('ADMIN_USERNAME and ADMIN_PASSWORD are required');
    if (!env.ADMIN_ENCRYPTION_KEY)
      throw new Error('ADMIN_ENCRYPTION_KEY is required');
    const secret = process.env.ADMIN_TOTP_SECRET ?? createTotpSecret();
    if (!/^[A-Z2-7]{32}$/.test(secret)) throw new Error('Invalid TOTP secret');
    await repo.createAdmin(
      process.env.ADMIN_USERNAME,
      process.env.ADMIN_PASSWORD,
      z
        .enum(['administrator', 'moderator', 'auditor'])
        .parse(process.env.ADMIN_ROLE ?? 'administrator'),
      secret,
    );
    console.info(
      'Administrator created. Store this one-time authenticator enrollment URI securely; it is not logged by the web server:',
    );
    console.info(
      `otpauth://totp/Nazrul%20Stranger:${encodeURIComponent(process.env.ADMIN_USERNAME)}?secret=${secret}&issuer=Nazrul%20Stranger&algorithm=SHA1&digits=6&period=30`,
    );
  } else if (command === 'totp-reset') {
    if (!process.env.ADMIN_USERNAME) throw new Error('ADMIN_USERNAME required');
    const secret = process.env.ADMIN_TOTP_SECRET ?? createTotpSecret();
    await repo.setAdminTotp(process.env.ADMIN_USERNAME, secret);
    console.info(
      `otpauth://totp/Nazrul%20Stranger:${encodeURIComponent(process.env.ADMIN_USERNAME)}?secret=${secret}&issuer=Nazrul%20Stranger&algorithm=SHA1&digits=6&period=30`,
    );
  } else throw new Error('Use migrate, init, cleanup, admin or totp-reset');
} catch {
  console.error(
    'Database operation failed; verify configuration, migrations, permissions and capacity. No credentials or query data are logged.',
  );
  process.exitCode = 1;
} finally {
  await database.pool.end();
}
