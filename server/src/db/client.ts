import { logger } from '../core/logger.js';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import * as schema from './schema.js';
export function createDatabase(
  connectionString: string,
  max = 5,
  tls?: { ca?: string },
) {
  if (tls) {
    const url = new URL(connectionString);
    for (const key of [
      'sslmode',
      'sslcert',
      'sslkey',
      'sslrootcert',
      'uselibpqcompat',
    ])
      url.searchParams.delete(key);
    connectionString = url.toString();
  }
  const pool = new pg.Pool({
    connectionString,
    max,
    ...(tls
      ? { ssl: { rejectUnauthorized: true, ...(tls.ca ? { ca: tls.ca } : {}) } }
      : {}),
    statement_timeout: 5000,
    query_timeout: 6000,
    idleTimeoutMillis: 10000,
    connectionTimeoutMillis: 5000,
  });
  pool.on('error', () => logger('error', 'database_pool_error'));
  return { db: drizzle(pool, { schema }), pool };
}

export type Database = ReturnType<typeof createDatabase>['db'];
