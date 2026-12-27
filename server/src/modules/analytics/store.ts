import { sql } from 'drizzle-orm';
import type { Database } from '../../db/client.js';
import {
  dayAt,
  hourAt,
  lifetimeAt,
  midnight,
  metricNames,
  type Delta,
} from './metrics.js';
export type AnalyticsTx = Pick<Database, 'execute'>;
export async function addCounts(
  tx: AnalyticsTx,
  at: Date,
  delta: Delta,
  peak = 0,
) {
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
  const fields = entries.map(([key]) => sql.identifier(key));
  const updates = entries.map(
    ([key]) =>
      sql`${sql.identifier(key)}=least(9007199254740991,analytics_buckets.${sql.identifier(key)}+excluded.${sql.identifier(key)})`,
  );
  updates.push(
    sql`peak_concurrency=greatest(analytics_buckets.peak_concurrency,excluded.peak_concurrency)`,
  );
  const buckets = [
    ['hour', hourAt(at.getTime())],
    ['day', midnight(dayAt(at.getTime()))],
    ['lifetime', lifetimeAt],
  ] as const;
  await tx.execute(
    sql`INSERT INTO analytics_buckets(kind,bucket,peak_concurrency${fields.length ? sql`,${sql.join(fields, sql`,`)}` : sql``}) VALUES ${sql.join(
      buckets.map(
        ([kind, bucket]) =>
          sql`(${kind},${bucket},${peak}${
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
export async function cleanupCounts(tx: AnalyticsTx, days: number) {
  const dayLimit = midnight(dayAt(Date.now() - days * 86400000));
  const hourLimit = hourAt(Date.now() - Math.min(31, days) * 86400000);
  for (let batch = 0; batch < 3; batch++) {
    const result = await tx.execute(
      sql`DELETE FROM analytics_buckets WHERE (kind,bucket) IN(SELECT kind,bucket FROM analytics_buckets WHERE (kind='hour' AND bucket<${hourLimit}) OR (kind='day' AND bucket<${dayLimit}) LIMIT 500)`,
    );
    if ((result.rowCount ?? 0) < 500) break;
  }
}
