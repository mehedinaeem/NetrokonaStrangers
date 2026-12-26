import { useCallback, useEffect, useRef, useState } from 'react';
import {
  REPORT_REASONS,
  reportCategoryLabels,
  savedListSchema,
  savedHistorySchema,
  savedMessagesSchema,
  type SavedList,
  type SavedHistory,
  type SavedMessages,
  type ReportReason,
} from '@nazrul-stranger/shared';
import { useCopy } from '../lib/i18n';
import { savedRequest, useSavedSession } from '../lib/saved-api';
import { usePolicy } from '../lib/usePolicy';
import type { ChatController } from '../lib/useChat';
export function Saved({
  chat,
  onConnect,
}: {
  chat: ChatController;
  onConnect?: () => void;
}) {
  const t = useCopy();
  const { session, error: sessionError } = useSavedSession();
  const { policy } = usePolicy();
  const [list, setList] = useState<SavedList>({
      strangers: [],
      invitations: [],
    }),
    [history, setHistory] = useState<SavedHistory>({ conversations: [] });
  const [messages, setMessages] = useState<SavedMessages | null>(null),
    [selected, setSelected] = useState<string | null>(null),
    [historyPeer, setHistoryPeer] = useState<string | null>(null),
    [offset, setOffset] = useState(0);
  const [nickname, setNickname] = useState(''),
    [contact, setContact] = useState(''),
    [reason, setReason] = useState<ReportReason>('harassment'),
    [pending, setPending] = useState(false),
    [feedback, setFeedback] = useState('');
  const generation = useRef(0);
  const csrf = session?.csrf;
  const clearContent = useCallback(() => {
    generation.current++;
    setMessages(null);
    setSelected(null);
    setHistoryPeer(null);
    setOffset(0);
  }, []);
  const refresh = useCallback(async () => {
    if (!session?.id) return;
    const [a, b] = await Promise.all([
      savedRequest('/strangers'),
      savedRequest('/conversations'),
    ]);
    setList(savedListSchema.parse(a));
    setHistory(savedHistorySchema.parse(b));
  }, [session?.id]);
  useEffect(() => {
    let active = true;
    const update = () => {
      if (document.visibilityState === 'visible')
        void refresh().catch((e) => {
          if (active) setFeedback(e.message);
        });
    };
    update();
    const timer = setInterval(update, 10000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [refresh]);
  useEffect(() => {
    const hide = () => {
      if (document.visibilityState === 'hidden') clearContent();
    };
    const invalidate = () => {
      generation.current++;
    };
    document.addEventListener('visibilitychange', hide);
    window.addEventListener('blur', clearContent);
    return () => {
      invalidate();
      document.removeEventListener('visibilitychange', hide);
      window.removeEventListener('blur', clearContent);
    };
  }, [clearContent]);
  useEffect(() => {
    if (chat.room) window.location.hash = '/chat';
  }, [chat.room]);
  async function act(path: string, body: unknown) {
    if (pending) return;
    setPending(true);
    setFeedback('');
    try {
      await savedRequest(path, csrf, body);
      await refresh();
      setFeedback(t('Done.', 'সম্পন্ন।'));
    } catch (e) {
      setFeedback(e instanceof Error ? e.message : 'Request failed.');
    } finally {
      setPending(false);
    }
  }
  async function openHistory(id: string, nextOffset = 0) {
    const current = ++generation.current;
    setMessages(null);
    setSelected(id);
    setOffset(nextOffset);
    try {
      const value = savedMessagesSchema.parse(
        await savedRequest(`/messages/${id}?offset=${nextOffset}`),
      );
      if (
        current === generation.current &&
        document.visibilityState === 'visible'
      )
        setMessages(value);
    } catch (e) {
      if (current === generation.current)
        setFeedback(e instanceof Error ? e.message : 'Request failed.');
    }
  }
  const selectedConversation = history.conversations.find(
    (c) => c.id === selected,
  );
  const expiryFeedback = t(
    'Returning access expired. Start a new chat.',
    'ফিরে আসার মেয়াদ শেষ। নতুন আড্ডা শুরু করুন।',
  );
  useEffect(() => {
    if (!session?.expiresAt) return;
    let stopped = false;
    const check = () => {
      if (stopped) return;
      const now = Date.now();
      if (now >= new Date(session.expiresAt!).getTime()) {
        stopped = true;
        clearContent();
        setList({ strangers: [], invitations: [] });
        setHistory({ conversations: [] });
        setContact('');
        setNickname('');
        setFeedback(expiryFeedback);
      } else if (
        selectedConversation &&
        now >= new Date(selectedConversation.expiresAt).getTime()
      ) {
        stopped = true;
        clearContent();
      }
    };
    check();
    const timer = setInterval(check, 1000);
    return () => clearInterval(timer);
  }, [session?.expiresAt, selectedConversation, clearContent, expiryFeedback]);
  const peerHistory = historyPeer
    ? history.conversations.filter((c) => c.peer === historyPeer)
    : [];
  const nameOf = (id: string) =>
    list.strangers.find((s) => s.id === id)?.nickname ||
    t('Stranger', 'আলাপসঙ্গী');
  return (
    <main id="main" tabIndex={-1} className="page-width saved-page">
      <div className="saved-header">
        <h1>{t('Saved Strangers', 'সংরক্ষিত আলাপসঙ্গী')}</h1>
        {session?.enabled && session.id && !chat.connected && (
          <button
            className="button primary"
            disabled={chat.busy || !policy}
            onClick={() => {
              onConnect?.();
              if (policy) void chat.start([], policy.version, false);
            }}
          >
            {t('Connect', 'সংযুক্ত হোন')}
          </button>
        )}
      </div>
      {(feedback || sessionError) && (
        <p role="status" className="feedback">
          {feedback || sessionError}
        </p>
      )}
      {!session ? (
        <p role="status">{t('Loading…', 'লোড হচ্ছে…')}</p>
      ) : !session.enabled ? (
        <p className="saved-empty">
          {t('Saved Strangers is not enabled.', 'সংরক্ষিত আলাপসঙ্গী চালু নেই।')}{' '}
          <a href="#/">{t('Home', 'হোম')}</a>
        </p>
      ) : !session.id ? (
        <div className="saved-empty-block">
          <p className="saved-empty">
            {t('No saved strangers yet.', 'এখনও কেউ সংরক্ষিত নেই।')}
          </p>
          <a className="button primary" href="#/">
            {t('Start chat', 'আড্ডা শুরু করুন')}
          </a>
        </div>
      ) : (
        <>
          {list.invitations.map((i) => (
            <section className="saved-invitation" key={i.id}>
              <p>
                <strong>{nameOf(i.strangerId)}</strong> ·{' '}
                {t('Chat invite', 'আড্ডার আমন্ত্রণ')}
              </p>
              <div className="saved-actions">
                <button
                  className="button primary"
                  disabled={pending || !chat.connected}
                  onClick={() =>
                    void act('/invitations', { id: i.id, accept: true })
                  }
                >
                  {t('Accept', 'গ্রহণ করুন')}
                </button>
                <button
                  className="text-link"
                  disabled={pending}
                  onClick={() =>
                    void act('/invitations', { id: i.id, accept: false })
                  }
                >
                  {t('Decline', 'না')}
                </button>
              </div>
            </section>
          ))}
          <section aria-label={t('Saved Strangers', 'সংরক্ষিত আলাপসঙ্গী')}>
            {!list.strangers.length ? (
              <p className="saved-empty">
                {t('No saved strangers yet.', 'এখনও কেউ সংরক্ষিত নেই।')}
              </p>
            ) : (
              <div className="saved-grid">
                {list.strangers.map((s) => {
                  const chats = history.conversations.filter(
                    (c) => c.peer === s.id,
                  );
                  return (
                    <article className="saved-card" key={s.id}>
                      <h3>
                        {s.nickname || t('Stranger', 'আলাপসঙ্গী')}{' '}
                        <small>{s.id.slice(0, 8)}</small>
                      </h3>
                      <p className="saved-status">
                        {s.blocked
                          ? t('Blocked', 'ব্লক করা')
                          : s.mutual
                            ? s.online
                              ? t('Online', 'অনলাইন')
                              : t('Offline', 'অফলাইন')
                            : t('Pending', 'অপেক্ষায়')}
                      </p>
                      <div className="saved-actions">
                        <button
                          disabled={
                            pending ||
                            !s.mutual ||
                            !s.online ||
                            !chat.connected ||
                            s.blocked
                          }
                          onClick={() =>
                            void act('/action', { id: s.id, action: 'invite' })
                          }
                        >
                          {t('Invite', 'আমন্ত্রণ')}
                        </button>
                        {chats.length > 0 && (
                          <button
                            onClick={() => {
                              setHistoryPeer(s.id);
                              void openHistory(chats[0]!.id);
                            }}
                          >
                            {t('Chats', 'আলাপ')}
                          </button>
                        )}
                        <button
                          onClick={() => {
                            setContact(s.id);
                            setNickname(s.nickname);
                          }}
                        >
                          {t('Manage', 'পরিচালনা')}
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
          {contact && (
            <section className="saved-manage">
              <h2>{t('Manage', 'পরিচালনা')}</h2>
              <label htmlFor="rename-saved">{t('Nickname', 'ডাকনাম')}</label>
              <input
                id="rename-saved"
                value={nickname}
                maxLength={40}
                onChange={(e) => setNickname(e.target.value)}
              />
              <div className="saved-actions">
                <button
                  disabled={pending}
                  onClick={() =>
                    void act('/action', {
                      id: contact,
                      action: 'rename',
                      nickname,
                    })
                  }
                >
                  {t('Save', 'রাখুন')}
                </button>
                <button
                  disabled={pending}
                  onClick={() =>
                    void act('/action', { id: contact, action: 'remove' }).then(
                      () => setContact(''),
                    )
                  }
                >
                  {t('Remove', 'সরান')}
                </button>
                <button
                  disabled={pending}
                  onClick={() =>
                    void act('/action', { id: contact, action: 'block' })
                  }
                >
                  {t('Block', 'ব্লক')}
                </button>
              </div>
              <label htmlFor="saved-report-reason">
                {t('Report reason', 'রিপোর্টের কারণ')}
              </label>
              <select
                id="saved-report-reason"
                value={reason}
                onChange={(e) => setReason(e.target.value as ReportReason)}
              >
                {REPORT_REASONS.map((r) => (
                  <option key={r} value={r}>
                    {t(...reportCategoryLabels[r])}
                  </option>
                ))}
              </select>
              <div className="saved-actions">
                <button
                  disabled={pending}
                  onClick={() => void act('/report', { id: contact, reason })}
                >
                  {t('Report', 'রিপোর্ট')}
                </button>
                <button className="text-link" onClick={() => setContact('')}>
                  {t('Close', 'বন্ধ')}
                </button>
              </div>
            </section>
          )}
          {selected && (
            <section className="saved-transcript">
              <div className="saved-transcript-header">
                <h2>
                  {selectedConversation
                    ? nameOf(selectedConversation.peer)
                    : t('Conversation', 'আলাপ')}
                </h2>
                <button className="text-link" onClick={clearContent}>
                  {t('Close', 'বন্ধ')}
                </button>
              </div>
              {peerHistory.length > 1 && (
                <ul className="saved-history">
                  {peerHistory.map((c) => (
                    <li key={c.id}>
                      <button onClick={() => void openHistory(c.id)}>
                        {new Date(c.startedAt).toLocaleString()} ·{' '}
                        {c.endedAt ? t('Ended', 'শেষ') : t('Active', 'চলছে')}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {messages ? (
                <>
                  <ol className="messages">
                    {messages.messages.map((m) => (
                      <li
                        className={`message ${m.sender === session.id ? 'self' : 'stranger'}`}
                        key={m.id}
                      >
                        <span>
                          {m.sender === session.id
                            ? t('You', 'আপনি')
                            : t('Stranger', 'আলাপসঙ্গী')}
                        </span>
                        <p>{m.text}</p>
                        <small>
                          {new Date(m.sentAt).toLocaleString()} ·{' '}
                          {m.readAt
                            ? t('Read', 'পড়া হয়েছে')
                            : m.deliveredAt
                              ? t('Delivered', 'পৌঁছেছে')
                              : t('Accepted', 'গৃহীত')}
                        </small>
                      </li>
                    ))}
                  </ol>
                  <div className="saved-actions">
                    <button
                      disabled={
                        pending ||
                        !messages.messages.some(
                          (m) => m.recipient === session.id && !m.readAt,
                        )
                      }
                      onClick={() => {
                        const messageIds = messages.messages
                          .filter(
                            (m) => m.recipient === session.id && !m.readAt,
                          )
                          .map((m) => m.id);
                        if (
                          document.visibilityState === 'visible' &&
                          document.hasFocus()
                        )
                          void act('/read', {
                            conversationId: selected,
                            messageIds,
                          }).then(() => openHistory(selected, offset));
                      }}
                    >
                      {t('Mark as read', 'পড়া হয়েছে জানান')}
                    </button>
                    <button
                      disabled={offset === 0}
                      onClick={() =>
                        void openHistory(selected, Math.max(0, offset - 50))
                      }
                    >
                      {t('Previous', 'আগে')}
                    </button>
                    <button
                      disabled={!messages.hasMore}
                      onClick={() => void openHistory(selected, offset + 50)}
                    >
                      {t('Next', 'পরে')}
                    </button>
                  </div>
                </>
              ) : (
                <p role="status">{t('Loading…', 'লোড হচ্ছে…')}</p>
              )}
              <div className="saved-actions">
                <button
                  disabled={pending}
                  onClick={() => {
                    if (
                      window.confirm(
                        t(
                          'Delete this conversation for both?',
                          'দুজনের জন্য এই আলাপ মুছবেন?',
                        ),
                      )
                    ) {
                      clearContent();
                      void act('/delete-conversation', { id: selected });
                    }
                  }}
                >
                  {t('Delete', 'মুছুন')}
                </button>
                {selectedConversation && (
                  <>
                    <select
                      aria-label={t('Report reason', 'রিপোর্টের কারণ')}
                      value={reason}
                      onChange={(e) =>
                        setReason(e.target.value as ReportReason)
                      }
                    >
                      {REPORT_REASONS.map((r) => (
                        <option key={r} value={r}>
                          {t(...reportCategoryLabels[r])}
                        </option>
                      ))}
                    </select>
                    <button
                      disabled={pending}
                      onClick={() =>
                        void act('/report', {
                          id: selectedConversation.peer,
                          conversationId: selected,
                          reason,
                        })
                      }
                    >
                      {t('Report', 'রিপোর্ট')}
                    </button>
                  </>
                )}
              </div>
            </section>
          )}
          <details className="saved-more">
            <summary>{t('Data & history', 'তথ্য ও ইতিহাস')}</summary>
            <div className="saved-actions">
              <button
                disabled={pending}
                onClick={() =>
                  void act('/renew', {}).then(() => window.location.reload())
                }
              >
                {t('Rotate cookie', 'কুকি পরিবর্তন')}
              </button>
              <button
                disabled={pending}
                onClick={() => {
                  if (
                    window.confirm(
                      t(
                        'Permanently delete this anonymous identity and its stored data?',
                        'এই বেনামি আইডি ও সংরক্ষিত তথ্য স্থায়ীভাবে মুছবেন?',
                      ),
                    )
                  )
                    void savedRequest('/delete-identity', csrf, {
                      confirm: true,
                    })
                      .then(() => window.location.assign('/'))
                      .catch((e) => setFeedback(e.message));
                }}
              >
                {t('Delete my data', 'আমার তথ্য মুছুন')}
              </button>
              <a className="text-link" href="#/privacy">
                {t('Privacy', 'গোপনীয়তা')}
              </a>
            </div>
            {history.conversations.length > 0 && (
              <ul className="saved-history">
                {history.conversations.map((c) => (
                  <li key={c.id}>
                    <button
                      onClick={() => {
                        setHistoryPeer(null);
                        void openHistory(c.id);
                      }}
                    >
                      {nameOf(c.peer)} ·{' '}
                      {new Date(c.startedAt).toLocaleString()} ·{' '}
                      {c.endedAt ? t('Ended', 'শেষ') : t('Active', 'চলছে')}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </details>
        </>
      )}
    </main>
  );
}
