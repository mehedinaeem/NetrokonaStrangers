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
import { RetentionNotice } from '../components/RetentionNotice';
import type { ChatController } from '../lib/useChat';
export function Saved({ chat }: { chat: ChatController }) {
  const t = useCopy();
  const { session, error: sessionError } = useSavedSession();
  const { policy, error: policyError } = usePolicy();
  const [list, setList] = useState<SavedList>({
      strangers: [],
      invitations: [],
    }),
    [history, setHistory] = useState<SavedHistory>({ conversations: [] });
  const [messages, setMessages] = useState<SavedMessages | null>(null),
    [selected, setSelected] = useState<string | null>(null),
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
  return (
    <main id="main" tabIndex={-1} className="page-width saved-page">
      <span className="eyebrow">
        {t('YOUR PRIVATE CORNER', 'আপনার ব্যক্তিগত জায়গা')}
      </span>
      <h1>{t('Saved Strangers', 'সংরক্ষিত আলাপসঙ্গী')}</h1>
      <p>
        {t(
          'Keep a connection, without sharing your name. Mutual saves allow invitations; every new chat needs acceptance.',
          'নাম না বলেই পরিচয় ধরে রাখুন। দুজন সংরক্ষণ করলে আমন্ত্রণ দিতে পারবেন; প্রতিটি নতুন আড্ডায় সম্মতি লাগবে।',
        )}
      </p>
      {(feedback || sessionError) && (
        <p role="status" className="feedback">
          {feedback || sessionError}
        </p>
      )}
      {!session ? (
        <p role="status">
          {t('Loading returning access…', 'ফিরে আসার তথ্য লোড হচ্ছে…')}
        </p>
      ) : !session.enabled ? (
        <p>
          {t(
            'Saved Strangers is not enabled on this server. Anonymous live chat is available from home.',
            'এই সার্ভারে Saved Strangers চালু নেই। হোম থেকে বেনামি লাইভ আড্ডা শুরু করতে পারেন।',
          )}{' '}
          <a href="#/">{t('Home', 'হোম')}</a>
        </p>
      ) : !session.id ? (
        <>
          <RetentionNotice policy={policy} error={policyError} />
          <a className="button primary" href="#/">
            {t('Start an anonymous chat to begin', 'শুরু করতে বেনামি আড্ডায় যান')}
          </a>
        </>
      ) : (
        <>
          <div className="saved-disclosure">
            <strong>
              {t('Cookie-only returning access', 'শুধু কুকি দিয়ে ফিরে আসা')}
            </strong>
            <p>
              {t(
                `Identity: up to ${session.identityDays} days. Encrypted history: ${session.historyDays} days. Encrypted IP/device security logs: ${session.securityDays} days. Clearing the cookie loses access; there is no recovery.`,
                `আইডি সর্বোচ্চ ${session.identityDays} দিন। এনক্রিপ্ট করা ইতিহাস ${session.historyDays} দিন। এনক্রিপ্ট করা আইপি/ডিভাইস নিরাপত্তা লগ ${session.securityDays} দিন। কুকি মুছলে প্রবেশাধিকার হারাবেন; পুনরুদ্ধার নেই।`,
              )}
            </p>
            <small>
              {t('Your anonymous ID: ', 'আপনার বেনামি আইডি: ')}
              {session.id}
              <br />
              {t('Access expires: ', 'প্রবেশের মেয়াদ: ')}
              {session.expiresAt &&
                new Date(session.expiresAt).toLocaleString()}
            </small>
          </div>
          {!chat.connected && (
            <div className="saved-connect">
              <RetentionNotice policy={policy} error={policyError} />
              <button
                className="button primary"
                disabled={chat.busy || !policy}
                onClick={() => {
                  if (policy) void chat.start([], policy.version, false);
                }}
              >
                {t(
                  'I’m 18+ · accept notice & connect for saved chats',
                  'আমি ১৮+ · নোটিশ মেনে সংরক্ষিত আড্ডার জন্য সংযুক্ত হই',
                )}
              </button>
            </div>
          )}
          <p role="status">
            {chat.connected
              ? t(
                  'Connected for invitations. Random matching remains available from home.',
                  'আমন্ত্রণের জন্য সংযুক্ত। হোমে যেকোনো সময় নতুন আলাপ খুঁজতে পারেন।',
                )
              : t(
                  'Offline for live invitations. Your history remains accessible.',
                  'লাইভ আমন্ত্রণের জন্য অফলাইন। ইতিহাস দেখতে পারেন।',
                )}
          </p>
          <section aria-labelledby="saved-contacts-title">
            <h2 id="saved-contacts-title">
              {t('Your saved strangers', 'আপনার সংরক্ষিত সঙ্গী')}
            </h2>
            {!list.strangers.length && (
              <p>
                {t(
                  'No saved strangers yet. Use ♡ in a conversation header.',
                  'এখনও কেউ সংরক্ষিত নেই। আলাপের উপরে ♡ ব্যবহার করুন।',
                )}
              </p>
            )}
            <div className="saved-grid">
              {list.strangers.map((s) => (
                <article className="saved-card" key={s.id}>
                  <h3>
                    {s.nickname || t('Stranger', 'আলাপসঙ্গী')}{' '}
                    <small>{s.id.slice(0, 8)}</small>
                  </h3>
                  <p>
                    {s.blocked
                      ? t('Blocked', 'ব্লক করা')
                      : s.mutual
                        ? s.online
                          ? t('Mutual · online', 'পারস্পরিক · অনলাইন')
                          : t('Mutual · offline', 'পারস্পরিক · অফলাইন')
                        : t(
                            'Saved privately · waiting for mutual consent',
                            'ব্যক্তিগতভাবে সংরক্ষিত · পারস্পরিক সম্মতির অপেক্ষা',
                          )}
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
                      {t('Invite to chat', 'আড্ডায় আমন্ত্রণ')}
                    </button>
                    <button
                      onClick={() => {
                        setContact(s.id);
                        setNickname(s.nickname);
                      }}
                    >
                      {t('Manage', 'পরিবর্তন')}
                    </button>
                  </div>
                </article>
              ))}
            </div>
          </section>
          {list.invitations.map((i) => (
            <section className="saved-invitation" key={i.id}>
              <p>
                {list.strangers.find((s) => s.id === i.strangerId)?.nickname ||
                  t('A saved stranger', 'সংরক্ষিত সঙ্গী')}
                {t(
                  ' invited you to chat. Expires in 60 seconds.',
                  ' আড্ডায় আমন্ত্রণ জানিয়েছেন। ৬০ সেকেন্ডে মেয়াদ শেষ।',
                )}
              </p>
              <button
                className="button primary"
                disabled={pending || !chat.connected}
                onClick={() =>
                  void act('/invitations', { id: i.id, accept: true })
                }
              >
                {t('Accept chat', 'আড্ডায় যোগ দিন')}
              </button>
              <button
                className="text-link"
                disabled={pending}
                onClick={() =>
                  void act('/invitations', { id: i.id, accept: false })
                }
              >
                {t('Decline', 'না করুন')}
              </button>
            </section>
          ))}
          {contact && (
            <section className="saved-manage">
              <h2>{t('Manage saved stranger', 'সংরক্ষিত সঙ্গী পরিবর্তন')}</h2>
              <label htmlFor="rename-saved">
                {t('Private nickname', 'ব্যক্তিগত ডাকনাম')}
              </label>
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
                  {t('Save nickname', 'ডাকনাম রাখুন')}
                </button>
                <button
                  disabled={pending}
                  onClick={() =>
                    void act('/action', { id: contact, action: 'remove' })
                  }
                >
                  {t(
                    'Remove & revoke direct-chat consent',
                    'সরান ও সরাসরি আড্ডার সম্মতি প্রত্যাহার করুন',
                  )}
                </button>
                <button
                  disabled={pending}
                  onClick={() =>
                    void act('/action', { id: contact, action: 'block' })
                  }
                >
                  {t('Block & end chat', 'ব্লক ও আলাপ শেষ করুন')}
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
              <button
                disabled={pending}
                onClick={() => void act('/report', { id: contact, reason })}
              >
                {t('Report stranger', 'রিপোর্ট করুন')}
              </button>
              <button className="text-link" onClick={() => setContact('')}>
                {t('Close', 'বন্ধ করুন')}
              </button>
            </section>
          )}
          <section aria-labelledby="saved-history-title">
            <h2 id="saved-history-title">
              {t('Previous conversations', 'আগের আলাপ')}
            </h2>
            <p>
              {t(
                'Showing the latest 100 unexpired conversations. Deletion removes stored history for both people; it cannot erase copies already seen.',
                'মেয়াদ থাকা সর্বশেষ ১০০টি আলাপ দেখানো হচ্ছে। মুছলে দুজনের সংরক্ষিত ইতিহাস সরবে; আগে দেখা কপি মুছতে পারে না।',
              )}
            </p>
            <ul className="saved-history">
              {history.conversations.map((c) => (
                <li key={c.id}>
                  <button onClick={() => void openHistory(c.id)}>
                    {list.strangers.find((s) => s.id === c.peer)?.nickname ||
                      t('Stranger', 'আলাপসঙ্গী')}{' '}
                    · {new Date(c.startedAt).toLocaleString()} ·{' '}
                    {c.endedAt ? t('Ended', 'শেষ') : t('Active', 'চলছে')}
                  </button>
                </li>
              ))}
            </ul>
            {selected && (
              <div className="saved-transcript">
                <h3>{t('Stored conversation', 'সংরক্ষিত আলাপ')}</h3>
                <button className="text-link" onClick={clearContent}>
                  {t('Hide conversation', 'আলাপ লুকান')}
                </button>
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
                              ? t('Read acknowledged', 'পড়া স্বীকার করা হয়েছে')
                              : m.deliveredAt
                                ? t('Delivered to browser', 'ব্রাউজারে পৌঁছেছে')
                                : t('Server accepted', 'সার্ভার গ্রহণ করেছে')}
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
                        {t(
                          'Mark these messages as read',
                          'এই বার্তাগুলো পড়া হয়েছে জানান',
                        )}
                      </button>
                      <button
                        disabled={offset === 0}
                        onClick={() =>
                          void openHistory(selected, Math.max(0, offset - 50))
                        }
                      >
                        {t('Previous page', 'আগের পাতা')}
                      </button>
                      <button
                        disabled={!messages.hasMore}
                        onClick={() => void openHistory(selected, offset + 50)}
                      >
                        {t('Next page', 'পরের পাতা')}
                      </button>
                    </div>
                  </>
                ) : (
                  <p role="status">
                    {t('Loading stored messages…', 'সংরক্ষিত বার্তা লোড হচ্ছে…')}
                  </p>
                )}
                <div className="saved-actions">
                  <button
                    disabled={pending}
                    onClick={() => {
                      if (
                        window.confirm(
                          t(
                            'Delete this history for both participants?',
                            'দুজনের জন্য এই ইতিহাস মুছবেন?',
                          ),
                        )
                      ) {
                        clearContent();
                        void act('/delete-conversation', { id: selected });
                      }
                    }}
                  >
                    {t('Delete conversation for both', 'দুজনের আলাপ মুছুন')}
                  </button>
                  {selectedConversation && (
                    <label>
                      {t('Report reason', 'রিপোর্টের কারণ')}
                      <select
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
                    </label>
                  )}
                  {selectedConversation && (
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
                      {t(
                        'Report this conversation (selected reason)',
                        'এই আলাপ রিপোর্ট করুন (বাছাই করা কারণ)',
                      )}
                    </button>
                  )}
                </div>
              </div>
            )}
          </section>
          <section className="saved-delete">
            <h2>{t('Your data controls', 'আপনার তথ্যের নিয়ন্ত্রণ')}</h2>
            <p>
              {t(
                'Deleting your anonymous identity removes saved links, credentials, security records and conversations, including the other participant’s stored copy. Separately retained moderation records are de-identified and expire under their published limits.',
                'বেনামি আইডি মুছলে সংরক্ষিত সঙ্গী, কুকির তথ্য, নিরাপত্তা লগ ও দুজনের সংরক্ষিত আলাপ সরবে। পৃথক মডারেশন রেকর্ডের আইডি সরিয়ে ঘোষিত মেয়াদে মুছে ফেলা হয়।',
              )}
            </p>
            <button
              disabled={pending}
              onClick={() =>
                void act('/renew', {}).then(() => window.location.reload())
              }
            >
              {t('Rotate returning access cookie', 'ফিরে আসার কুকি পরিবর্তন করুন')}
            </button>
            <button
              className="button secondary"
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
                  void savedRequest('/delete-identity', csrf, { confirm: true })
                    .then(() => window.location.assign('/'))
                    .catch((e) => setFeedback(e.message));
              }}
            >
              {t(
                'Delete my anonymous identity & data',
                'আমার বেনামি আইডি ও তথ্য মুছুন',
              )}
            </button>
          </section>
        </>
      )}
    </main>
  );
}
