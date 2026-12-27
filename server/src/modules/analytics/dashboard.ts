import { z } from 'zod';
import { sql } from 'drizzle-orm';
import type { Runtime } from '../../core/runtime.js';
import { AppError } from '../../core/errors.js';
import { databaseDate } from '../../db/timestamps.js';
import {
  dayAt,
  midnight,
  emptyCounts,
  metricNames,
  type Counts,
} from './metrics.js';
const date = z
  .string()
  .regex(/^20\d\d-\d\d-\d\d$/)
  .refine(
    (value) =>
      !Number.isNaN(Date.parse(value + 'T00:00:00Z')) &&
      new Date(value + 'T00:00:00Z').toISOString().slice(0, 10) === value,
  );
export const dashboardQuery = z
  .strictObject({
    range: z
      .enum(['today', 'yesterday', '7days', '30days', 'custom', 'all'])
      .default('today'),
    start: date.optional(),
    end: date.optional(),
    format: z.enum(['json', 'csv']).default('json'),
  })
  .superRefine((value, context) => {
    if (
      value.range === 'custom'
        ? !value.start || !value.end || value.start > value.end
        : Boolean(value.start || value.end)
    )
      context.addIssue({ code: 'custom', message: 'Invalid date range' });
  });
export type DashboardQuery = z.infer<typeof dashboardQuery>;
const shift = (day: string, days: number) =>
  new Date(Date.parse(day + 'T00:00:00Z') + days * 86400000)
    .toISOString()
    .slice(0, 10);
