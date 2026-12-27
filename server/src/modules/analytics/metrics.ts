// Aggregate counters only: never pass message bodies, credentials or visitor identifiers.
export const metricNames = [
  'visits',
  'guest_sessions',
  'new_sessions',
  'returning_sessions',
  'mobile_visits',
  'desktop_visits',
  'tablet_visits',
  'unknown_visits',
  'conversations_started',
  'conversations_ended',
  'successful_conversations',
  'accepted_messages',
  'delivered_messages',
  'read_messages',
  'match_attempts',
  'failed_matches',
  'wait_total_ms',
  'wait_samples',
  'duration_seconds',
  'duration_samples',
  'reports',
  'restrictions',
  'resolved_reports',
] as const;
export type Metric = (typeof metricNames)[number];
export type Counts = Record<Metric, number>;
export type Delta = Partial<Counts>;
export const emptyCounts = (): Counts =>
  Object.fromEntries(metricNames.map((key) => [key, 0])) as Counts;
export const dayAt = (at: number) =>
  new Date(at + 6 * 3600000).toISOString().slice(0, 10);
export const midnight = (day: string) => new Date(day + 'T00:00:00+06:00');
export const hourAt = (at: number) =>
  new Date(Math.floor(at / 3600000) * 3600000);
export const lifetimeAt = new Date('2000-01-01T00:00:00Z');
export function deviceCategory(
  agent: string,
): 'mobile' | 'desktop' | 'tablet' | 'unknown' {
  const value = agent.slice(0, 256);
  if (/iPad|Tablet|Android(?!.*Mobile)/i.test(value)) return 'tablet';
  if (/Mobile|iPhone|Android/i.test(value)) return 'mobile';
  if (/Windows|Macintosh|X11|Linux/i.test(value)) return 'desktop';
  return 'unknown';
}
