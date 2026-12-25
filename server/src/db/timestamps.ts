/** Raw Drizzle PostgreSQL results can contain timestamp strings instead of Date instances. */
export function databaseDate(value: Date | string): Date {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime()))
    throw new Error('Invalid database timestamp');
  return date;
}
export function databaseIso(value: Date | string | null): string | null {
  return value === null ? null : databaseDate(value).toISOString();
}