export function resolveRange(query: DashboardQuery, now = Date.now()) {
  const today = dayAt(now);
  const start =
    query.range === 'custom'
      ? query.start!
      : query.range === 'yesterday'
        ? shift(today, -1)
        : query.range === '7days'
          ? shift(today, -6)
          : query.range === '30days'
            ? shift(today, -29)
            : query.range === 'all'
              ? '2020-01-01'
              : today;
  const end =
    query.range === 'custom'
      ? query.end!
      : query.range === 'yesterday'
        ? start
        : today;
  if (end > today) throw new AppError(400, 'INVALID_INPUT');
  return {
    start,
    end,
    from: midnight(start),
    until: midnight(shift(end, 1)),
    grain: ['today', 'yesterday'].includes(query.range) ? 'hour' : 'day',
  };
}
type Bucket = Counts & {
  kind: string;
  bucket: Date;
  observedFrom: Date;
  peak_concurrency: number;
};
function normalize(row: Record<string, unknown>): Bucket {
  return {
    ...Object.fromEntries(
      metricNames.map((key) => [key, Number(row[key] ?? 0)]),
    ),
    kind: String(row.kind),
    bucket: databaseDate(row.bucket as string | Date),
    observedFrom: databaseDate(row.observed_from as string | Date),
    peak_concurrency: Number(row.peak_concurrency),
  } as Bucket;
}
export async function dashboard(runtime: Runtime, query: DashboardQuery) {
  const persistence = runtime.persistence;
  if (!persistence) throw new AppError(503, 'CAPACITY');
  const db = persistence.repository.db;
  const now = Date.now();
  const range = resolveRange(query, now);
  const detailFrom = midnight(
    dayAt(now - runtime.env.ANALYTICS_RETENTION_DAYS * 86400000),
  );
  const hourFrom = new Date(
    now - Math.min(31, runtime.env.ANALYTICS_RETENTION_DAYS) * 86400000,
  );
  const started = performance.now();
  const result = await db.execute(
    sql`SELECT * FROM analytics_buckets WHERE kind='lifetime' OR (kind='day' AND bucket>=${detailFrom}) OR (kind='hour' AND bucket>=${hourFrom}) ORDER BY kind,bucket LIMIT 1200`,
  );
  const rows = result.rows.map((row) => normalize(row));
  const life = rows.find((row) => row.kind === 'lifetime');
  const summarize = (from: Date, until: Date, grain = 'day', all = false) => {
    const matches = all
      ? life
        ? [life]
        : []
      : rows.filter(
          (row) =>
            row.kind === grain && row.bucket >= from && row.bucket < until,
        );
    const floor = grain === 'hour' ? hourFrom : detailFrom;
    const available = Boolean(
      life && until > life.observedFrom && (all || until > floor),
    );
    const counts = emptyCounts();
    let peak = 0;
    for (const row of matches) {
      for (const key of metricNames)
        counts[key] = Math.min(Number.MAX_SAFE_INTEGER, counts[key] + row[key]);
      peak = Math.max(peak, row.peak_concurrency);
    }
    return {
      counts: available ? counts : null,
      peak: available ? peak : null,
      complete: Boolean(
        life && (all || (from >= life.observedFrom && from >= floor)),
      ),
    };
  };
  const totals = summarize(
    range.from,
    range.until,
    range.grain,
    query.range === 'all',
  );
  const today = dayAt(now);
  const weekday = new Date(today + 'T00:00:00Z').getUTCDay();
  const periods = {
    today: summarize(midnight(today), midnight(shift(today, 1)), 'hour'),
    week: summarize(
      midnight(shift(today, -((weekday + 6) % 7))),
      midnight(shift(today, 1)),
    ),
    month: summarize(
      midnight(today.slice(0, 7) + '-01'),
      midnight(shift(today, 1)),
    ),
    lifetime: summarize(new Date(0), new Date(now + 1), 'day', true),
  };
  const series = rows
    .filter(
      (row) =>
        row.kind === range.grain &&
        row.bucket >= range.from &&
        row.bucket < range.until,
    )
    .map((row) => ({
      bucket: row.bucket.toISOString(),
      ...(Object.fromEntries(
        metricNames.map((key) => [key, row[key]]),
      ) as Counts),
      peak_concurrency: row.peak_concurrency,
    }));
  const moderation = await db.execute(
    sql`SELECT reason,severity,status,count(*)::integer AS count FROM reports WHERE expires_at>now() AND created_at>=${range.from} AND created_at<${range.until} GROUP BY reason,severity,status ORDER BY count(*) DESC LIMIT 128`,
  );
  const current = await db.execute(
    sql`SELECT (SELECT count(*)::integer FROM reports WHERE status<>'resolved' AND expires_at>now()) AS open_reports,(SELECT count(*)::integer FROM bans WHERE expires_at>now() AND revoked_at IS NULL) AS active_restrictions`,
  );
  const legacy = await db.execute(
    sql`SELECT min(day) AS since,max(day) AS through,coalesce(sum(message_count),0)::float8 AS messages,coalesce(sum(guest_count),0)::float8 AS sessions FROM daily_analytics`,
  );
  let database: {
    bytes: number | null;
    connections: number | null;
    available: boolean;
  } = { bytes: null, connections: null, available: false };
  try {
    const health = await db.execute<{ bytes: string; connections: number }>(
      sql`SELECT pg_database_size(current_database()) AS bytes,(SELECT numbackends FROM pg_stat_database WHERE datname=current_database()) AS connections`,
    );
    database = {
      bytes: Number(health.rows[0]?.bytes ?? 0),
      connections: Number(health.rows[0]?.connections ?? 0),
      available: true,
    };
  } catch {
    /* Optional provider health privileges must not widen database permissions. */
  }
  return {
    timezone: 'Asia/Dhaka',
    generatedAt: new Date(now).toISOString(),
    range: {
      name: query.range,
      start: range.start,
      end: range.end,
      grain: range.grain,
    },
    coverage: {
      recordingFrom: life?.observedFrom.toISOString() ?? null,
      detailFrom: detailFrom.toISOString(),
      hourlyDays: Math.min(31, runtime.env.ANALYTICS_RETENTION_DAYS),
      dailyDays: runtime.env.ANALYTICS_RETENTION_DAYS,
      complete: totals.complete,
      legacy: legacy.rows[0],
      note: 'Committed observed counts, not unique people. Lifetime starts at recording activation; earlier history is unavailable. Legacy UTC totals are separate and overlap new counts: never add them. Views and queue metrics buffer for up to 5 seconds; abrupt shutdown or database outage can lose uncommitted batches.',
    },
    capabilities: {
      read:
        runtime.env.SAVED_STRANGERS_ENABLED === 'true' ||
        Boolean(life?.read_messages),
      returning:
        runtime.env.SAVED_STRANGERS_ENABLED === 'true' ||
        Boolean(life?.returning_sessions),
    },
    live: { ...runtime.adminSnapshot(), ...current.rows[0] },
    totals,
    periods,
    series,
    moderation: moderation.rows,
    averages: {
      conversationSeconds: totals.counts?.duration_samples
        ? totals.counts.duration_seconds / totals.counts.duration_samples
        : null,
      waitSeconds: totals.counts?.wait_samples
        ? totals.counts.wait_total_ms / totals.counts.wait_samples / 1000
        : null,
    },
    server: {
      uptimeSeconds: Math.floor(process.uptime()),
      rssBytes: process.memoryUsage().rss,
      heapBytes: process.memoryUsage().heapUsed,
      eventLoopDelayMs: runtime.eventLoopDelayMs,
      queryLatencyMs: Math.round(performance.now() - started),
      database,
      ...persistence.status(),
      droppedAnalyticsBatches: runtime.droppedAnalyticsBatches,
    },
  };
}
export function analyticsCsv(data: Awaited<ReturnType<typeof dashboard>>) {
  const columns = [
    'record_type',
    'bucket',
    'coverage',
    'timezone',
    ...metricNames,
    'peak_concurrency',
  ];
  const values = (counts: Partial<Counts> | null) =>
    metricNames.map((key) =>
      (key === 'read_messages' && !data.capabilities.read) ||
      (key === 'returning_sessions' && !data.capabilities.returning)
        ? ''
        : (counts?.[key] ?? ''),
    );
  const rows = [
    columns,
    [
      'summary',
      data.range.start + ' / ' + data.range.end,
      data.coverage.complete ? 'complete' : 'partial',
      'Asia/Dhaka',
      ...values(data.totals.counts),
      data.totals.peak ?? '',
    ],
    ...data.series.map((row) => [
      'bucket',
      row.bucket,
      'observed',
      'Asia/Dhaka',
      ...values(row),
      row.peak_concurrency,
    ]),
  ];
  return (
    rows
      .map((row) =>
        row
          .map((value) => '"' + String(value).replaceAll('"', '""') + '"')
          .join(','),
      )
      .join('\r\n') + '\r\n'
  );
}
