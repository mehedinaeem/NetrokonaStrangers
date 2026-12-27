import { sql } from 'drizzle-orm';
import { databaseDate } from '../../db/timestamps.js';
import { durationBin, lifetimeAt, midnight } from './metrics.js';
import { addCounts, type AnalyticsTx } from './store.js';

type RecoveryState = {
  completed: boolean;
  recoveredAt: string;
  cutoff: string;
  earliestRecovered: string | null;
  sources: {
    dailyRows: number;
    chatRows: number;
    guestRows: number;
    reportRows: number;
    banRows: number;
    savedReadRows: number;
    savedDeliveredRows: number;
  };
};

// Idempotent, non-destructive recovery of retained historical records into analytics_buckets.
// Never truncates or deletes existing data, never double-counts across restarts, and never invents missing metrics.
export async function recoverHistoricalAnalytics(
  tx: AnalyticsTx,
  now = new Date(),
): Promise<RecoveryState | null> {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(14725,3)`);
  const existing = await tx.execute<{ value: RecoveryState }>(
    sql`SELECT value FROM settings WHERE key='analytics_recovery' LIMIT 1`,
  );
  if (existing.rows[0]?.value?.completed) return null;

  const life = await tx.execute<{
    observed_from: Date | string;
    total: string;
  }>(
    sql`SELECT observed_from,(visits+guest_sessions+conversations_started+accepted_messages+reports+duration_seconds)::bigint AS total FROM analytics_buckets WHERE kind='lifetime' LIMIT 1`,
  );
  const hasLiveData =
    Boolean(life.rows[0]) && Number(life.rows[0]!.total ?? 0) > 0;
  const cutoff = hasLiveData ? databaseDate(life.rows[0]!.observed_from) : now;
  const cutoffUtcDay = cutoff.toISOString().slice(0, 10);

  let earliestRecovered: Date | null = null;
  const trackEarliest = (date: Date) => {
    if (!earliestRecovered || date < earliestRecovered)
      earliestRecovered = date;
  };
  const sources = {
    dailyRows: 0,
    chatRows: 0,
    guestRows: 0,
    reportRows: 0,
    banRows: 0,
    savedReadRows: 0,
    savedDeliveredRows: 0,
  };

  // 1. Recover historical UTC daily aggregates strictly before cutoffUtcDay (no hourly fabrication).
  const daily = await tx.execute<{
    day: string | Date;
    peak_concurrency: number;
    guest_count: number;
    chat_count: number;
    message_count: number;
    report_count: number;
    duration_seconds: number;
  }>(
    sql`SELECT day,peak_concurrency,guest_count,chat_count,message_count,report_count,duration_seconds FROM daily_analytics WHERE day < ${cutoffUtcDay}::date ORDER BY day ASC`,
  );
  for (const row of daily.rows) {
    const dayString =
      row.day instanceof Date
        ? row.day.toISOString().slice(0, 10)
        : String(row.day).slice(0, 10);
    const total =
      row.guest_count +
      row.chat_count +
      row.message_count +
      row.report_count +
      row.duration_seconds +
      row.peak_concurrency;
    if (total <= 0) continue;
    const at = midnight(dayString);
    trackEarliest(at);
    sources.dailyRows++;
    await addCounts(
      tx,
      at,
      {
        guest_sessions: Math.max(0, row.guest_count),
        conversations_started: Math.max(0, row.chat_count),
        accepted_messages: Math.max(0, row.message_count),
        reports: Math.max(0, row.report_count),
        duration_seconds: Math.max(0, row.duration_seconds),
      },
      { peakConcurrency: Math.min(2000, Math.max(0, row.peak_concurrency)) },
      false,
    );
  }

  // 2. Recover retained chat_sessions before cutoff for fields daily_analytics never tracked
  //    (longest duration, max messages, duration bins, ended/successful counts, delivered count)
  //    plus cutoff-day pre-cutoff starts/messages/durations.
  const chats = await tx.execute<{
    started_at: Date | string;
    ended_at: Date | string | null;
    duration_seconds: number;
    message_count: number;
    delivered_count: number;
  }>(
    sql`SELECT started_at,ended_at,duration_seconds,message_count,delivered_count FROM chat_sessions WHERE started_at < ${cutoff} ORDER BY started_at ASC`,
  );
  for (const row of chats.rows) {
    const startedAt = databaseDate(row.started_at);
    const endedAt = row.ended_at ? databaseDate(row.ended_at) : null;
    const duration = Math.max(0, Number(row.duration_seconds ?? 0));
    const messages = Math.max(0, Number(row.message_count ?? 0));
    const delivered = Math.max(0, Number(row.delivered_count ?? 0));
    const startedSameDay =
      startedAt.toISOString().slice(0, 10) === cutoffUtcDay;
    trackEarliest(startedAt);
    sources.chatRows++;
    await addCounts(
      tx,
      startedAt,
      {
        ...(startedSameDay
          ? { conversations_started: 1, accepted_messages: messages }
          : {}),
        ...(delivered > 0 ? { delivered_messages: delivered } : {}),
      },
      { maxConversationMessages: Math.min(100000, messages) },
      true,
    );
    if (endedAt && endedAt < cutoff) {
      const endedSameDay = endedAt.toISOString().slice(0, 10) === cutoffUtcDay;
      await addCounts(
        tx,
        endedAt,
        {
          conversations_ended: 1,
          successful_conversations: messages > 0 ? 1 : 0,
          duration_samples: 1,
          [durationBin(duration)]: 1,
          ...(endedSameDay ? { duration_seconds: duration } : {}),
        },
        {
          longestDurationSeconds: Math.min(8640000, duration),
          maxConversationMessages: Math.min(100000, messages),
        },
        true,
      );
    }
  }

  // 3. Recover cutoff-day pre-cutoff guest sessions (earlier days came from daily_analytics).
  const guests = await tx.execute<{ created_at: Date | string }>(
    sql`SELECT created_at FROM guest_sessions WHERE created_at >= ${cutoffUtcDay + 'T00:00:00Z'}::timestamptz AND created_at < ${cutoff} ORDER BY created_at ASC`,
  );
  for (const row of guests.rows) {
    const createdAt = databaseDate(row.created_at);
    trackEarliest(createdAt);
    sources.guestRows++;
    await addCounts(tx, createdAt, { guest_sessions: 1 }, 0, true);
  }

  // 4. Recover retained reports before cutoff (resolved_reports everywhere; reports on cutoff day).
  const reports = await tx.execute<{
    created_at: Date | string;
    decided_at: Date | string | null;
    status: string;
  }>(
    sql`SELECT created_at,decided_at,status FROM reports WHERE created_at < ${cutoff} ORDER BY created_at ASC`,
  );
  for (const row of reports.rows) {
    const createdAt = databaseDate(row.created_at);
    const decidedAt = row.decided_at ? databaseDate(row.decided_at) : createdAt;
    const sameDay = createdAt.toISOString().slice(0, 10) === cutoffUtcDay;
    const resolvedBeforeCutoff =
      row.status === 'resolved' && decidedAt < cutoff;
    if (!sameDay && !resolvedBeforeCutoff) continue;
    trackEarliest(createdAt);
    sources.reportRows++;
    if (sameDay) await addCounts(tx, createdAt, { reports: 1 }, 0, true);
    if (resolvedBeforeCutoff)
      await addCounts(tx, decidedAt, { resolved_reports: 1 }, 0, true);
  }

  // 5. Recover retained bans/restrictions before cutoff (never tracked in daily_analytics).
  const bans = await tx.execute<{ created_at: Date | string }>(
    sql`SELECT created_at FROM bans WHERE created_at < ${cutoff} ORDER BY created_at ASC`,
  );
  for (const row of bans.rows) {
    const createdAt = databaseDate(row.created_at);
    trackEarliest(createdAt);
    sources.banRows++;
    await addCounts(tx, createdAt, { restrictions: 1 }, 0, true);
  }

  // 6. Recover retained Saved Strangers read & delivery timestamps before cutoff (skipping
  //    conversations whose deliveries were already recovered from chat_sessions.delivered_count).
  await tx.execute(sql`SELECT set_config('saved.counting','on',true)`);
  const savedReads = await tx.execute<{ read_at: Date | string }>(
    sql`SELECT read_at FROM saved_messages WHERE read_at IS NOT NULL AND read_at < ${cutoff} ORDER BY read_at ASC`,
  );
  for (const row of savedReads.rows) {
    const readAt = databaseDate(row.read_at);
    trackEarliest(readAt);
    sources.savedReadRows++;
    await addCounts(tx, readAt, { read_messages: 1 }, 0, true);
  }
  const savedDelivered = await tx.execute<{ delivered_at: Date | string }>(
    sql`SELECT m.delivered_at FROM saved_messages m WHERE m.delivered_at IS NOT NULL AND m.delivered_at < ${cutoff} AND NOT EXISTS (SELECT 1 FROM chat_sessions c WHERE c.id=m.conversation_id AND c.delivered_count>0) ORDER BY m.delivered_at ASC`,
  );
  for (const row of savedDelivered.rows) {
    const deliveredAt = databaseDate(row.delivered_at);
    trackEarliest(deliveredAt);
    sources.savedDeliveredRows++;
    await addCounts(tx, deliveredAt, { delivered_messages: 1 }, 0, true);
  }

  // Ensure the lifetime rollup exists and backdate observed_from to the earliest recovered data.
  await addCounts(tx, now, {});
  if (earliestRecovered !== null) {
    await tx.execute(
      sql`UPDATE analytics_buckets SET observed_from=least(observed_from,${earliestRecovered}) WHERE kind='lifetime' AND bucket=${lifetimeAt}`,
    );
  }

  const state: RecoveryState = {
    completed: true,
    recoveredAt: now.toISOString(),
    cutoff: cutoff.toISOString(),
    earliestRecovered:
      earliestRecovered !== null
        ? (earliestRecovered as Date).toISOString()
        : null,
    sources,
  };
  await tx.execute(
    sql`INSERT INTO settings(key,value,updated_at) VALUES('analytics_recovery',${JSON.stringify(state)}::jsonb,now()) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=now()`,
  );
  return state;
}
