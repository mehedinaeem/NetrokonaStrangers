import { useEffect, useRef, useState } from 'react';
import { AdminError, request } from './api';
type Counts = Record<string, number>;
type Summary = {
  counts: Counts | null;
  peak: number | null;
  complete: boolean;
};
type Dashboard = {
  timezone: string;
  generatedAt: string;
  range: { name: string; start: string; end: string; grain: string };
  coverage: {
    recordingFrom: string | null;
    detailFrom: string;
    hourlyDays: number;
    dailyDays: number;
    complete: boolean;
    note: string;
    legacy: {
      since: string | null;
      through: string | null;
      messages: number;
      sessions: number;
    };
  };
  capabilities: { read: boolean; returning: boolean };
  live: {
    online: number;
    waiting: number;
    activeConversations: number;
    peakConcurrency: number;
    open_reports: number;
    active_restrictions: number;
    processSince: string;
  };
  totals: Summary;
  periods: Record<string, Summary>;
  series: (Counts & { bucket: string })[];
  moderation: {
    reason: string;
    severity: string;
    status: string;
    count: number;
  }[];
  averages: { conversationSeconds: number | null; waitSeconds: number | null };
  server: {
    uptimeSeconds: number;
    rssBytes: number;
    heapBytes: number;
    eventLoopDelayMs: number;
    queryLatencyMs: number;
    database: {
      available: boolean;
      bytes: number | null;
      connections: number | null;
    };
    pendingWrites: number;
    writesAvailable: boolean;
    droppedAnalyticsBatches: number;
  };
};
const number = (value: number | null | undefined) =>
  value === null || value === undefined
    ? '—'
    : new Intl.NumberFormat('en-BD', { maximumFractionDigits: 1 }).format(
        value,
      );
const time = (value: string) =>
  new Date(value).toLocaleString('en-BD', {
    timeZone: 'Asia/Dhaka',
    dateStyle: 'medium',
    timeStyle: 'short',
  });
