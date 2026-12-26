import { ConfigurationError } from '../config/env.js';
export type DeploymentPhase =
  | 'configuration'
  | 'database connection'
  | 'database permissions'
  | 'migration history'
  | 'migration approval'
  | 'migration execution';
const databaseErrors: Record<string, string> = {
  SELF_SIGNED_CERT_IN_CHAIN:
    'Database certificate trust failed. Use a provider-issued trusted CA or publicly verifiable database certificates; keep TLS verification enabled.',
  DEPTH_ZERO_SELF_SIGNED_CERT:
    'Database uses an untrusted self-signed certificate. Obtain the legitimate provider CA or publicly verifiable database certificates.',
  UNABLE_TO_VERIFY_LEAF_SIGNATURE:
    'Database certificate chain cannot be verified. Configure the legitimate provider CA in DATABASE_SSL_CA.',
  UNABLE_TO_GET_ISSUER_CERT_LOCALLY:
    'Database issuer is not trusted. Configure the legitimate provider CA in DATABASE_SSL_CA.',
  CERT_HAS_EXPIRED:
    'Database certificate has expired. Ask the database provider to renew it.',
  ERR_TLS_CERT_ALTNAME_INVALID:
    'Database hostname does not match its certificate. Use the provider-approved connection hostname.',
  ERR_SSL_WRONG_VERSION_NUMBER:
    'Database TLS negotiation failed. Verify the provider connection endpoint.',
  ENOTFOUND:
    'Database hostname could not be resolved. Check the provider connection configuration.',
  ECONNREFUSED:
    'Database connection was refused. Check database availability and connection configuration.',
  ETIMEDOUT:
    'Database connection timed out. Check database availability and access rules.',
  '28P01':
    'Database authentication failed. Refresh the provider-issued database credentials.',
  '28000':
    'Database authorization failed. Check the provider access rules and role.',
  '3D000':
    'Configured database does not exist. Check the provider connection configuration.',
  '42501':
    'Database role lacks required permissions or row-security access. Use the reviewed non-superuser migration/application role.',
  '42P01':
    'A required database table is missing. Check the reviewed migration history.',
  '3F000':
    'A required database schema is missing. Check schema permissions and reviewed migrations.',
  '54000':
    'Configured database capacity was reached. Review limits and expired-data cleanup.',
  '55P03':
    'A required database lock was unavailable. Retry after the conflicting operation completes.',
  '57014':
    'Database operation exceeded its time limit. Inspect database load and reviewed migration operations.',
};
const safeMessages = new Set([
  'Production release requires NODE_ENV=production',
  'A database is required before releasing',
  'Production release requires TRUST_PROXY_HOPS=1 and ADMIN_ENCRYPTION_KEY',
  'The application database role must enforce row security',
  'Pending migrations require explicit approval for this migration digest; review the SQL and run the manual deployment with approve_migrations=true',
  'Applied migrations differ from the reviewed migration journal; refusing release',
  'Migration journal must contain strictly increasing timestamps',
  'Migrations remain pending; refusing release',
  'Production requires DATABASE_URL and an HTTPS APP_ORIGIN',
  'Saved Strangers requires DATABASE_URL and SAVED_ENCRYPTION_KEY',
  'Saved data retention must not exceed identity lifetime',
  'SESSION_IDLE_SECONDS must not exceed SESSION_ABSOLUTE_SECONDS',
  'Guest metadata retention must cover the absolute guest session lifetime',
  'Moderation retention requires DATABASE_URL, RETENTION_ENCRYPTION_KEY and RETENTION_OPERATOR_ACK=true',
]);
/** Return only known static explanations. Never log database errors, messages, query parameters or config values. */
export function deploymentFailure(error: unknown, phase: DeploymentPhase) {
  if (error instanceof ConfigurationError)
    return `[${phase}] CONFIG_INVALID: Check ${error.fields.join(', ')}. Values are not logged. Encryption keys must be exactly 64 hexadecimal characters; APP_ORIGIN must be an exact HTTPS origin in production.`;
  if (error instanceof Error && safeMessages.has(error.message))
    return `[${phase}] ${error.message}`;
  const seen = new Set<unknown>();
  let current: unknown = error;
  for (
    let depth = 0;
    depth < 6 && current && typeof current === 'object' && !seen.has(current);
    depth++
  ) {
    seen.add(current);
    const value = current as { code?: unknown; cause?: unknown };
    if (
      typeof value.code === 'string' &&
      Object.hasOwn(databaseErrors, value.code)
    )
      return `[${phase}] ${value.code}: ${databaseErrors[value.code]}`;
    current = value.cause;
  }
  return `[${phase}] RELEASE_CHECK_FAILED: Verify configuration, certificate trust, database access and reviewed migrations. No credentials or raw database errors are logged.`;
}
