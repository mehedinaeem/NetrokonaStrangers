import { REPORT_REASONS } from '@nazrul-stranger/shared';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import { Brand } from '../components/Brand';
import { request, AdminError, type Staff, type Row, type Page } from './api';
import './admin.css';
import { GuestReviewDialog } from './GuestReviewDialog';
type Tab =
  | 'overview'
  | 'guests'
  | 'conversations'
  | 'reports'
  | 'bans'
  | 'analytics'
  | 'settings'
  | 'audit';
const tabs: Tab[] = [
  'overview',
  'guests',
  'conversations',
  'reports',
  'bans',
  'analytics',
  'settings',
  'audit',
];
const reasons = [...REPORT_REASONS, 'rules-violation'];
const title = (s: string) =>
  s
    .replace(/_/g, ' ')
    .replace(/([A-Z])/g, ' $1')
    .replace(/^./, (c) => c.toUpperCase());
function format(value: unknown): string {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'number')
    return Number.isInteger(value) ? value.toLocaleString() : value.toFixed(1);
  if (typeof value === 'string' && /^\d{4}-\d\d-\d\dT/.test(value))
    return new Date(value).toLocaleString();
  return String(value);
}
function Chart({
  rows,
  label,
  keyName,
  labelKey,
}: {
  rows: Row[];
  label: string;
  keyName: string;
  labelKey: string;
}) {
  const max = Math.max(1, ...rows.map((r) => Number(r[keyName] ?? 0)));
  return (
    <figure className="admin-chart">
      <figcaption>{label}</figcaption>
      {rows.length ? (
        <>
          <svg viewBox="0 0 640 180" role="img" aria-label={label}>
            <line
              x1="0"
              y1="150"
              x2="640"
              y2="150"
              stroke="currentColor"
              opacity=".2"
            />
            {rows.map((row, i) => {
              const w = 620 / rows.length;
              const h = (Number(row[keyName] ?? 0) / max) * 125;
              return (
                <g key={String(row[labelKey])}>
                  <rect
                    x={10 + i * w}
                    y={150 - h}
                    width={Math.max(2, w - 6)}
                    height={h}
                    fill="currentColor"
                  >
                    <title>
                      {String(row[labelKey])}: {format(row[keyName])}
                    </title>
                  </rect>
                  {(rows.length < 10 ||
                    i % Math.ceil(rows.length / 6) === 0) && (
                    <text
                      x={10 + i * w}
                      y="172"
                      fontSize="10"
                      fill="currentColor"
                    >
                      {String(row[labelKey]).slice(5, 13).replace('T', ' ')}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>
          <details>
            <summary>View chart data</summary>
            <ul>
              {rows.map((r) => (
                <li key={String(r[labelKey])}>
                  {String(r[labelKey])}: {format(r[keyName])}
                </li>
              ))}
            </ul>
          </details>
        </>
      ) : (
        <p>No recorded activity in this window.</p>
      )}
    </figure>
  );
}
export function AdminApp() {
  const [staff, setStaff] = useState<Staff | null>(null),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(''),
    [notice, setNotice] = useState('');
  const initial = window.location.pathname.split('/')[2];
  const [tab, setTab] = useState<Tab>(
    tabs.includes(initial as Tab) ? (initial as Tab) : 'overview',
  );
  const [page, setPage] = useState(1),
    [search, setSearch] = useState(''),
    [filter, setFilter] = useState('all'),
    [revision, setRevision] = useState(0);
  const [storedData, setData] = useState<Record<string, unknown> | null>(null),
    [storedResult, setResult] = useState<Page | null>(null),
    [selected, setSelected] = useState<Row | null>(null),
    [content, setContent] = useState<Row[] | null>(null),
    [contentOffset, setContentOffset] = useState(0),
    [purpose, setPurpose] = useState(false),
    [reason, setReason] = useState(reasons[0]!),
    [minutes, setMinutes] = useState(60),
    [pending, setPending] = useState(false);
  const [guestReviewId, setGuestReviewId] = useState<string | null>(null);
  const [loadedKey, setLoadedKey] = useState('');
  const queryKey = JSON.stringify([
    staff?.id,
    tab,
    page,
    search,
    filter,
    revision,
  ]);
  const data = loadedKey === queryKey ? storedData : null;
  const result = loadedKey === queryKey ? storedResult : null;
  const authGeneration = useRef(0);
  const contentGeneration = useRef(0);
  const [evidence, setEvidence] = useState<string | null>(null);
  const [caseContext, setCaseContext] = useState<{
    details: string | null;
    notes: Row[];
  } | null>(null);
  const [noteDraft, setNoteDraft] = useState('');
  const [settings, setSettings] = useState<Record<string, unknown> | null>(
    null,
  );
  const clearPrivate = useCallback(() => {
    authGeneration.current++;
    contentGeneration.current++;
    setEvidence(null);
    setCaseContext(null);
    setNoteDraft('');
    setStaff(null);
    setData(null);
    setResult(null);
    setGuestReviewId(null);
    setSelected(null);
    setContent(null);
    setSettings(null);
  }, []);
  const fail = useCallback(
    (e: unknown) => {
      if (e instanceof AdminError && e.status === 401) {
        clearPrivate();
        window.history.replaceState({}, '', '/admin/login');
      }
      setError(e instanceof Error ? e.message : 'Request failed.');
    },
    [clearPrivate],
  );
  useEffect(() => {
    let active = true;
    void request<Staff>('/session')
      .then((s) => {
        if (active) {
          setStaff(s);
          if (window.location.pathname === '/admin/login')
            window.history.replaceState({}, '', '/admin');
        }
      })
      .catch((e) => {
        if (active && e instanceof AdminError && e.status === 401)
          window.history.replaceState({}, '', '/admin/login');
        else if (active) fail(e);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [fail]);
  useEffect(() => {
    if (!staff) return;
    const timeout = setTimeout(
      () => {
        clearPrivate();
        setError('Your session expired. Sign in again.');
        window.history.replaceState({}, '', '/admin/login');
      },
      Math.max(0, new Date(staff.expiresAt).getTime() - Date.now()),
    );
    const timer = setInterval(() => {
      void request<Staff>('/session').catch(fail);
    }, 30000);
    return () => {
      clearTimeout(timeout);
      clearInterval(timer);
    };
  }, [staff, clearPrivate, fail]);
  useEffect(() => {
    const pop = () => {
      const next = window.location.pathname.split('/')[2];
      setTab(tabs.includes(next as Tab) ? (next as Tab) : 'overview');
      contentGeneration.current++;
      setEvidence(null);
      setCaseContext(null);
      setNoteDraft('');
      setGuestReviewId(null);
      setSelected(null);
      setContent(null);
    };
    window.addEventListener('popstate', pop);
    return () => window.removeEventListener('popstate', pop);
  }, []);
  useEffect(() => {
    if (!staff) return;
    let active = true;
    const generation = authGeneration.current;
    const endpoint =
      tab === 'overview' || tab === 'analytics' || tab === 'settings'
        ? '/' + tab
        : `/${tab}?page=${page}&search=${encodeURIComponent(search)}&filter=${filter}`;
    void request<Record<string, unknown>>(endpoint)
      .then((v) => {
        if (active && generation === authGeneration.current) {
          setLoadedKey(queryKey);
          if ('rows' in v) {
            setData(null);
            setSettings(null);
            const next = v as unknown as Page;
            setResult(next);
            setSelected((old) =>
              old ? (next.rows.find((r) => r.id === old.id) ?? old) : null,
            );
          } else {
            setResult(null);
            setData(v);
            if (tab === 'settings')
              setSettings(v.configured as Record<string, unknown>);
          }
        }
      })
      .catch((e) => {
        if (active) fail(e);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [staff, tab, page, search, filter, revision, fail, queryKey]);
  async function action(path: string, body: unknown) {
    if (!staff) return;
    setPending(true);
    setError('');
    setNotice('');
    try {
      await request(path, staff.csrf, body);
      setNotice('Saved.');
      setRevision((v) => v + 1);
      return true;
    } catch (e) {
      fail(e);
      return false;
    } finally {
      setPending(false);
    }
  }
  function navigate(next: Tab) {
    contentGeneration.current++;
    setEvidence(null);
    setCaseContext(null);
    setNoteDraft('');
    setTab(next);
    setPage(1);
    setSearch('');
    setFilter('all');
    contentGeneration.current++;
    setEvidence(null);
    setCaseContext(null);
    setNoteDraft('');
    setGuestReviewId(null);
    setSelected(null);
    setContent(null);
    setPurpose(false);
    setNotice('');
    window.history.pushState(
      {},
      '',
      `/admin/${next === 'overview' ? '' : next}`,
    );
  }
  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const input = new FormData(form);
    setPending(true);
    setError('');
    try {
      const s = await request<Staff>('/login', undefined, {
        username: input.get('username'),
        password: input.get('password'),
        ...(input.get('code') ? { code: input.get('code') } : {}),
      });
      form.reset();
      setStaff(s);
      window.history.replaceState({}, '', '/admin');
    } catch (e) {
      fail(e);
    } finally {
      setPending(false);
    }
  }
  async function readEvidence() {
    if (!staff || !selected || !purpose) return;
    const generation = ++contentGeneration.current;
    setPending(true);
    setEvidence(null);
    setCaseContext(null);
    setNoteDraft('');
    try {
      const v = await request<{ evidence: string | null }>(
        '/reports/evidence',
        staff.csrf,
        { id: selected.id, purpose: 'investigate_report' },
      );
      if (generation === contentGeneration.current)
        setEvidence(v.evidence ?? 'No submitted evidence.');
    } catch (e) {
      fail(e);
    } finally {
      setPending(false);
    }
  }
  async function readCaseContext() {
    if (!staff || !selected || !purpose) return;
    const generation = ++contentGeneration.current;
    setPending(true);
    setCaseContext(null);
    try {
      const data = await request<{ details: string | null; notes: Row[] }>(
        '/reports/context',
        staff.csrf,
        { id: selected.id, purpose: 'investigate_report' },
      );
      if (generation === contentGeneration.current) setCaseContext(data);
    } catch (e) {
      fail(e);
    } finally {
      setPending(false);
    }
  }
  async function readSaved(kind: 'messages' | 'security') {
    if (!staff || !selected || !purpose) return;
    const generation = ++contentGeneration.current;
    setPending(true);
    setContent(null);
    try {
      const result = await request<{ rows: Row[] }>(
        '/reports/saved-access',
        staff.csrf,
        {
          id: selected.id,
          purpose: 'investigate_report',
          kind,
          offset: contentOffset,
        },
      );
      if (generation === contentGeneration.current)
        setContent(
          kind === 'security'
            ? result.rows.map((row) => ({
                id: row.id ?? '',
                sentAt: row.lastActive ?? '',
                text: JSON.stringify(row),
              }))
            : result.rows,
        );
    } catch (e) {
      fail(e);
    } finally {
      setPending(false);
    }
  }
  async function readContent() {
    if (!staff || !selected || !purpose) return;
    const generation = ++contentGeneration.current;
    setPending(true);
    setContent(null);
    try {
      const v = await request<{ messages: Row[] }>(
        '/reports/content',
        staff.csrf,
        {
          id: selected.id,
          purpose: 'investigate_report',
          offset: contentOffset,
        },
      );
      if (generation === contentGeneration.current) setContent(v.messages);
    } catch (e) {
      fail(e);
    } finally {
      setPending(false);
    }
  }
  useEffect(() => {
    const timer = setInterval(() => {
      contentGeneration.current++;
      setContent(null);
      setEvidence(null);
      setCaseContext(null);
      setNoteDraft('');
    }, 60000);
    const hidden = () => {
      if (document.hidden) {
        setGuestReviewId(null);
        contentGeneration.current++;
        setContent(null);
        setEvidence(null);
        setCaseContext(null);
        setNoteDraft('');
      }
    };
    document.addEventListener('visibilitychange', hidden);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', hidden);
    };
  }, []);
  const canModerate =
    staff?.role === 'administrator' || staff?.role === 'moderator';
  if (!staff)
    return (
      <main className="staff-login" id="main">
        <Brand />
        <section>
          <p className="eyebrow">PRIVATE STAFF ACCESS</p>
          <h1>Keep the adda kind.</h1>
          <p>
            Use your staff credentials and authenticator. Guest chat never
            requires an account.
          </p>
          {error && (
            <p role="alert" className="staff-error">
              {error}
            </p>
          )}
          {loading ? (
            <p role="status">Checking session…</p>
          ) : (
            <form onSubmit={(e) => void login(e)}>
              <label>
                Staff username
                <input
                  name="username"
                  autoComplete="username"
                  required
                  maxLength={64}
                />
              </label>
              <label>
                Password
                <input
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  required
                  maxLength={128}
                />
              </label>
              <label>
                Authenticator code
                <input
                  name="code"
                  inputMode="numeric"
                  pattern="[0-9]{6}"
                  autoComplete="one-time-code"
                  maxLength={6}
                  aria-describedby="totp-help"
                />
              </label>
              <p id="totp-help" className="muted">
                Enter the current six-digit TOTP code. Enrollment and recovery
                are handled through the operator CLI.
              </p>
              <button className="button primary" disabled={pending}>
                {pending ? 'Signing in…' : 'Sign in'}
              </button>
            </form>
          )}
          <a href="/">← Back to home</a>
        </section>
      </main>
    );
  return (
    <div className="staff-shell">
      <aside className="staff-sidebar">
        <Brand />
        <p className="eyebrow">COMMUNITY CARE / STAFF</p>
        <nav aria-label="Administration">
          {tabs
            .filter((t) => t !== 'settings' || staff.role === 'administrator')
            .map((t) => (
              <button
                key={t}
                aria-current={tab === t ? 'page' : undefined}
                onClick={() => navigate(t)}
              >
                {title(t)}
              </button>
            ))}
        </nav>
        <div className="staff-identity">
          <strong>{staff.username}</strong>
          <span>
            {staff.role} ·{' '}
            {staff.totpEnabled ? '2FA enabled' : '2FA not enrolled'}
          </span>
          <button
            onClick={() =>
              void (async () => {
                try {
                  await request('/logout', staff.csrf, {});
                  clearPrivate();
                  window.history.replaceState({}, '', '/admin/login');
                } catch (e) {
                  fail(e);
                }
              })()
            }
          >
            Sign out
          </button>
        </div>
      </aside>
      <main id="main" className="staff-main">
        <header className="staff-heading">
          <div>
            <p className="eyebrow">NETROKONA STRANGERS / PRIVATE</p>
            <h1>{title(tab)}</h1>
          </div>
          <button
            className="button secondary"
            onClick={() => setRevision((v) => v + 1)}
          >
            Refresh
          </button>
        </header>
        <p className="staff-privacy">
          Session metadata only. Conversation content requires an open report,
          authorized purpose and an audit record.
        </p>
        {error && (
          <p role="alert" className="staff-error">
            {error}
          </p>
        )}
        {notice && (
          <p role="status" className="staff-notice">
            {notice}
          </p>
        )}
        {loadedKey !== queryKey && (
          <p role="status">Loading current records…</p>
        )}
        {tab === 'overview' && data && (
          <>
            <div className="staff-metrics">
              {[
                ['online', 'Online guests'],
                ['activeConversations', 'Active conversations'],
                ['waiting', 'Waiting guests'],
                ['todayConversations', 'Today’s conversations'],
                ['todayMessages', 'Today’s messages'],
                ['totalSessions', 'Anonymous sessions · retained period'],
                ['peakConcurrency', 'Peak online · this process'],
                ['averageDuration', 'Average completed duration · seconds'],
                ['pendingReports', 'Pending reports'],
              ].map(([key, label]) => (
                <article key={key}>
                  <span>{label}</span>
                  <strong>{format(data[key!])}</strong>
                </article>
              ))}
            </div>
            <section className="staff-panel">
              <h2>A small window. A clear purpose.</h2>
              <p>
                Counts come from live session state and retained database
                aggregates. Sessions are anonymous browser sessions, not unique
                people. Today uses UTC. Aggregate history starts{' '}
                {format(data.sinceDay)}; process metrics start{' '}
                {format(data.processSince)}.
              </p>
              <button className="text-link" onClick={() => navigate('reports')}>
                Open moderation queue →
              </button>
            </section>
          </>
        )}
        {tab === 'analytics' && data && (
          <>
            <p className="muted">{String(data.scope)}</p>
            <div className="staff-metrics">
              <article>
                <span>Peak concurrency · this process</span>
                <strong>{format(data.peakConcurrency)}</strong>
              </article>
              <article>
                <span>Mean matchmaking wait · seconds</span>
                <strong>{format(data.averageWaitSeconds)}</strong>
              </article>
              <article>
                <span>Measured waits</span>
                <strong>{format(data.waitSamples)}</strong>
              </article>
            </div>
            <div className="staff-charts">
              <Chart
                rows={data.weeks as Row[]}
                label="Weekly conversations · UTC weeks"
                keyName="conversations"
                labelKey="week"
              />
              <Chart
                rows={data.days as Row[]}
                label="Daily peak concurrent guests"
                keyName="peak_concurrency"
                labelKey="day"
              />
              <Chart
                rows={data.days as Row[]}
                label="Daily active anonymous sessions · last 28 days"
                keyName="active_guest_count"
                labelKey="day"
              />
              <Chart
                rows={data.days as Row[]}
                label="Daily conversations · weekly activity"
                keyName="chat_count"
                labelKey="day"
              />
              <Chart
                rows={data.days as Row[]}
                label="Daily messages"
                keyName="message_count"
                labelKey="day"
              />
              <Chart
                rows={data.hourly as Row[]}
                label="Hourly messages · this process"
                keyName="messages"
                labelKey="hour"
              />
              <Chart
                rows={data.days as Row[]}
                label="Completed conversation time · seconds per day"
                keyName="duration_seconds"
                labelKey="day"
              />
            </div>
            <section className="staff-panel">
              <h2>Report statistics</h2>
              {(data.reports as Row[]).length ? (
                <ul>
                  {(data.reports as Row[]).map((r, i) => (
                    <li key={i}>
                      {String(r.reason)} / {String(r.status)}: {format(r.count)}
                    </li>
                  ))}
                </ul>
              ) : (
                <p>No reports recorded.</p>
              )}
              <h2>Server performance · current process</h2>
              <dl className="staff-details">
                {Object.entries(data.server as Record<string, unknown>).map(
                  ([k, v]) => (
                    <div key={k}>
                      <dt>{title(k)}</dt>
                      <dd>{format(v)}</dd>
                    </div>
                  ),
                )}
              </dl>
            </section>
          </>
        )}
        {result && (
          <>
            <form
              className="staff-toolbar"
              onSubmit={(e) => {
                e.preventDefault();
                setPage(1);
                setSearch(
                  String(new FormData(e.currentTarget).get('search') ?? ''),
                );
              }}
            >
              <label>
                Search reference or reason
                <input
                  name="search"
                  key={tab}
                  maxLength={64}
                  placeholder="Internal reference…"
                />
              </label>
              <button className="button secondary">Search</button>
              <label>
                Filter
                <select
                  value={filter}
                  onChange={(e) => {
                    setFilter(e.target.value);
                    setPage(1);
                  }}
                >
                  {[
                    'all',
                    ...(tab === 'reports'
                      ? [
                          'open',
                          'resolved',
                          'critical',
                          'high',
                          'medium',
                          'low',
                        ]
                      : tab === 'guests'
                        ? ['active', 'banned']
                        : tab === 'audit'
                          ? []
                          : ['active']),
                  ].map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
              </label>
            </form>
            <div
              className="staff-table-wrap"
              tabIndex={0}
              role="region"
              aria-label={`${tab} records`}
            >
              <table className="staff-table">
                <thead>
                  <tr>
                    {result.rows[0] &&
                      Object.keys(result.rows[0]).map((k) => (
                        <th key={k} scope="col">
                          {title(k)}
                        </th>
                      ))}
                    {['reports', 'guests', 'bans'].includes(tab) && (
                      <th scope="col" className="staff-row-actions">
                        Actions
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {result.rows.map((row) => (
                    <tr key={String(row.id)}>
                      {Object.entries(row).map(([k, v]) => (
                        <td
                          key={k}
                          className={
                            k === 'id' || k.endsWith('_id') ? 'staff-ref' : ''
                          }
                        >
                          {format(v)}
                        </td>
                      ))}
                      {['reports', 'guests', 'bans'].includes(tab) && (
                        <td className="staff-row-actions">
                          <button
                            type="button"
                            className="text-link staff-review-trigger"
                            data-review-id={String(row.id)}
                            aria-label={`Review ${tab === 'guests' ? 'guest' : 'record'} ${row.id}`}
                            aria-haspopup={
                              tab === 'guests' ? 'dialog' : undefined
                            }
                            onClick={() => {
                              if (tab === 'guests') {
                                setGuestReviewId(String(row.id));
                                return;
                              }
                              contentGeneration.current++;
                              setEvidence(null);
                              setCaseContext(null);
                              setNoteDraft('');
                              setSelected(row);
                              setContent(null);
                              setContentOffset(0);
                              setPurpose(false);
                            }}
                          >
                            Review
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
              {!result.rows.length && (
                <p className="staff-empty">No matching records.</p>
              )}
            </div>
            <div className="staff-pagination">
              <button
                disabled={page === 1}
                onClick={() => setPage((p) => p - 1)}
              >
                ← Previous
              </button>
              <span>Page {page} · 25 per page</span>
              <button
                disabled={!result.hasNext}
                onClick={() => setPage((p) => p + 1)}
              >
                Next →
              </button>
            </div>
          </>
        )}
        {guestReviewId && (
          <GuestReviewDialog
            key={staff.id + guestReviewId}
            guestId={guestReviewId}
            staff={staff}
            onClose={() => setGuestReviewId(null)}
            onUpdated={() => setRevision((current) => current + 1)}
            onUnauthorized={fail}
          />
        )}
        {selected && ['reports', 'bans'].includes(tab) && (
          <section
            className="staff-panel staff-review"
            aria-label="Review selected record"
          >
            <div className="staff-heading">
              <h2>
                {tab === 'reports' ? 'Report review' : 'Session moderation'}
              </h2>
              <button
                onClick={() => {
                  contentGeneration.current++;
                  setEvidence(null);
                  setCaseContext(null);
                  setNoteDraft('');
                  setGuestReviewId(null);
                  setSelected(null);
                  setContent(null);
                }}
              >
                Close review
              </button>
            </div>
            <dl className="staff-details">
              {Object.entries(selected).map(([k, v]) => (
                <div key={k}>
                  <dt>{title(k)}</dt>
                  <dd>{format(v)}</dd>
                </div>
              ))}
            </dl>
            {canModerate && (
              <div className="staff-actions">
                {tab === 'reports' ? (
                  <>
                    <button
                      disabled={pending || selected.status !== 'open'}
                      onClick={() =>
                        void action('/reports/assign', { id: selected.id })
                      }
                    >
                      Assign to me
                    </button>
                    <label>
                      Severity
                      <select
                        id="report-severity"
                        key={String(selected.id) + String(selected.severity)}
                        defaultValue={String(selected.severity)}
                      >
                        {['low', 'medium', 'high', 'critical'].map((v) => (
                          <option key={v}>{v}</option>
                        ))}
                      </select>
                    </label>
                    <button
                      disabled={pending}
                      onClick={() =>
                        void action('/reports/triage', {
                          id: selected.id,
                          severity: (
                            document.getElementById(
                              'report-severity',
                            ) as HTMLSelectElement
                          ).value,
                        })
                      }
                    >
                      Update severity
                    </button>
                    <label>
                      Decision
                      <select id="report-decision" defaultValue="dismissed">
                        <option value="dismissed">
                          Dismiss · insufficient evidence
                        </option>
                        <option value="warned">
                          Resolve · rule violation recorded
                        </option>
                        <option value="restricted">
                          Temporary restriction · rule violation
                        </option>
                        <option value="banned">
                          Ban · reported rule violation
                        </option>
                      </select>
                    </label>
                    <label>
                      Restriction / ban duration
                      <select
                        value={minutes}
                        onChange={(e) => setMinutes(Number(e.target.value))}
                      >
                        <option value={15}>15 minutes</option>
                        <option value={60}>1 hour</option>
                        <option value={1440}>24 hours</option>
                        <option value={10080}>7 days</option>
                      </select>
                    </label>
                    <button
                      disabled={pending}
                      onClick={() =>
                        void action('/reports/decide', {
                          id: selected.id,
                          minutes,
                          decision: (
                            document.getElementById(
                              'report-decision',
                            ) as HTMLSelectElement
                          ).value,
                        })
                      }
                    >
                      Resolve report
                    </button>
                  </>
                ) : (
                  <>
                    <label>
                      Moderation reason
                      <select
                        value={reason}
                        onChange={(e) => setReason(e.target.value)}
                      >
                        {reasons.map((r) => (
                          <option key={r}>{r}</option>
                        ))}
                      </select>
                    </label>
                    <button
                      disabled={pending || Boolean(selected.revoked_at)}
                      onClick={() =>
                        void action('/bans/revoke', {
                          id: selected.id,
                          reason,
                        })
                      }
                    >
                      Revoke ban
                    </button>
                  </>
                )}
              </div>
            )}
            {tab === 'reports' && canModerate && (
              <div className="staff-content">
                <h3>Case evidence & retained content</h3>
                <p>
                  Evidence is voluntarily submitted text and can be edited or
                  fabricated; it is not a verified transcript. Only disclosed,
                  unexpired content can be retrieved. Each read is audited. No
                  live monitoring or unrestricted history is available.
                </p>
                <label className="staff-check">
                  <input
                    type="checkbox"
                    checked={purpose}
                    onChange={(e) => setPurpose(e.target.checked)}
                  />{' '}
                  I need this content to investigate this report.
                </label>
                <div className="staff-actions">
                  <button
                    disabled={!purpose || pending}
                    onClick={() => void readCaseContext()}
                  >
                    Read report details & notes
                  </button>
                  <button
                    disabled={!purpose || pending || !selected.has_evidence}
                    onClick={() => void readEvidence()}
                  >
                    Read submitted evidence
                  </button>
                  <button
                    disabled={!purpose || pending}
                    onClick={() => void readContent()}
                  >
                    Read retained messages · page {contentOffset / 50 + 1}
                  </button>
                  <button
                    disabled={
                      !purpose || pending || !selected.saved_conversation_id
                    }
                    onClick={() => void readSaved('messages')}
                  >
                    Read stored conversation · audited
                  </button>
                  {staff.role === 'administrator' && (
                    <>
                      <button
                        disabled={
                          !purpose || pending || !selected.target_identity_id
                        }
                        onClick={() => void readSaved('security')}
                      >
                        Investigate encrypted security log · audited
                      </button>
                      <button
                        disabled={
                          !purpose || pending || !selected.saved_conversation_id
                        }
                        onClick={() => {
                          if (
                            window.confirm(
                              'Delete this stored conversation for both participants?',
                            )
                          )
                            void action('/reports/saved-access', {
                              id: selected.id,
                              purpose: 'investigate_report',
                              kind: 'delete',
                            });
                        }}
                      >
                        Delete stored conversation
                      </button>
                      <button
                        disabled={pending || !selected.target_identity_id}
                        onClick={() => {
                          if (
                            window.confirm(
                              'Delete this anonymous identity, its history and security records?',
                            )
                          )
                            void action('/saved/delete-identity', {
                              id: selected.target_identity_id,
                              reason,
                            });
                        }}
                      >
                        Delete reported identity data
                      </button>
                    </>
                  )}
                  {staff.role === 'administrator' && (
                    <button
                      disabled={!purpose || pending}
                      onClick={() => {
                        if (
                          window.confirm(
                            'Permanently delete retained content for this reported conversation? This action is audited.',
                          )
                        )
                          void action('/reports/delete-content', {
                            id: selected.id,
                          });
                      }}
                    >
                      Delete case content
                    </button>
                  )}
                </div>
                {caseContext && (
                  <section>
                    <h4>User-submitted report details</h4>
                    <p>{caseContext.details ?? 'No details submitted.'}</p>
                    <h4>Moderator notes</h4>
                    {caseContext.notes.length ? (
                      caseContext.notes.map((note, i) => (
                        <blockquote key={i}>
                          <time>
                            {format(note.at)} · {String(note.authorId)}
                          </time>
                          <p>{String(note.text)}</p>
                        </blockquote>
                      ))
                    ) : (
                      <p>No moderator notes.</p>
                    )}
                  </section>
                )}
                <label>
                  Private moderator note (500 characters, maximum 10 per case)
                  <textarea
                    maxLength={500}
                    value={noteDraft}
                    onChange={(e) => setNoteDraft(e.target.value)}
                    placeholder="Record your reasoning. Do not paste conversations or personal information."
                  />
                </label>
                <button
                  disabled={!noteDraft.trim() || pending}
                  onClick={() =>
                    void action('/reports/notes', {
                      id: selected.id,
                      note: noteDraft.trim(),
                    }).then((saved) => {
                      if (saved) setNoteDraft('');
                    })
                  }
                >
                  Save moderator note
                </button>
                {evidence !== null && (
                  <blockquote>
                    <strong>
                      User-submitted evidence · voluntarily provided
                    </strong>
                    <p>{evidence}</p>
                  </blockquote>
                )}
                {content && (
                  <>
                    <p>
                      {content.length
                        ? 'Authorized retained messages'
                        : 'No unexpired retained messages available.'}
                    </p>
                    {content.map((m) => (
                      <blockquote key={String(m.id)}>
                        <time>{format(m.sentAt)}</time>
                        <p>{String(m.text)}</p>
                      </blockquote>
                    ))}
                    <div className="staff-pagination">
                      <button
                        disabled={contentOffset === 0}
                        onClick={() => {
                          setContentOffset((v) => v - 50);
                          setContent(null);
                        }}
                      >
                        Earlier page
                      </button>
                      <button
                        disabled={content.length < 50 || contentOffset >= 5000}
                        onClick={() => {
                          setContentOffset((v) => v + 50);
                          setContent(null);
                        }}
                      >
                        Later page
                      </button>
                    </div>
                  </>
                )}
              </div>
            )}
          </section>
        )}
        {tab === 'settings' && settings && data && (
          <form
            className="staff-panel staff-settings"
            onSubmit={(e) => {
              e.preventDefault();
              void action('/settings', settings);
            }}
          >
            <h2>Platform controls</h2>
            <p>
              Limits, maintenance, announcements and rules apply immediately.
              Retention changes apply on the next process restart and require
              operator-provisioned keys and acknowledgment. Existing consent is
              never silently widened.
            </p>
            <p className="muted">
              Effective retention: {JSON.stringify(data.effectiveRetention)}.
              Operator content-retention prerequisites:{' '}
              {data.canEnableRetention ? 'ready' : 'not configured'}.
            </p>
            {Object.entries(settings).map(([key, value]) => (
              <label key={key}>
                {title(key)}
                {typeof value === 'boolean' ? (
                  <input
                    type="checkbox"
                    checked={value}
                    onChange={(e) =>
                      setSettings({ ...settings, [key]: e.target.checked })
                    }
                  />
                ) : key === 'retentionMode' ? (
                  <select
                    value={String(value)}
                    onChange={(e) =>
                      setSettings({ ...settings, [key]: e.target.value })
                    }
                  >
                    <option value="disabled">
                      Disabled · ordinary text not stored
                    </option>
                    <option value="moderation">
                      Encrypted moderation · disclosed before chat
                    </option>
                  </select>
                ) : key === 'communityRules' || key === 'announcement' ? (
                  <textarea
                    value={String(value)}
                    maxLength={key === 'announcement' ? 500 : 2000}
                    onChange={(e) =>
                      setSettings({ ...settings, [key]: e.target.value })
                    }
                  />
                ) : (
                  <input
                    type="number"
                    required
                    value={Number(value)}
                    min={1}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        [key]: Number(e.target.value),
                      })
                    }
                  />
                )}
              </label>
            ))}
            <button className="button primary" disabled={pending}>
              Save configuration
            </button>
          </form>
        )}
      </main>
    </div>
  );
}
