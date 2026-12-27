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
  'dur_under_30s',
  'dur_30_60s',
  'dur_1_5m',
  'dur_5_15m',
  'dur_15_30m',
  'dur_30_60m',
  'dur_over_60m',
  'geo_domestic_visits',
  'geo_international_visits',
  'geo_unknown_visits',
  'geo_domestic_conversations',
  'geo_international_conversations',
  'geo_unknown_conversations',
  'os_android',
  'os_ios',
  'os_windows',
  'os_linux',
  'os_macos',
  'os_other',
  'browser_chrome',
  'browser_safari',
  'browser_firefox',
  'browser_edge',
  'browser_samsung',
  'browser_opera',
  'browser_facebook',
  'browser_messenger',
  'browser_other',
  'screen_small',
  'screen_medium',
  'screen_large',
  'screen_desktop',
  'screen_wide',
  'mode_pwa',
  'mode_browser',
] as const;
export type Metric = (typeof metricNames)[number];
export type Counts = Record<Metric, number>;
export type Delta = Partial<Counts>;
export type BucketExtremes = {
  peakConcurrency?: number;
  longestDurationSeconds?: number;
  maxConversationMessages?: number;
};
export const emptyCounts = (): Counts =>
  Object.fromEntries(metricNames.map((key) => [key, 0])) as Counts;
export const dayAt = (at: number) =>
  new Date(at + 6 * 3600000).toISOString().slice(0, 10);
export const midnight = (day: string) => new Date(day + 'T00:00:00+06:00');
export const hourAt = (at: number) =>
  new Date(Math.floor(at / 3600000) * 3600000);
export const dhakaHourOf = (date: Date) => (date.getUTCHours() + 6) % 24;
export const dhakaWeekdayOf = (date: Date) => {
  // 0 = Monday .. 6 = Sunday in Asia/Dhaka
  const day = new Date(date.getTime() + 6 * 3600000).getUTCDay();
  return (day + 6) % 7;
};
export const lifetimeAt = new Date('2000-01-01T00:00:00Z');
export function deviceCategory(
  agent: string,
): 'mobile' | 'desktop' | 'tablet' | 'unknown' {
  const value = agent.slice(0, 512);
  if (/iPad|Tablet|Android(?!.*Mobile)/i.test(value)) return 'tablet';
  if (/Mobile|iPhone|iPod|Android/i.test(value)) return 'mobile';
  if (/Windows|Macintosh|Mac OS X|X11|Linux|CrOS/i.test(value))
    return 'desktop';
  return 'unknown';
}
export function osCategory(
  agent: string,
): 'android' | 'ios' | 'windows' | 'linux' | 'macos' | 'other' {
  const value = agent.slice(0, 512);
  if (/Android/i.test(value)) return 'android';
  if (/iPhone|iPad|iPod|CPU (?:iPhone )?OS/i.test(value)) return 'ios';
  if (/Windows/i.test(value)) return 'windows';
  if (/Macintosh|Mac OS X/i.test(value)) return 'macos';
  if (/Linux|X11|Ubuntu|Fedora|CrOS/i.test(value)) return 'linux';
  return 'other';
}
export function browserCategory(
  agent: string,
):
  | 'messenger'
  | 'facebook'
  | 'samsung'
  | 'edge'
  | 'opera'
  | 'firefox'
  | 'chrome'
  | 'safari'
  | 'other' {
  const value = agent.slice(0, 512);
  if (
    /FBAN\/Messenger|FB_IAB\/MESSENGER|Orca-Android|MessengerForiOS|MessengerLite/i.test(
      value,
    )
  )
    return 'messenger';
  if (/FBAN\/|FBAV\/|FB_IAB\/|FBIOS|FBBV\//i.test(value)) return 'facebook';
  if (/SamsungBrowser\//i.test(value)) return 'samsung';
  if (/Edg\/|EdgA\/|EdgiOS\//i.test(value)) return 'edge';
  if (/OPR\/|Opera/i.test(value)) return 'opera';
  if (/Firefox\/|FxiOS\//i.test(value)) return 'firefox';
  if (/Chrome\/|CriOS\//i.test(value)) return 'chrome';
  if (/Safari\//i.test(value)) return 'safari';
  return 'other';
}
export const durationBins = [
  { key: 'dur_under_30s', label: '< 30s', min: 0, max: 30 },
  { key: 'dur_30_60s', label: '30s – 1m', min: 30, max: 60 },
  { key: 'dur_1_5m', label: '1 – 5m', min: 60, max: 300 },
  { key: 'dur_5_15m', label: '5 – 15m', min: 300, max: 900 },
  { key: 'dur_15_30m', label: '15 – 30m', min: 900, max: 1800 },
  { key: 'dur_30_60m', label: '30 – 60m', min: 1800, max: 3600 },
  { key: 'dur_over_60m', label: '60m+', min: 3600, max: 7200 },
] as const;
export type DurationBinKey = (typeof durationBins)[number]['key'];
export function durationBin(seconds: number): DurationBinKey {
  const s = Math.max(0, seconds);
  if (s < 30) return 'dur_under_30s';
  if (s < 60) return 'dur_30_60s';
  if (s < 300) return 'dur_1_5m';
  if (s < 900) return 'dur_5_15m';
  if (s < 1800) return 'dur_15_30m';
  if (s < 3600) return 'dur_30_60m';
  return 'dur_over_60m';
}
export function histogramMedian(counts: Partial<Counts>): number | null {
  const total = durationBins.reduce(
    (sum, bin) => sum + (counts[bin.key] ?? 0),
    0,
  );
  if (total <= 0) return null;
  const target = total / 2;
  let cumulative = 0;
  for (const bin of durationBins) {
    const count = counts[bin.key] ?? 0;
    if (cumulative + count >= target && count > 0) {
      const fraction = (target - cumulative) / count;
      return Math.round(bin.min + fraction * (bin.max - bin.min));
    }
    cumulative += count;
  }
  return durationBins[durationBins.length - 1]!.min;
}
