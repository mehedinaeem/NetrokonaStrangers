import { useEffect, useId, useRef, useState } from 'react';
import { REPORT_REASONS } from '@nazrul-stranger/shared';
import { Icon } from '../components/Icon';
import { AdminError, request, type Page, type Row, type Staff } from './api';

function label(key: string) {
  return key.replace(/_/g, ' ').replace(/([A-Z])/g, ' $1');
}
function value(data: Row[string]) {
  if (data === null) return '—';
  if (typeof data === 'boolean') return data ? 'Yes' : 'No';
  if (typeof data === 'string' && /^\d{4}-\d\d-\d\dT/.test(data))
    return new Date(data).toLocaleString();
  return String(data);
}
export function GuestReviewDialog({
  guestId,
  staff,
  onClose,
  onUpdated,
  onUnauthorized,
}: {
  guestId: string;
  staff: Staff;
  onClose: () => void;
  onUpdated: () => void;
  onUnauthorized: (error: unknown) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const alive = useRef(false);
  const busy = useRef(false);
  const heading = useId();
  const [guest, setGuest] = useState<Row | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [revision, setRevision] = useState(0);
  const [pending, setPending] = useState(false);
  const [reason, setReason] = useState<string>(REPORT_REASONS[0]!);
  const [minutes, setMinutes] = useState(60);
  const canModerate =
    staff.role === 'administrator' || staff.role === 'moderator';
  useEffect(() => {
    const element = dialog.current;
    const previous = document.activeElement;
    alive.current = true;
    element?.showModal();
    return () => {
      alive.current = false;
      element?.close();
      if (previous instanceof HTMLElement && previous.isConnected)
        previous.focus({ preventScroll: true });
      else {
        const replacement = Array.from(
          document.querySelectorAll<HTMLElement>('.staff-review-trigger'),
        ).find((element) => element.dataset.reviewId === guestId);
        (
          replacement ??
          document.querySelector<HTMLElement>(
            '.staff-sidebar [aria-current="page"]',
          )
        )?.focus({ preventScroll: true });
      }
    };
  }, [guestId]);
  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => {
      if (!active) return;
      controller.abort();
      setError('Loading guest details timed out. Please try again.');
      setLoading(false);
    }, 12000);
    void request<Page>(
      `/guests?page=1&search=${encodeURIComponent(guestId)}&filter=all`,
      undefined,
      undefined,
      controller.signal,
    )
      .then((page) => {
        if (!active || controller.signal.aborted) return;
        const row = page.rows.find((item) => item.id === guestId);
        if (!row) throw new Error('This guest session is no longer available.');
        setGuest(row);
        setLoading(false);
      })
      .catch((cause: unknown) => {
        if (!active || controller.signal.aborted) return;
        if (cause instanceof AdminError && cause.status === 401)
          onUnauthorized(cause);
        else
          setError(
            cause instanceof Error
              ? cause.message
              : 'Could not load guest details.',
          );
        setLoading(false);
      })
      .finally(() => {
        window.clearTimeout(timeout);
      });
    return () => {
      active = false;
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [guestId, revision, onUnauthorized]);
  function refreshDetails() {
    setLoading(true);
    setGuest(null);
    setError('');
    setRevision((current) => current + 1);
  }
  async function restrict() {
    if (!guest || !canModerate || busy.current) return;
    busy.current = true;
    setPending(true);
    setError('');
    setNotice('');
    try {
      await request('/bans', staff.csrf, { guestId, minutes, reason });
      if (!alive.current) return;
      setNotice('Session restriction saved.');
      onUpdated();
      refreshDetails();
    } catch (cause) {
      if (!alive.current) return;
      if (cause instanceof AdminError && cause.status === 401)
        onUnauthorized(cause);
      else
        setError(
          cause instanceof Error
            ? cause.message
            : 'Could not restrict this session.',
        );
    } finally {
      busy.current = false;
      if (alive.current) setPending(false);
    }
  }
  return (
    <dialog
      ref={dialog}
      className="staff-review-dialog"
      aria-labelledby={heading}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target !== event.currentTarget) return;
        const bounds = event.currentTarget.getBoundingClientRect();
        if (
          event.clientX < bounds.left ||
          event.clientX > bounds.right ||
          event.clientY < bounds.top ||
          event.clientY > bounds.bottom
        )
          onClose();
      }}
    >
      <header className="staff-review-header">
        <div>
          <p className="eyebrow">GUEST SESSION</p>
          <h2 id={heading}>Guest review</h2>
        </div>
        <button
          type="button"
          className="staff-review-close"
          onClick={onClose}
          aria-label="Close guest review"
          autoFocus
        >
          <Icon name="close" />
        </button>
      </header>
      <div className="staff-review-body">
        <p className="muted">
          Session metadata only. Conversation content can only be reviewed
          through an authorized open report.
        </p>
        {loading && <p role="status">Loading guest details…</p>}
        {error && (
          <p className="staff-error" role="alert">
            {error}
          </p>
        )}
        {notice && (
          <p className="staff-notice" role="status">
            {notice}
          </p>
        )}
        {!loading && !guest && (
          <button type="button" onClick={refreshDetails}>
            Try again
          </button>
        )}
        {guest && (
          <>
            <dl className="staff-details">
              {Object.entries(guest).map(([key, data]) => (
                <div key={key}>
                  <dt>{label(key)}</dt>
                  <dd>{value(data)}</dd>
                </div>
              ))}
            </dl>
            <button type="button" disabled={pending} onClick={refreshDetails}>
              Refresh details
            </button>
            {canModerate ? (
              <form
                className="staff-review-moderation"
                onSubmit={(event) => {
                  event.preventDefault();
                  void restrict();
                }}
              >
                <h3>Session moderation</h3>
                <label>
                  Moderation reason
                  <select
                    value={reason}
                    disabled={pending}
                    onChange={(event) => setReason(event.target.value)}
                  >
                    {[...REPORT_REASONS, 'rules-violation'].map((item) => (
                      <option key={item}>{item}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Restriction duration
                  <select
                    value={minutes}
                    disabled={pending}
                    onChange={(event) => setMinutes(Number(event.target.value))}
                  >
                    <option value={15}>15 minutes</option>
                    <option value={60}>1 hour</option>
                    <option value={1440}>24 hours</option>
                    <option value={10080}>7 days</option>
                  </select>
                </label>
                <button className="button primary" disabled={pending}>
                  {pending ? 'Restricting session…' : 'Restrict session'}
                </button>
              </form>
            ) : (
              <p className="muted">
                Read-only access. Your role cannot restrict sessions.
              </p>
            )}
          </>
        )}
      </div>
    </dialog>
  );
}
