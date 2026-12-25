import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { resolve } from 'node:path';
import type { Database } from './client.js';
export async function migrateDatabase(db: Database) {
  await migrate(db, { migrationsFolder: resolve('server/drizzle') });
}