function Kpi({
  label,
  value,
  note,
  unit = '',
}: {
  label: string;
  value: number | null | undefined;
  note: string;
  unit?: string;
}) {
  return (
    <article className="analytics-kpi">
      <span>{label}</span>
      <strong>
        {number(value)}
        {value !== null && value !== undefined && unit && <small>{unit}</small>}
      </strong>
      <p>{note}</p>
    </article>
  );
}
function Chart({
  data,
  metric,
  label,
}: {
  data: Dashboard;
  metric: string;
  label: string;
}) {
  const rows = data.series;
  const max = Math.max(1, ...rows.map((row) => row[metric] ?? 0));
  return (
    <figure className="analytics-chart">
      <figcaption>
        {label}
        <small>
          Asia/Dhaka · {data.range.grain === 'hour' ? 'hourly' : 'daily'}{' '}
          observations
        </small>
      </figcaption>
      {!rows.length ? (
        <p className="analytics-empty">
          No recorded observations in this range.
        </p>
      ) : (
        <>
          <svg viewBox="0 0 640 190" role="img" aria-label={label}>
            <line
              x1="0"
              y1="150"
              x2="640"
              y2="150"
              stroke="currentColor"
              opacity=".2"
            />
            {rows.map((row, index) => {
              const width = 620 / rows.length;
              const height = ((row[metric] ?? 0) / max) * 125;
              return (
                <g key={row.bucket}>
                  <rect
                    x={10 + index * width}
                    y={150 - height}
                    width={Math.max(0.5, width - 3)}
                    height={height}
                    rx="2"
                    fill="currentColor"
                  >
                    <title>
                      {time(row.bucket)}: {number(row[metric])}
                    </title>
                  </rect>
                  {index % Math.max(1, Math.ceil(rows.length / 5)) === 0 && (
                    <text
                      x={10 + index * width}
                      y="175"
                      fill="currentColor"
                      fontSize="10"
                    >
                      {new Date(row.bucket).toLocaleString('en-BD', {
                        timeZone: 'Asia/Dhaka',
                        month: 'short',
                        day: 'numeric',
                        ...(data.range.grain === 'hour'
                          ? { hour: 'numeric' }
                          : {}),
                      })}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>
          <details>
            <summary>View aggregate data</summary>
            <div className="staff-table-wrap">
              <table className="staff-table">
                <thead>
                  <tr>
                    <th scope="col">Bangladesh time</th>
                    <th scope="col">{label}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.bucket}>
                      <td>{time(row.bucket)}</td>
                      <td>{number(row[metric])}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </>
      )}
    </figure>
  );
}
export function AnalyticsDashboard({
  revision,
  onUnauthorized,
}: {
  revision: number;
  onUnauthorized: (cause: unknown) => void;
}) {
  const [query, setQuery] = useState({ range: 'today', start: '', end: '' });
  const today = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Dhaka',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
  const [custom, setCustom] = useState(false);
  const [start, setStart] = useState(today);
  const [end, setEnd] = useState(today);
  const [tick, setTick] = useState(0);
  const [visible, setVisible] = useState(!document.hidden);
  const [snapshot, setSnapshot] = useState<{
    key: string;
    value: Dashboard;
  } | null>(null);
  const [failure, setFailure] = useState<{
    key: string;
    message: string;
  } | null>(null);
  const [exporting, setExporting] = useState(false);
  const exportController = useRef<AbortController | null>(null);
  const exports = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const key = JSON.stringify(query);
  const data = visible && snapshot?.key === key ? snapshot.value : null;
  const error = failure?.key === key ? failure.message : '';
  const params = new URLSearchParams({
    range: query.range,
    ...(query.range === 'custom' ? { start: query.start, end: query.end } : {}),
  }).toString();
  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    if (!visible) return;
    void request<Dashboard>(
      '/analytics?' + params,
      undefined,
      undefined,
      controller.signal,
    )
      .then((value) => {
        if (active) {
          setSnapshot({ key, value });
          setFailure(null);
        }
      })
      .catch((cause: unknown) => {
        if (!active || controller.signal.aborted) return;
        if (cause instanceof AdminError && cause.status === 401)
          onUnauthorized(cause);
        else
          setFailure({
            key,
            message:
              cause instanceof Error
                ? cause.message
                : 'Could not load analytics.',
          });
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [key, params, tick, revision, visible, onUnauthorized]);
  useEffect(() => {
    const urls = exports.current;
    const interval = setInterval(() => {
      if (!document.hidden) setTick((value) => value + 1);
    }, 20000);
    const change = () => {
      setVisible(!document.hidden);
      if (document.hidden) {
        exportController.current?.abort();
        setExporting(false);
        setSnapshot(null);
        setFailure(null);
        for (const [url, timer] of urls) {
          clearTimeout(timer);
          URL.revokeObjectURL(url);
        }
        urls.clear();
      }
    };
    document.addEventListener('visibilitychange', change);
    return () => {
      exportController.current?.abort();
      clearInterval(interval);
      document.removeEventListener('visibilitychange', change);
      for (const [url, timer] of urls) {
        clearTimeout(timer);
        URL.revokeObjectURL(url);
      }
      urls.clear();
    };
  }, []);
  async function download() {
    if (exporting || !data) return;
    const controller = new AbortController();
    exportController.current?.abort();
    exportController.current = controller;
    setExporting(true);
    try {
      const response = await fetch(
        '/api/admin/analytics?' + params + '&format=csv',
        {
          credentials: 'same-origin',
          cache: 'no-store',
          signal: controller.signal,
        },
      );
      if (!response.ok) throw new AdminError(response.status);
      const blob = await response.blob();
      if (controller.signal.aborted || document.hidden) return;
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `netrokona-analytics-${data.range.start}-${data.range.end}.csv`;
      link.click();
      exports.current.set(
        url,
        setTimeout(() => {
          URL.revokeObjectURL(url);
          exports.current.delete(url);
        }, 1000),
      );
    } catch (cause) {
      if (controller.signal.aborted) return;
      if (cause instanceof AdminError && cause.status === 401)
        onUnauthorized(cause);
      else
        setFailure({
          key,
          message: cause instanceof Error ? cause.message : 'Export failed.',
        });
    } finally {
      if (!controller.signal.aborted) setExporting(false);
    }
  }
  const counts = data?.totals.counts;
  return (
    <div className="analytics-dashboard">
      <section className="analytics-controls" aria-label="Analytics filters">
        <label>
          Date range
          <select
            aria-label="Analytics date range"
            value={custom ? 'custom' : query.range}
            onChange={(event) => {
              const range = event.target.value;
              setCustom(range === 'custom');
              if (range !== 'custom') setQuery({ range, start: '', end: '' });
            }}
          >
            {[
              ['today', 'Today'],
              ['yesterday', 'Yesterday'],
              ['7days', 'Last 7 days'],
              ['30days', 'Last 30 days'],
              ['custom', 'Custom range'],
              ['all', 'All time · recorded lifetime'],
            ].map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        {custom && (
          <form
            className="analytics-dates"
            onSubmit={(event) => {
              event.preventDefault();
              setQuery({ range: 'custom', start, end });
            }}
          >
            <label>
              From
              <input
                aria-label="Analytics start date"
                type="date"
                required
                value={start}
                max={end}
                min="2020-01-01"
                onChange={(event) => setStart(event.target.value)}
              />
            </label>
            <label>
              Through
              <input
                aria-label="Analytics end date"
                type="date"
                required
                value={end}
                min={start}
                max={today}
                onChange={(event) => setEnd(event.target.value)}
              />
            </label>
            <button>Apply</button>
          </form>
        )}
        <button disabled={!data || exporting} onClick={() => void download()}>
          {exporting ? 'Exporting…' : 'Export aggregate CSV'}
        </button>
        <span className="analytics-zone">Asia/Dhaka · refreshes every 20s</span>
      </section>
      {error && (
        <div className="staff-error" role="alert">
          {error}{' '}
          <button onClick={() => setTick((value) => value + 1)}>
            Retry analytics
          </button>
        </div>
      )}
      {!data && !error && <p role="status">Loading platform analytics…</p>}
      {data && (
        <>
          <div className="analytics-status">
            <span className="analytics-live">Live platform</span>
            <span>Updated {time(data.generatedAt)}</span>
            <span>
              {data.coverage.complete
                ? 'Recorded window'
                : 'Partial / unavailable history'}
            </span>
          </div>
          <p className="analytics-coverage" role="note">
            {data.coverage.recordingFrom ? (
              <>
                Recording since {time(data.coverage.recordingFrom)}. Earlier
                history is unavailable.
              </>
            ) : (
              'Historical tracking has not started.'
            )}
            {!data.coverage.complete &&
              ' This range includes only its recorded, retained portion.'}
            {data.range.name === 'all' &&
              ' Charts show retained detail; lifetime totals include expired detail.'}
          </p>
          <div className="analytics-kpis">
            <Kpi
              label="Online guests"
              value={data.live.online}
              note="Unique active guest sessions now"
            />
            <Kpi
              label="Waiting"
              value={data.live.waiting}
              note="Current matchmaking queue"
            />
            <Kpi
              label="Active conversations"
              value={data.live.activeConversations}
              note="Live server-authoritative pairs"
            />
            <Kpi
              label="Peak concurrent guests"
              value={data.totals.peak}
              note="Observed maximum in selected range"
            />
          </div>
          <h2>
            Traffic & sessions{' '}
            <small>
              {data.range.start} — {data.range.end}
            </small>
          </h2>
          <div className="analytics-kpis">
            <Kpi
              label="Website visits"
              value={counts?.visits}
              note="HTML page loads; refreshes count, not unique people"
            />
            <Kpi
              label="Anonymous sessions"
              value={counts?.guest_sessions}
              note="New session records; reconnects and renewals excluded"
            />
            <Kpi
              label="New sessions"
              value={counts?.new_sessions}
              note="Fresh cookies; people are not identified"
            />
            <Kpi
              label="Returning sessions"
              value={
                data.capabilities.returning ? counts?.returning_sessions : null
              }
              note="Validated Saved Strangers returning cookies only"
            />
          </div>
          <h2>Message delivery</h2>
          <div className="analytics-kpis">
            <Kpi
              label="Sent / accepted"
              value={counts?.accepted_messages}
              note="Unique server-accepted messages, excluding retries"
            />
            <Kpi
              label="Delivered"
              value={counts?.delivered_messages}
              note="Recipient application acknowledgements; not read"
            />
            <Kpi
              label="Read"
              value={data.capabilities.read ? counts?.read_messages : null}
              note="Explicit Saved Strangers read actions only"
            />
            <Kpi
              label="Completed with messages"
              value={counts?.successful_conversations}
              note="Ended conversations with at least one accepted message"
            />
          </div>
          <div className="analytics-periods">
            {[
              ['today', 'Today'],
              ['week', 'This week'],
              ['month', 'This month'],
              ['lifetime', 'Recorded lifetime'],
            ].map(([key, label]) => (
              <article key={key}>
                <span>{label} messages</span>
                <strong>
                  {number(data.periods[key!]!.counts?.accepted_messages)}
                </strong>
                <small>
                  {data.periods[key!]!.complete
                    ? 'Recorded window'
                    : 'Observed portion only'}
                </small>
              </article>
            ))}
          </div>
          <div className="analytics-charts">
            <Chart
              data={data}
              metric="accepted_messages"
              label="Accepted messages"
            />
            <Chart
              data={data}
              metric="guest_sessions"
              label="Anonymous sessions"
            />
            <Chart
              data={data}
              metric="delivered_messages"
              label="Recipient deliveries"
            />
            <figure className="analytics-chart">
              <figcaption>
                Device usage
                <small>
                  Coarse categories per visit · no identifiers or fingerprints
                </small>
              </figcaption>
              {!counts || !counts.visits ? (
                <p className="analytics-empty">
                  No recorded device observations.
                </p>
              ) : (
                ['mobile', 'desktop', 'tablet', 'unknown'].map((device) => (
                  <div className="analytics-device" key={device}>
                    <span>{device}</span>
                    <meter
                      min={0}
                      max={counts.visits}
                      value={counts[device + '_visits'] ?? 0}
                    />
                    <strong>{number(counts[device + '_visits'])}</strong>
                  </div>
                ))
              )}
            </figure>
          </div>
          <h2>Matchmaking & moderation</h2>
          <div className="analytics-kpis">
            <Kpi
              label="Successful pairings"
              value={counts?.conversations_started}
              note="New conversations; resumed pairs excluded"
            />
            <Kpi
              label="Unsuccessful attempts"
              value={counts?.failed_matches}
              note="Queue timeout, cancellation or waiting disconnect"
            />
            <Kpi
              label="Average conversation"
              value={data.averages.conversationSeconds}
              unit="s"
              note="Completed observed durations; not fabricated restart time"
            />
            <Kpi
              label="Average matching wait"
              value={data.averages.waitSeconds}
              unit="s"
              note={`${number(counts?.wait_samples)} successful queue wait samples`}
            />
            <Kpi
              label="Reports created"
              value={counts?.reports}
              note="Persistent aggregate for selected range"
            />
            <Kpi
              label="Reports resolved"
              value={counts?.resolved_reports}
              note="Committed audited moderation decisions"
            />
            <Kpi
              label="Restrictions issued"
              value={counts?.restrictions}
              note="Session restrictions, including automatic controls"
            />
            <Kpi
              label="Open reports now"
              value={data.live.open_reports}
              note={`${number(data.live.active_restrictions)} active restrictions now`}
            />
          </div>
          <details className="analytics-notes">
            <summary>Retained report breakdown</summary>
            {data.moderation.length ? (
              <div className="staff-table-wrap">
                <table className="staff-table">
                  <thead>
                    <tr>
                      <th>Reason</th>
                      <th>Severity</th>
                      <th>Status</th>
                      <th>Count</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.moderation.map((row, index) => (
                      <tr key={index}>
                        <td>{row.reason}</td>
                        <td>{row.severity}</td>
                        <td>{row.status}</td>
                        <td>{number(row.count)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p>No unexpired reports in this date range.</p>
            )}
            <p>
              Only reports still within their retention period appear here;
              lifetime counts survive expiry.
            </p>
          </details>
          <h2>Server & database</h2>
          <div className="analytics-kpis">
            <Kpi
              label="Server uptime"
              value={data.server.uptimeSeconds / 3600}
              unit="h"
              note="Current dyno process"
            />
            <Kpi
              label="Memory · RSS"
              value={data.server.rssBytes / 1048576}
              unit="MB"
              note={`Heap ${number(data.server.heapBytes / 1048576)} MB`}
            />
            <Kpi
              label="Event loop delay"
              value={data.server.eventLoopDelayMs}
              unit="ms"
              note={`Analytics query ${number(data.server.queryLatencyMs)} ms`}
            />
            <Kpi
              label="Database size"
              value={
                data.server.database.bytes === null
                  ? null
                  : data.server.database.bytes / 1048576
              }
              unit="MB"
              note={`${number(data.server.database.connections)} database connections`}
            />
          </div>
          <p
            className={
              data.server.writesAvailable ? 'analytics-health' : 'staff-error'
            }
            role="status"
          >
            {data.server.writesAvailable
              ? 'Database writes available'
              : 'Database writes paused'}{' '}
            · {number(data.server.pendingWrites)} queued writes ·{' '}
            {number(data.server.droppedAnalyticsBatches)} uncommitted
            operational batches this process
          </p>
          <details className="analytics-notes">
            <summary>Data coverage & measurement definitions</summary>
            <p>{data.coverage.note}</p>
            <p>
              Recording began:{' '}
              {data.coverage.recordingFrom
                ? time(data.coverage.recordingFrom)
                : 'Not recorded yet'}
              . Hourly detail: {data.coverage.hourlyDays} days; daily detail:{' '}
              {data.coverage.dailyDays} days. Lifetime aggregate counters have
              no visitor identifiers and survive detail expiry.
            </p>
            <p>
              Bangladesh time is used for filters and charts; timestamps are
              stored in UTC. Weeks start Monday; month counters use calendar
              months. Missing earlier data is not treated as zero. Buffered
              views/queue events can lag five seconds. Read and
              returning-session detection are unavailable in transient mode.
            </p>
            <p>
              Legacy retained UTC totals:{' '}
              {number(data.coverage.legacy.messages)} messages /{' '}
              {number(data.coverage.legacy.sessions)} sessions;{' '}
              {data.coverage.legacy.since ?? 'no older data'} —{' '}
              {data.coverage.legacy.through ?? '—'}. They overlap the new
              counters and must not be added to them.
            </p>
          </details>
        </>
      )}
    </div>
  );
}
