import { z } from 'zod';
import { MAX_TEXT_LENGTH } from '@nazrul-stranger/shared';
const integer = (min: number, max: number, fallback: number) =>
  z.coerce.number().int().min(min).max(max).default(fallback);
const environmentSchema = z.object({
  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default('development'),
  PORT: integer(1, 65535, 3000),
  APP_ORIGIN: z
    .url()
    .refine((value) => {
      const url = new URL(value);
      return ['http:', 'https:'].includes(url.protocol) && value === url.origin;
    }, 'Must be an HTTP(S) origin without a path')
    .default('http://localhost:5173'),
  DATABASE_URL: z
    .url()
    .refine(
      (value) => ['postgres:', 'postgresql:'].includes(new URL(value).protocol),
      'Must be a PostgreSQL URL',
    )
    .optional(),
  OPERATOR_CONTACT_EMAIL: z.email().max(254).optional(),
  DATABASE_SSL_CA: z.string().optional(),
  ADMIN_ENCRYPTION_KEY: z
    .string()
    .regex(/^[a-fA-F0-9]{64}$/)
    .optional(),
  SAVED_STRANGERS_ENABLED: z.enum(['true', 'false']).default('false'),
  SAVED_ENCRYPTION_KEY: z
    .string()
    .regex(/^[a-fA-F0-9]{64}$/)
    .optional(),
  SAVED_IDENTITY_DAYS: integer(1, 90, 30),
  SAVED_HISTORY_DAYS: integer(1, 30, 7),
  SAVED_SECURITY_DAYS: integer(1, 7, 3),
  ADMIN_SESSION_SECONDS: integer(300, 43200, 28800),
  ADMIN_REQUIRE_TOTP: z.enum(['true', 'false']).default('true'),
  DB_POOL_MAX: integer(1, 5, 5),
  MESSAGE_RETENTION_MODE: z
    .enum(['disabled', 'moderation'])
    .default('disabled'),
  MODERATION_CONTENT_RETENTION_HOURS: integer(1, 72, 24),
  RETENTION_OPERATOR_ACK: z.enum(['true', 'false']).default('false'),
  RETENTION_ENCRYPTION_KEY: z
    .string()
    .regex(/^[a-fA-F0-9]{64}$/)
    .optional(),
  GUEST_METADATA_RETENTION_DAYS: integer(1, 30, 7),
  CHAT_METADATA_RETENTION_DAYS: integer(1, 30, 7),
  REPORT_RETENTION_DAYS: integer(1, 30, 7),
  AUDIT_RETENTION_DAYS: integer(7, 365, 90),
  ANALYTICS_RETENTION_DAYS: integer(1, 365, 90),
  GEOIP_DB_PATH: z.string().min(1).max(512).optional(),
  DB_CLEANUP_INTERVAL_SECONDS: integer(10, 3600, 60),
  DB_MAX_ROWS_PER_TABLE: integer(1, 100000, 100000),
  DB_MAX_MESSAGE_ROWS: integer(1, 10000, 10000),
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(1).default(0),
  SESSION_IDLE_SECONDS: integer(60, 86400, 1800),
  SESSION_ABSOLUTE_SECONDS: integer(300, 604800, 86400),
  RECONNECT_GRACE_SECONDS: integer(1, 120, 20),
  MAX_SESSIONS: integer(1, 10000, 5000),
  MAX_MESSAGE_LENGTH: integer(1, MAX_TEXT_LENGTH, 2000),
  CHAT_MESSAGES_PER_MINUTE: integer(1, 600, 60),
  SAFETY_STRIKE_LIMIT: integer(2, 10, 3),
  SAFETY_RESTRICTION_SECONDS: integer(60, 3600, 600),
  MATCH_ACTIONS_PER_MINUTE: integer(4, 60, 12),
  CHAT_MESSAGE_BURST: integer(1, 20, 8),
  MAX_MESSAGES_PER_CONVERSATION: integer(1, 5000, 1000),
  TYPING_TIMEOUT_MS: integer(1000, 10000, 3500),
  MAX_CONNECTIONS: integer(1, 2000, 500),
  HTTP_RATE_PER_MINUTE: integer(1, 10000, 120),
  SESSION_CREATE_PER_MINUTE: integer(1, 1000, 10),
  HANDSHAKE_PER_MINUTE: integer(1, 1000, 30),
  SOCKET_EVENTS_PER_MINUTE: integer(1, 10000, 300),
});
export class ConfigurationError extends Error {
  constructor(readonly fields: string[]) {
    super(`Invalid environment variables: ${fields.join(', ')}`);
    this.name = 'ConfigurationError';
  }
}
export function parseEnv(input: NodeJS.ProcessEnv) {
  const result = environmentSchema.safeParse(input);
  if (!result.success)
    throw new ConfigurationError(
      result.error.issues.map((issue) => issue.path.join('.')),
    );
  const env = result.data;
  if (
    env.SAVED_STRANGERS_ENABLED === 'true' &&
    (!env.DATABASE_URL || !env.SAVED_ENCRYPTION_KEY)
  )
    throw new Error(
      'Saved Strangers requires DATABASE_URL and SAVED_ENCRYPTION_KEY',
    );
  if (
    env.SAVED_HISTORY_DAYS > env.SAVED_IDENTITY_DAYS ||
    env.SAVED_SECURITY_DAYS > env.SAVED_IDENTITY_DAYS
  )
    throw new Error('Saved data retention must not exceed identity lifetime');
  if (env.SESSION_IDLE_SECONDS > env.SESSION_ABSOLUTE_SECONDS)
    throw new Error(
      'SESSION_IDLE_SECONDS must not exceed SESSION_ABSOLUTE_SECONDS',
    );
  if (
    env.NODE_ENV === 'production' &&
    (!env.DATABASE_URL || !env.APP_ORIGIN.startsWith('https://'))
  )
    throw new Error('Production requires DATABASE_URL and an HTTPS APP_ORIGIN');
  if (
    env.MESSAGE_RETENTION_MODE === 'moderation' &&
    (!env.DATABASE_URL ||
      !env.RETENTION_ENCRYPTION_KEY ||
      env.RETENTION_OPERATOR_ACK !== 'true')
  )
    throw new Error(
      'Moderation retention requires DATABASE_URL, RETENTION_ENCRYPTION_KEY and RETENTION_OPERATOR_ACK=true',
    );
  if (env.GUEST_METADATA_RETENTION_DAYS * 86400 < env.SESSION_ABSOLUTE_SECONDS)
    throw new Error(
      'Guest metadata retention must cover the absolute guest session lifetime',
    );
  return env;
}
export type Environment = ReturnType<typeof parseEnv>;
