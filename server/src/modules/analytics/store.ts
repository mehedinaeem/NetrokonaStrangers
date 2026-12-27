import { sql } from 'drizzle-orm';
import type { Database } from '../../db/client.js';
import {
  dayAt,
  hourAt,
  lifetimeAt,
  midnight,
  metricNames,
  type BucketExtremes,
  type Delta,
} from './metrics.js';
import type { GeoDimensionEntry } from './geo.js';
export type AnalyticsTx = Pick<Database, 'execute'>;
export async function addCounts(
  tx: AnalyticsTx,
  at: Date,
  delta: Delta,
  peakOrExtremes: number | BucketExtremes = 0,
  includeHour = true,
) {
  const extremes: BucketExtremes =
    typeof peakOrExtremes === 'number'
      ? { peakConcurrency: peakOrExtremes }
      : peakOrExtremes;
  const peak = extremes.peakConcurrency ?? 0;
  const longest = extremes.longestDurationSeconds ?? 0;
  const maxMessages = extremes.maxConversationMessages ?? 0;
  const entries = Object.entries(delta);
  if (
    entries.some(
      ([key, value]) =>
        !metricNames.includes(key as (typeof metricNames)[number]) ||
        !Number.isSafeInteger(value) ||
        typeof value !== 'number' ||
        value < 0,
    )
  )
    throw new Error('Invalid aggregate delta');
  if (!Number.isInteger(peak) || peak < 0 || peak > 2000)
    throw new Error('Invalid aggregate peak');
  if (!Number.isInteger(longest) || longest < 0 || longest > 8640000)
    throw new Error('Invalid aggregate duration');
  if (!Number.isInteger(maxMessages) || maxMessages < 0 || maxMessages > 100000)
    throw new Error('Invalid aggregate message max');
  const fields = entries.map(([key]) => sql.identifier(key));
  const updates = entries.map(
    ([key]) =>
      sql`${sql.identifier(key)}=least(9007199254740991,analytics_buckets.${sql.identifier(key)}+excluded.${sql.identifier(key)})`,
  );
  updates.push(
    sql`peak_concurrency=greatest(analytics_buckets.peak_concurrency,excluded.peak_concurrency)`,
    sql`longest_duration_seconds=greatest(analytics_buckets.longest_duration_seconds,excluded.longest_duration_seconds)`,
    sql`max_conversation_messages=greatest(analytics_buckets.max_conversation_messages,excluded.max_conversation_messages)`,
  );
  const buckets = includeHour
    ? ([
        ['hour', hourAt(at.getTime())],
        ['day', midnight(dayAt(at.getTime()))],
        ['lifetime', lifetimeAt],
      ] as const)
    : ([
        ['day', midnight(dayAt(at.getTime()))],
        ['lifetime', lifetimeAt],
      ] as const);
  await tx.execute(
    sql`INSERT INTO analytics_buckets(kind,bucket,peak_concurrency,longest_duration_seconds,max_conversation_messages${fields.length ? sql`,${sql.join(fields, sql`,`)}` : sql``}) VALUES ${sql.join(
      buckets.map(
        ([kind, bucket]) =>
          sql`(${kind},${bucket},${peak},${longest},${maxMessages}${
            entries.length
              ? sql`,${sql.join(
                  entries.map(([, value]) => sql`${value}`),
                  sql`,`,
                )}`
              : sql``
          })`,
      ),
      sql`, `,
    )} ON CONFLICT(kind,bucket) DO UPDATE SET ${sql.join(updates, sql`, `)}`,
  );
}
export type GeoBatchItem = GeoDimensionEntry & {
  visits: number;
  conversations: number;
};
export async function addGeoCounts(
  tx: AnalyticsTx,
  at: Date,
  items: GeoBatchItem[],
) {
  if (!items.length) return;
  for (const item of items) {
    if (
      !['country', 'region', 'city', 'bd_district'].includes(item.dimension) ||
      !/^[A-Z]{2}$/.test(item.countryCode) ||
      item.label.length < 1 ||
      item.label.length > 80 ||
      !Number.isSafeInteger(item.visits) ||
      item.visits < 0 ||
      !Number.isSafeInteger(item.conversations) ||
      item.conversations < 0
    )
      throw new Error('Invalid geographical aggregate delta');
  }
  const buckets = [
    ['day', midnight(dayAt(at.getTime()))],
    ['lifetime', lifetimeAt],
  ] as const;
  const rows = buckets.flatMap(([kind, bucket]) =>
    items.map(
      (item) =>
        sql`(${kind},${bucket},${item.dimension},${item.countryCode},${item.label},${item.visits},${item.conversations})`,
    ),
  );
  await tx.execute(
    sql`INSERT INTO analytics_geo(kind,bucket,dimension,country_code,label,visits,conversations) VALUES ${sql.join(rows, sql`, `)} ON CONFLICT(kind,bucket,dimension,country_code,label) DO UPDATE SET visits=least(9007199254740991,analytics_geo.visits+excluded.visits),conversations=least(9007199254740991,analytics_geo.conversations+excluded.conversations)`,
  );
}
export async function cleanupCounts(tx: AnalyticsTx, days: number) {
  const dayLimit = midnight(dayAt(Date.now() - days * 86400000));
  const hourLimit = hourAt(Date.now() - Math.min(31, days) * 86400000);
  for (let batch = 0; batch < 3; batch++) {
    const result = await tx.execute(
      sql`DELETE FROM analytics_buckets WHERE (kind,bucket) IN(SELECT kind,bucket FROM analytics_buckets WHERE (kind='hour' AND bucket<${hourLimit}) OR (kind='day' AND bucket<${dayLimit}) LIMIT 500)`,
    );
    if ((result.rowCount ?? 0) < 500) break;
  }
  for (let batch = 0; batch < 5; batch++) {
    const result = await tx.execute(
      sql`DELETE FROM analytics_geo WHERE (kind,bucket,dimension,country_code,label) IN(SELECT kind,bucket,dimension,country_code,label FROM analytics_geo WHERE kind='day' AND bucket<${dayLimit} LIMIT 1000)`,
    );
    if ((result.rowCount ?? 0) < 1000) break;
  }
}
