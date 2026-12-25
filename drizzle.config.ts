import { existsSync } from 'node:fs';
import { defineConfig } from 'drizzle-kit';
import { parseEnv } from './server/src/config/env.js';
if (existsSync('.env')) process.loadEnvFile('.env');
const env = parseEnv(process.env);
export default defineConfig({
  dialect: 'postgresql',
  schema: './server/src/db/schema.ts',
  out: './server/drizzle',
  ...(env.DATABASE_URL ? { dbCredentials: { url: env.DATABASE_URL } } : {}),
  strict: true,
});
