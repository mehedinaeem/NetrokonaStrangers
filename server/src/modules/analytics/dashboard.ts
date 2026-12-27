import { z } from 'zod';
import { sql } from 'drizzle-orm';
import type { Runtime } from '../../core/runtime.js';
import { AppError } from '../../core/errors.js';
import { databaseDate } from '../../db/timestamps.js';
import {
  dayAt,
  dhakaHourOf,
  dhakaWeekdayOf,
  durationBins,
  emptyCounts,
  histogramMedian,
  metricNames,
  midnight,
  type Counts,
} from './metrics.js';
import { UNKNOWN_LOCATION, UNRESOLVED_BD_DISTRICT } from './geo.js';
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
  longest_duration_seconds: number;
  max_conversation_messages: number;
};
function normalize(row: Record<string, unknown>): Bucket {
  return {
    ...Object.fromEntries(
      metricNames.map((key) => [key, Number(row[key] ?? 0)]),
    ),
    kind: String(row.kind),
    bucket: databaseDate(row.bucket as string | Date),
    observedFrom: databaseDate(row.observed_from as string | Date),
    peak_concurrency: Number(row.peak_concurrency ?? 0),
    longest_duration_seconds: Number(row.longest_duration_seconds ?? 0),
    max_conversation_messages: Number(row.max_conversation_messages ?? 0),
  } as Bucket;
}
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;
export type GeoRow = {
  countryCode: string;
  label: string;
  visits: number;
  conversations: number;
  uncertain: boolean;
};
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
    let matches = all
      ? life
        ? [life]
        : []
      : rows.filter(
          (row) =>
            row.kind === grain && row.bucket >= from && row.bucket < until,
        );
    // Recovered daily_analytics rows have calendar-day grain without fabricated hourly timestamps.
    if (
      !all &&
      grain === 'hour' &&
      !matches.length &&
      until.getTime() - from.getTime() === 86400000
    ) {
      matches = rows.filter(
        (row) => row.kind === 'day' && row.bucket.getTime() === from.getTime(),
      );
    }
    const floor = grain === 'hour' ? hourFrom : detailFrom;
    const available = Boolean(
      life &&
      until > life.observedFrom &&
      (all || until > floor || matches.length > 0),
    );
    const counts = emptyCounts();
    let peak = 0;
    let longestDurationSeconds = 0;
    let maxConversationMessages = 0;
    for (const row of matches) {
      for (const key of metricNames)
        counts[key] = Math.min(Number.MAX_SAFE_INTEGER, counts[key] + row[key]);
      peak = Math.max(peak, row.peak_concurrency);
      longestDurationSeconds = Math.max(
        longestDurationSeconds,
        row.longest_duration_seconds,
      );
      maxConversationMessages = Math.max(
        maxConversationMessages,
        row.max_conversation_messages,
      );
    }
    return {
      counts: available ? counts : null,
      peak: available ? peak : null,
      longestDurationSeconds:
        available && counts.duration_samples > 0
          ? longestDurationSeconds
          : null,
      maxConversationMessages:
        available &&
        (maxConversationMessages > 0 || counts.accepted_messages > 0)
          ? maxConversationMessages
          : null,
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
      longest_duration_seconds: row.longest_duration_seconds,
      max_conversation_messages: row.max_conversation_messages,
    }));

  // Peak chatting hours (0-23 Asia/Dhaka) across retained hourly buckets in range.
  const hourBuckets = rows.filter(
    (row) =>
      row.kind === 'hour' &&
      (query.range === 'all' ||
        (row.bucket >= range.from && row.bucket < range.until)),
  );
  const byHour = Array.from({ length: 24 }, (_, hour) => ({
    hour,
    conversations: 0,
    messages: 0,
    visits: 0,
  }));
  for (const row of hourBuckets) {
    const slot = byHour[dhakaHourOf(row.bucket)]!;
    slot.conversations += row.conversations_started;
    slot.messages += row.accepted_messages;
    slot.visits += row.visits;
  }
  const activeHours = byHour.filter(
    (h) => h.messages > 0 || h.conversations > 0,
  );
  const topHours = [...activeHours]
    .sort(
      (a, b) => b.messages - a.messages || b.conversations - a.conversations,
    )
    .slice(0, 5);

  // Busiest days (Mon-Sun & top calendar dates in Asia/Dhaka).
  const singleDay = ['today', 'yesterday'].includes(query.range);
  const weekdayWindowFrom = singleDay
    ? midnight(shift(today, -29))
    : range.from;
  const weekdayWindowUntil = singleDay
    ? midnight(shift(today, 1))
    : range.until;
  const dayBucketsForWeekdays = rows.filter(
    (row) =>
      row.kind === 'day' &&
      (query.range === 'all' ||
        (row.bucket >= weekdayWindowFrom && row.bucket < weekdayWindowUntil)),
  );
  const byWeekday = WEEKDAYS.map((day, index) => ({
    day,
    index,
    conversations: 0,
    messages: 0,
    visits: 0,
  }));
  for (const row of dayBucketsForWeekdays) {
    const slot = byWeekday[dhakaWeekdayOf(row.bucket)]!;
    slot.conversations += row.conversations_started;
    slot.messages += row.accepted_messages;
    slot.visits += row.visits;
  }
  const topDates = rows
    .filter(
      (row) =>
        row.kind === 'day' &&
        (query.range === 'all' ||
          (row.bucket >= range.from && row.bucket < range.until)) &&
        (row.accepted_messages > 0 || row.conversations_started > 0),
    )
    .map((row) => ({
      date: dayAt(row.bucket.getTime()),
      conversations: row.conversations_started,
      messages: row.accepted_messages,
      longestDurationSeconds: row.longest_duration_seconds,
      maxMessages: row.max_conversation_messages,
    }))
    .sort(
      (a, b) => b.messages - a.messages || b.conversations - a.conversations,
    )
    .slice(0, 7);

  // Exact median from retained observed chat_sessions when range is covered; otherwise histogram median.
  let medianConversationSeconds: number | null = null;
  let medianMethod: 'exact' | 'histogram' | null = null;
  const chatRetentionFloor = new Date(
    now - runtime.env.CHAT_METADATA_RETENTION_DAYS * 86400000,
  );
  if (
    totals.counts &&
    totals.counts.duration_samples > 0 &&
    query.range !== 'all' &&
    range.from >= chatRetentionFloor
  ) {
    const exact = await db.execute<{
      median: number | null;
      samples: number;
    }>(
      sql`SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY duration_seconds)::float8 AS median,count(*)::integer AS samples FROM chat_sessions WHERE ended_at IS NOT NULL AND coalesce(end_reason,'')<>'restart' AND retained_until>now() AND ended_at>=${range.from} AND ended_at<${range.until}`,
    );
    if (
      exact.rows[0]?.samples &&
      exact.rows[0].samples > 0 &&
      exact.rows[0].median !== null
    ) {
      medianConversationSeconds = Math.round(exact.rows[0].median);
      medianMethod = 'exact';
    }
  }
  if (medianConversationSeconds === null && totals.counts) {
    const estimated = histogramMedian(totals.counts);
    if (estimated !== null) {
      medianConversationSeconds = estimated;
      medianMethod = 'histogram';
    }
  }

  // Geographical aggregate breakdown (no raw IPs, GPS coordinates, or user IDs).
  const geoQuery =
    query.range === 'all'
      ? await db.execute<{
          dimension: string;
          country_code: string;
          label: string;
          visits: string;
          conversations: string;
        }>(
          sql`SELECT dimension,country_code,label,visits,conversations FROM analytics_geo WHERE kind='lifetime' ORDER BY (visits+conversations) DESC,label ASC LIMIT 500`,
        )
      : await db.execute<{
          dimension: string;
          country_code: string;
          label: string;
          visits: string;
          conversations: string;
        }>(
          sql`SELECT dimension,country_code,label,sum(visits)::bigint AS visits,sum(conversations)::bigint AS conversations FROM analytics_geo WHERE kind='day' AND bucket>=${range.from} AND bucket<${range.until} GROUP BY dimension,country_code,label ORDER BY (sum(visits)+sum(conversations)) DESC,label ASC LIMIT 500`,
        );
  const pickGeo = (dimension: string): GeoRow[] =>
    geoQuery.rows
      .filter((row) => row.dimension === dimension)
      .slice(0, 25)
      .map((row) => ({
        countryCode: row.country_code,
        label: row.label,
        visits: Number(row.visits),
        conversations: Number(row.conversations),
        uncertain:
          row.label === UNKNOWN_LOCATION ||
          row.label === UNRESOLVED_BD_DISTRICT ||
          row.country_code === 'XX',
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
  const c = totals.counts;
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
      note: 'Committed observed counts, not unique people. Lifetime starts at recording activation; earlier history is unavailable. Legacy UTC totals are separate and overlap new counts: never add them. Views, queue, device and approximate IP-based geographical counts buffer for up to 5 seconds; abrupt shutdown or database outage can lose uncommitted batches.',
    },
    capabilities: {
      read:
        runtime.env.SAVED_STRANGERS_ENABLED === 'true' ||
        Boolean(life?.read_messages),
      returning:
        runtime.env.SAVED_STRANGERS_ENABLED === 'true' ||
        Boolean(life?.returning_sessions),
      geo: runtime.geo.available,
      geoSource: runtime.geo.source,
    },
    live: {
      ...runtime.adminSnapshot(),
      ...current.rows[0],
      allTimePeakConcurrency: Math.max(
        runtime.analytics.details().peakConcurrency,
        periods.lifetime.peak ?? 0,
      ),
    },
    totals,
    periods,
    series,
    conversations: {
      longestActiveSeconds: runtime.chat.longestActiveSeconds(),
      longestDurationSeconds: totals.longestDurationSeconds,
      maxMessages: totals.maxConversationMessages,
      totalDurationSeconds: c?.duration_seconds ?? null,
      averageSeconds: c?.duration_samples
        ? c.duration_seconds / c.duration_samples
        : null,
      medianSeconds: medianConversationSeconds,
      medianMethod,
      longestByPeriod: {
        today: periods.today.longestDurationSeconds,
        week: periods.week.longestDurationSeconds,
        month: periods.month.longestDurationSeconds,
        lifetime: periods.lifetime.longestDurationSeconds,
      },
      maxMessagesByPeriod: {
        today: periods.today.maxConversationMessages,
        week: periods.week.maxConversationMessages,
        month: periods.month.maxConversationMessages,
        lifetime: periods.lifetime.maxConversationMessages,
      },
      durationDistribution: durationBins.map((bin) => ({
        key: bin.key,
        label: bin.label,
        count: c ? c[bin.key] : 0,
      })),
      peakHours: {
        hours: byHour,
        top: topHours,
        window: query.range === 'all' ? 'retained_hourly' : 'selected',
      },
      busiestDays: {
        byWeekday,
        topDates,
        weekdayWindow:
          query.range === 'all'
            ? 'retained_daily'
            : singleDay
              ? 'retained_30d'
              : 'selected',
      },
    },
    geography: {
      available: runtime.geo.available,
      source: runtime.geo.source,
      split: c
        ? {
            domesticVisits: c.geo_domestic_visits,
            internationalVisits: c.geo_international_visits,
            unknownVisits: c.geo_unknown_visits,
            domesticConversations: c.geo_domestic_conversations,
            internationalConversations: c.geo_international_conversations,
            unknownConversations: c.geo_unknown_conversations,
          }
        : null,
      countries: pickGeo('country'),
      regions: pickGeo('region'),
      cities: pickGeo('city'),
      bdDistricts: pickGeo('bd_district'),
    },
    devices: {
      categories: c
        ? [
            { key: 'mobile', label: 'Mobile', count: c.mobile_visits },
            { key: 'desktop', label: 'Desktop', count: c.desktop_visits },
            { key: 'tablet', label: 'Tablet', count: c.tablet_visits },
            { key: 'unknown', label: 'Unknown', count: c.unknown_visits },
          ]
        : [],
      os: c
        ? [
            { key: 'android', label: 'Android', count: c.os_android },
            { key: 'ios', label: 'iOS', count: c.os_ios },
            { key: 'windows', label: 'Windows', count: c.os_windows },
            { key: 'linux', label: 'Linux', count: c.os_linux },
            { key: 'macos', label: 'macOS', count: c.os_macos },
            { key: 'other', label: 'Other / Unknown', count: c.os_other },
          ]
        : [],
      browsers: c
        ? [
            { key: 'chrome', label: 'Chrome', count: c.browser_chrome },
            { key: 'safari', label: 'Safari', count: c.browser_safari },
            { key: 'firefox', label: 'Firefox', count: c.browser_firefox },
            { key: 'edge', label: 'Edge', count: c.browser_edge },
            {
              key: 'samsung',
              label: 'Samsung Internet',
              count: c.browser_samsung,
            },
            { key: 'opera', label: 'Opera', count: c.browser_opera },
            {
              key: 'facebook',
              label: 'Facebook In-App',
              count: c.browser_facebook,
            },
            {
              key: 'messenger',
              label: 'Messenger In-App',
              count: c.browser_messenger,
            },
            { key: 'other', label: 'Other / Unknown', count: c.browser_other },
          ]
        : [],
      screens: c
        ? [
            { key: 'small', label: 'Small (< 480px)', count: c.screen_small },
            {
              key: 'medium',
              label: 'Medium (480–767px)',
              count: c.screen_medium,
            },
            {
              key: 'large',
              label: 'Large (768–1023px)',
              count: c.screen_large,
            },
            {
              key: 'desktop',
              label: 'Desktop (1024–1439px)',
              count: c.screen_desktop,
            },
            { key: 'wide', label: 'Wide (≥ 1440px)', count: c.screen_wide },
          ]
        : [],
      modes: c
        ? [
            { key: 'pwa', label: 'Installed PWA', count: c.mode_pwa },
            { key: 'browser', label: 'Browser tab', count: c.mode_browser },
          ]
        : [],
    },
    moderation: moderation.rows,
    averages: {
      conversationSeconds: c?.duration_samples
        ? c.duration_seconds / c.duration_samples
        : null,
      medianConversationSeconds,
      medianMethod,
      waitSeconds: c?.wait_samples
        ? c.wait_total_ms / c.wait_samples / 1000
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
    'longest_duration_seconds',
    'max_conversation_messages',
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
      data.totals.longestDurationSeconds ?? '',
      data.totals.maxConversationMessages ?? '',
    ],
    ...data.series.map((row) => [
      'bucket',
      row.bucket,
      'observed',
      'Asia/Dhaka',
      ...values(row),
      row.peak_concurrency,
      row.longest_duration_seconds,
      row.max_conversation_messages,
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
