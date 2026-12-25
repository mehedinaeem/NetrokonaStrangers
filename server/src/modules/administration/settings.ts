import { eq } from 'drizzle-orm';
import type { Database } from '../../db/client.js';
import { settings } from '../../db/schema.js';
import { parseEnv, type Environment } from '../../config/env.js';
import { platformSchema, type PlatformSettings } from './contracts.js';
export function defaults(env: Environment): PlatformSettings {
  return platformSchema.parse({
    maxConnections: env.MAX_CONNECTIONS,
    maxMessageLength: env.MAX_MESSAGE_LENGTH,
    httpRate: env.HTTP_RATE_PER_MINUTE,
    chatRate: env.CHAT_MESSAGES_PER_MINUTE,
    eventRate: env.SOCKET_EVENTS_PER_MINUTE,
    savedIdentityDays: env.SAVED_IDENTITY_DAYS,
    savedHistoryDays: env.SAVED_HISTORY_DAYS,
    savedSecurityDays: env.SAVED_SECURITY_DAYS,
    retentionMode: env.MESSAGE_RETENTION_MODE,
    retentionHours: env.MODERATION_CONTENT_RETENTION_HOURS,
    guestDays: env.GUEST_METADATA_RETENTION_DAYS,
    chatDays: env.CHAT_METADATA_RETENTION_DAYS,
    reportDays: env.REPORT_RETENTION_DAYS,
  });
}
export function validateRetention(env: Environment, p: PlatformSettings) {
  return parseEnv({
    ...Object.fromEntries(Object.entries(env).map(([k, v]) => [k, String(v)])),
    SAVED_IDENTITY_DAYS: String(p.savedIdentityDays),
    SAVED_HISTORY_DAYS: String(p.savedHistoryDays),
    SAVED_SECURITY_DAYS: String(p.savedSecurityDays),
    MESSAGE_RETENTION_MODE: p.retentionMode,
    MODERATION_CONTENT_RETENTION_HOURS: String(p.retentionHours),
    GUEST_METADATA_RETENTION_DAYS: String(p.guestDays),
    CHAT_METADATA_RETENTION_DAYS: String(p.chatDays),
    REPORT_RETENTION_DAYS: String(p.reportDays),
  });
}
export function applyLimits(env: Environment, p: PlatformSettings) {
  env.MAX_CONNECTIONS = p.maxConnections;
  env.MAX_MESSAGE_LENGTH = p.maxMessageLength;
  env.HTTP_RATE_PER_MINUTE = p.httpRate;
  env.CHAT_MESSAGES_PER_MINUTE = p.chatRate;
  env.SOCKET_EVENTS_PER_MINUTE = p.eventRate;
}
export async function loadPlatformSettings(db: Database, env: Environment) {
  const [row] = await db
    .select()
    .from(settings)
    .where(eq(settings.key, 'platform'));
  if (row) {
    const p = platformSchema.parse(row.value);
    Object.assign(env, validateRetention(env, p));
    applyLimits(env, p);
  }
}
