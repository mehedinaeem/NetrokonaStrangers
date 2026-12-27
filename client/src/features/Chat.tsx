import { SaveStranger } from '../components/SaveStranger';
import { chatScene } from '../lib/chat-scene';
import { PlatformNotice } from '../components/PlatformNotice';
import {
  REPORT_REASONS,
  reportCategoryLabels,
  type ReportReason,
} from '@nazrul-stranger/shared';
import { usePlatform } from '../lib/usePlatform';
import {
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import type { ChatController } from '../lib/useChat';
import { BrandIcon } from '../components/Brand';
import { Dialog } from '../components/Dialog';
import { Icon } from '../components/Icon';
import { useCopy, LanguageContext } from '../lib/i18n';
import type { ChatPreferences } from '../lib/useChatPreferences';
import {
  conversationStarters,
  emojiChoices,
  formatDuration,
} from '../lib/conversation-ui';
import { chatErrors } from '../lib/chat-errors';
import { useNetwork } from '../lib/useNetwork';
export function Chat({
  chat,
  preferences,
}: {
  chat: ChatController;
  preferences: ChatPreferences;
}) {
  const t = useCopy();
  const language = useContext(LanguageContext);
  const network = useNetwork();
  const errorLabels = Object.fromEntries(
    Object.entries(chatErrors).map(([key, pair]) => [key, t(...pair)]),
  );
  const [awayFromBottom, setAwayFromBottom] = useState(false);
  const page = useRef<HTMLElement>(null);
  const menu = useRef<HTMLDetailsElement>(null);
  const [starters, setStarters] = useState(false);
  const { platform } = usePlatform();
  const [evidence, setEvidence] = useState('');
  const [evidenceConsent, setEvidenceConsent] = useState(false);
  const [details, setDetails] = useState('');
  const [detailsConsent, setDetailsConsent] = useState(false);
  const [attached, setAttached] = useState<string[]>([]);
  const evidenceText = [
    ...chat.messages.filter((m) => attached.includes(m.id)).map((m) => m.text),
    evidence.trim(),
  ]
    .filter(Boolean)
    .join('\n');
  const [draft, setDraft] = useState('');
  const [pending, setPending] = useState(false);
  const [dialog, setDialog] = useState<
    'next' | 'end' | 'block' | 'report' | null
  >(null);
  const [reason, setReason] = useState<ReportReason>('harassment');
  const [feedback, setFeedback] = useState('');
  const [emoji, setEmoji] = useState(false);
  const [now, setNow] = useState(Date.now);
  const input = useRef<HTMLTextAreaElement>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const area = useRef<HTMLDivElement>(null);
  const nearBottom = useRef(true);
  const lastOwn = useRef<string | undefined>(undefined);
  const setReading = chat.setReading;
  const resizeComposer = useCallback(() => {
    const field = input.current;
    if (!field) return;
    field.style.height = 'auto';
    field.style.overflowY = 'hidden';
    const borderHeight = field.offsetHeight - field.clientHeight;
    field.style.height = `${field.scrollHeight + borderHeight}px`;
    field.style.overflowY =
      field.scrollHeight > field.clientHeight ? 'auto' : 'hidden';
    page.current?.style.setProperty(
      '--composer-height',
      `${field.offsetHeight + 16}px`,
    );
    if (nearBottom.current)
      bottom.current?.scrollIntoView({ block: 'nearest' });
  }, []);
  function updateReading() {
    const element = area.current;
    if (element)
      nearBottom.current =
        element.scrollHeight - element.scrollTop - element.clientHeight < 80;
    setAwayFromBottom(!nearBottom.current);
    setReading(nearBottom.current);
  }
  function scrollToLatest() {
    bottom.current?.scrollIntoView({ block: 'nearest' });
    nearBottom.current = true;
    setAwayFromBottom(false);
    setReading(true);
    chat.markRead();
  }
  useEffect(() => {
    function read() {
      setReading(nearBottom.current);
    }
    document.addEventListener('visibilitychange', read);
    window.addEventListener('focus', read);
    setReading(true);
    return () => {
      setReading(false);
      document.removeEventListener('visibilitychange', read);
      window.removeEventListener('focus', read);
    };
  }, [setReading]);
  useEffect(() => {
    const viewport = window.visualViewport;
    let frame = 0;
    function resize() {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        page.current?.style.setProperty(
          '--chat-height',
          `${viewport?.height ?? window.innerHeight}px`,
        );
        page.current?.style.setProperty(
          '--chat-top',
          `${viewport?.offsetTop ?? 0}px`,
        );
        resizeComposer();
      });
    }
    resize();
    viewport?.addEventListener('resize', resize);
    viewport?.addEventListener('scroll', resize);
    window.addEventListener('resize', resize);
    return () => {
      cancelAnimationFrame(frame);
      viewport?.removeEventListener('resize', resize);
      viewport?.removeEventListener('scroll', resize);
      window.removeEventListener('resize', resize);
    };
  }, [resizeComposer]);
  useEffect(() => {
    function closeMenu(event: PointerEvent) {
      if (menu.current?.open && !menu.current.contains(event.target as Node))
        menu.current.open = false;
    }
    document.addEventListener('pointerdown', closeMenu);
    return () => document.removeEventListener('pointerdown', closeMenu);
  }, []);
  useLayoutEffect(() => {
    resizeComposer();
  }, [draft, resizeComposer]);
  useEffect(() => {
    const field = input.current;
    if (!field) return;
    let width: number | undefined;
    const observer =
      typeof ResizeObserver === 'undefined'
        ? undefined
        : new ResizeObserver((entries) => {
            const nextWidth = entries[0]?.contentRect.width;
            if (nextWidth === undefined || nextWidth === width) return;
            width = nextWidth;
            resizeComposer();
          });
    observer?.observe(field);
    let alive = true;
    void document.fonts?.ready.then(() => {
      if (alive) resizeComposer();
    });
    document.fonts?.addEventListener('loadingdone', resizeComposer);
    return () => {
      alive = false;
      observer?.disconnect();
      document.fonts?.removeEventListener('loadingdone', resizeComposer);
    };
  }, [resizeComposer]);
  const active =
    network &&
    chat.connected &&
    chat.status.state === 'MATCHED' &&
    Boolean(chat.room);
  useEffect(() => {
    if (active) input.current?.focus({ preventScroll: true });
  }, [active]);
  const waiting = chat.connected && chat.status.state === 'WAITING';
  const hasRoom = Boolean(chat.room);
  const recentRoom =
    (chat.lastConversationExpiresAt ?? 0) > now
      ? chat.lastConversationId
      : undefined;
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    const own = [...chat.messages]
      .reverse()
      .find((message) => message.side === 'self')?.clientMessageId;
    if (nearBottom.current || (own && own !== lastOwn.current))
      bottom.current?.scrollIntoView({ block: 'nearest' });
    lastOwn.current = own;
  }, [chat.messages, chat.typing]);
  const elapsed = Math.max(
    0,
    Math.floor(
      (now +
        chat.serverOffset -
        (chat.room?.startedAt ?? now + chat.serverOffset)) /
        1000,
    ),
  );
  async function send() {
    if (!active || pending || !draft.trim()) return;
    setPending(true);
    const sent = await chat.send(draft.trim());
    setPending(false);
    if (sent) {
      setDraft('');
      chat.typingEvent(false);
      input.current?.focus({ preventScroll: true });
    }
  }
  const status = !chat.connected
    ? t('Not connected', 'সংযোগ নেই')
    : chat.status.state === 'MATCHED'
      ? t('Connected', 'একটিভ')
      : chat.status.state === 'RECONNECTING'
        ? t('Stranger reconnecting…', 'আলাপসঙ্গী আবার সংযুক্ত হচ্ছেন…')
        : waiting
          ? t('Searching…', 'খোঁজা হচ্ছে…')
          : t('Ready for a hello', 'নতুন আলাপের জন্য প্রস্তুত');
  const heading =
    platform?.maintenance && !hasRoom
      ? t('The adda is taking a short break.', 'আড্ডায় অল্প বিরতি।')
      : !network
        ? t('You’re offline.', 'ইন্টারনেট সংযোগ নেই।')
        : chat.busy
          ? t('Getting your adda ready.', 'আড্ডার প্রস্তুতি চলছে।')
          : !chat.connected
            ? chat.error === 'ORIGIN_NOT_ALLOWED'
              ? t(
                  'This address cannot connect.',
                  'এই ঠিকানা থেকে সংযুক্ত হওয়া যাচ্ছে না।',
                )
              : t('Let’s get connected.', 'সংযুক্ত হওয়া যাক।')
            : waiting
              ? t('Finding your next hello.', 'নতুন আলাপের অপেক্ষায়।')
              : chat.status.reason === 'timeout'
                ? t('A quiet moment in the adda.', 'আড্ডায় এখন একটু নীরবতা।')
                : chat.status.reason
                  ? t('Until the next adda.', 'আবার আড্ডা হবে।')
                  : t(
                      'Someone new is a hello away.',
                      'একটি হ্যালোতেই নতুন পরিচয়।',
                    );
  const sceneLabels = (
    {
      morning: ['Morning · Bijoypur hills', 'সকাল · বিজয়পুরের পাহাড়'],
      day: ['Daylight · Someshwari River', 'দুপুর · সোমেশ্বরী নদী'],
      sunset: ['Golden hour · haor illustration', 'গোধূলি · হাওরের চিত্র'],
      evening: ['Evening · riverside', 'সন্ধ্যা · নদীপাড়'],
      night: ['Moonlight · hills illustration', 'চাঁদের আলো · পাহাড়ের চিত্র'],
    } as const
  )[chatScene(new Date(now))];
  return (
    <main
      ref={page}
      id="main"
      tabIndex={-1}
      className="chat-page page-width"
      data-scene={chatScene(new Date(now))}
    >
      <div className="chat-layout">
        <section
          className="chat-window"
          aria-label={t('Anonymous conversation', 'বেনামি আলাপ')}
        >
          <div className="chat-scenery" aria-hidden="true">
            {['morning', 'day', 'sunset', 'evening', 'night'].map((scene) => (
              <span key={scene} className={`scene-layer scene-${scene}`} />
            ))}
          </div>
          <header className="chat-header">
            <a
              className="icon-button chat-back"
              href="#/"
              aria-label={t('Back to home', 'হোমে ফিরুন')}
            >
              <Icon name="back" />
            </a>
            <div className="stranger-avatar">
              <BrandIcon />
            </div>
            <div className="chat-person">
              <h1>{t('New stranger', 'নতুন অচেনা বন্ধু')}</h1>
              <p role="status">
                <span className={`status-dot ${active ? '' : 'muted'}`} />
                {status}
              </p>
            </div>
            <SaveStranger
              conversationId={chat.room?.conversationId}
              connected={chat.connected}
            />
            <details
              className="chat-menu"
              ref={menu}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  event.currentTarget.open = false;
                  event.currentTarget.querySelector('summary')?.focus();
                }
              }}
            >
              <summary aria-label={t('Conversation options', 'আলাপের বিকল্প')}>
                <Icon name="more" />
              </summary>
              <div
                className="chat-menu-panel"
                onClick={(event) => {
                  if (
                    (event.target as HTMLElement).closest('button') &&
                    menu.current
                  )
                    menu.current.open = false;
                }}
              >
                <button
                  className="text-link"
                  disabled={
                    (!hasRoom && !recentRoom) ||
                    !chat.connected ||
                    platform?.reportsEnabled === false
                  }
                  onClick={() => {
                    setEvidence('');
                    setEvidenceConsent(false);
                    setDetails('');
                    setDetailsConsent(false);
                    setAttached([]);
                    setDialog('report');
                  }}
                >
                  {t('Report stranger', 'রিপোর্ট করুন')}
                </button>
                {!chat.connected && chat.accepted && (
                  <button
                    className="text-link"
                    onClick={() => chat.reconnect()}
                  >
                    {t('Reconnect', 'আবার সংযুক্ত হোন')}
                  </button>
                )}
                <div className="chat-menu-actions">
                  <button
                    className="button secondary"
                    disabled={
                      !hasRoom ||
                      !chat.connected ||
                      pending ||
                      Boolean(platform?.maintenance)
                    }
                    onClick={() => {
                      if (preferences.values.confirmNext) setDialog('next');
                      else void chat.skip();
                    }}
                  >
                    <Icon name="next" size={16} />
                    {t('Next stranger', 'পরের আলাপসঙ্গী')}
                  </button>
                  <button
                    className="text-link"
                    disabled={!hasRoom && !waiting}
                    onClick={() => {
                      setDraft('');
                      setDialog(null);
                      void chat.leave();
                    }}
                  >
                    <Icon name="exit" size={16} />
                    {t('End chat', 'আলাপ শেষ করুন')}
                  </button>
                  <span className="message-limit">
                    {draft.length}/{chat.maxMessageLength}
                  </span>
                </div>
                <div className="chat-menu-actions">
                  {(hasRoom || recentRoom) && chat.connected && (
                    <button
                      className="text-link danger-link"
                      onClick={() =>
                        void chat.request('moderation:block', {
                          conversationId:
                            chat.room?.conversationId ?? recentRoom,
                        })
                      }
                    >
                      {t('Block this stranger', 'এই আলাপসঙ্গীকে ব্লক করুন')}
                    </button>
                  )}
                  {!hasRoom && recentRoom && chat.connected && (
                    <button
                      className="text-link"
                      onClick={() => setDialog('report')}
                    >
                      {t(
                        'Report the last stranger (within 5 minutes)',
                        'শেষ আলাপসঙ্গীকে রিপোর্ট করুন (৫ মিনিটের মধ্যে)',
                      )}
                    </button>
                  )}
                </div>
                <div className="scene-credit">
                  {t('Asia/Dhaka · ', 'বাংলাদেশ সময় · ')}
                  {t(sceneLabels[0], sceneLabels[1])}
                  <details>
                    <summary>{t('Scenery credits', 'দৃশ্যের কৃতিত্ব')}</summary>
                    <a href="https://commons.wikimedia.org/wiki/File:Hill_of_China_clay,_Bijoypur,_Netrokona.jpg">
                      Bijoypur · কুপি বাতি
                    </a>{' '}
                    ·{' '}
                    <a href="https://creativecommons.org/licenses/by-sa/4.0/">
                      CC BY-SA 4.0
                    </a>
                    <br />
                    <a href="https://commons.wikimedia.org/wiki/File:Someshwari_River,_Durgapur,_Netrokona_1.jpg">
                      Someshwari · Salim Khandoker
                    </a>{' '}
                    ·{' '}
                    <a href="https://creativecommons.org/licenses/by-sa/3.0/">
                      CC BY-SA 3.0
                    </a>
                    <br />
                    {t(
                      'Time-of-day colour treatments; original haor and night illustrations.',
                      'সময়ভিত্তিক রঙের পরিবর্তন; হাওর ও রাতের মৌলিক চিত্র।',
                    )}
                  </details>
                </div>
                <p className="form-note">
                  {t(
                    'Basic Bangla, Banglish and English keyword/spam checks run before delivery. They can miss abuse or flag harmless text. Repeated violations may pause sending and matching. Text is not logged or automatically attached to reports.',
                    'পাঠানোর আগে সাধারণ বাংলা, বাংলিশ ও ইংরেজি শব্দ/স্প্যাম পরীক্ষা হয়। এতে ভুল বা অপব্যবহার বাদ পড়তে পারে। বারবার নিয়ম ভাঙলে নতুন আলাপ/পাঠানো সাময়িক বন্ধ হতে পারে। বার্তা লগ বা স্বয়ংক্রিয়ভাবে রিপোর্টে যুক্ত হয় না।',
                  )}
                </p>
                <time className="chat-menu-duration">
                  {t('Conversation duration', 'আলাপের সময়কাল')} ·{' '}
                  {formatDuration(elapsed, language)}
                </time>
                <p>
                  {t(
                    'Delivered means received by their browser, not read.',
                    'পৌঁছেছে মানে ব্রাউজারে এসেছে, পড়া হয়েছে নয়।',
                  )}
                </p>
                <a className="text-link" href="#/guidelines">
                  {t('Safety & guidelines', 'নিরাপত্তা ও নিয়ম')}
                </a>
                <p>
                  {t(
                    'Independent community project. Not a government service.',
                    'স্বাধীন কমিউনিটি উদ্যোগ। সরকারি সেবা নয়।',
                  )}
                </p>
              </div>
            </details>
          </header>
          <PlatformNotice platform={platform} compact />
          <div
            className="message-area"
            ref={area}
            onScroll={updateReading}
            tabIndex={0}
            aria-label={t('Conversation messages', 'আলাপের বার্তা')}
          >
            <p className="conversation-notice">
              <Icon name="lock" size={14} />
              {t(
                'Be yourself. Keep your identity to yourself.',
                'নিজের মতো থাকুন। পরিচয় গোপন রাখুন।',
              )}
            </p>
            {hasRoom ? (
              <>
                <p className="conversation-start">
                  {chat.status.state === 'RECONNECTING'
                    ? t(
                        'Waiting briefly for your stranger to reconnect.',
                        'আলাপসঙ্গী আবার সংযুক্ত হওয়ার অপেক্ষা।',
                      )
                    : t(
                        'A little hello goes a long way.',
                        'একটি ছোট্ট হ্যালো থেকেই শুরু।',
                      )}
                </p>
                <ol className="messages" aria-label={t('Messages', 'বার্তা')}>
                  {chat.messages.map((message, index) => (
                    <li
                      key={message.id}
                      className={`message ${message.side} ${chat.messages[index - 1]?.side === message.side ? 'grouped' : 'group-start'}`}
                    >
                      <span className="message-author">
                        {message.side === 'self'
                          ? t('You', 'আপনি')
                          : t('Stranger', 'অচেনা বন্ধু')}
                      </span>
                      <p>{message.text}</p>
                      <div className="message-meta">
                        {message.sentAt !== undefined && (
                          <time
                            dateTime={new Date(message.sentAt).toISOString()}
                          >
                            {new Date(message.sentAt).toLocaleTimeString(
                              language === 'bn' ? 'bn-BD' : 'en-BD',
                              {
                                hour: '2-digit',
                                minute: '2-digit',
                              },
                            )}
                          </time>
                        )}
                        {message.side === 'self' && (
                          <span
                            className={`delivery-state ${message.delivery ?? ''}`}
                            aria-label={t(
                              'Message delivery',
                              'বার্তা পৌঁছানোর অবস্থা',
                            )}
                          >
                            {message.delivery === 'delivered'
                              ? t('Delivered', 'পৌঁছেছে')
                              : message.delivery === 'sent'
                                ? t(
                                    'Sent · awaiting receipt',
                                    'পাঠানো হয়েছে · অপেক্ষায়',
                                  )
                                : message.delivery === 'failed'
                                  ? t('Not sent', 'পাঠানো হয়নি')
                                  : message.delivery === 'uncertain'
                                    ? t(
                                        'Delivery unconfirmed',
                                        'পৌঁছানো নিশ্চিত নয়',
                                      )
                                    : t('Sending…', 'পাঠানো হচ্ছে…')}
                          </span>
                        )}
                      </div>
                      {message.side === 'self' &&
                        message.delivery !== 'delivered' &&
                        message.delivery !== 'sending' &&
                        message.clientMessageId && (
                          <button
                            className="retry-message"
                            disabled={!active}
                            onClick={() => chat.retry(message.clientMessageId!)}
                          >
                            {t('Retry', 'আবার পাঠান')}
                          </button>
                        )}
                      {message.error && (
                        <span className="message-error">
                          {errorLabels[message.error] ??
                            t(
                              'This message could not be confirmed.',
                              'বার্তাটি নিশ্চিত করা যায়নি।',
                            )}
                        </span>
                      )}
                    </li>
                  ))}
                </ol>
                {chat.typing && active && (
                  <p className="typing-indicator" role="status">
                    <span className="typing-dots" aria-hidden="true">
                      <i />
                      <i />
                      <i />
                    </span>
                    <span className="sr-only">
                      {t('Stranger is typing…', 'লিখছেন…')}
                    </span>
                  </p>
                )}
              </>
            ) : (
              <div className="chat-state">
                <span
                  className={`state-symbol ${waiting ? 'search-symbol' : ''}`}
                >
                  <Icon name="tea" size={34} />
                </span>
                <h2>{heading}</h2>
                <p>
                  {platform?.maintenance
                    ? t(
                        'New matching is paused. Current conversations may finish; you can leave at any time.',
                        'নতুন আলাপ বন্ধ আছে। চলতি আলাপ চলতে পারে; যেকোনো সময় শেষ করতে পারেন।',
                      )
                    : waiting
                      ? t(
                          'Finding someone to chat with…',
                          'আলাপসঙ্গী খোঁজা হচ্ছে…',
                        )
                      : chat.status.reason === 'timeout'
                        ? t(
                            'No match this time. Try again anytime.',
                            'এবার কাউকে পাওয়া যায়নি। আবার চেষ্টা করুন।',
                          )
                        : t(
                            'Return home to start a new chat.',
                            'নতুন আড্ডা শুরু করতে হোমে ফিরুন।',
                          )}
                </p>
                <div className="state-actions">
                  {waiting ? (
                    <button
                      className="button secondary"
                      onClick={() => void chat.cancel()}
                    >
                      {t('Cancel search', 'খোঁজা বাতিল করুন')}
                    </button>
                  ) : chat.connected &&
                    chat.accepted &&
                    !platform?.maintenance ? (
                    <button
                      className="button primary"
                      onClick={() => void chat.find()}
                    >
                      {t('Find another stranger', 'নতুন কাউকে খুঁজুন')}
                      <Icon name="arrow" />
                    </button>
                  ) : (
                    <>
                      <a className="button primary" href="#/">
                        {t('Back to home', 'হোমে ফিরুন')}
                      </a>
                      {chat.accepted && (
                        <button
                          className="button secondary"
                          onClick={() => chat.reconnect()}
                        >
                          {t('Reconnect', 'আবার সংযুক্ত হোন')}
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>
            )}
            <div ref={bottom} />
          </div>
          {(awayFromBottom || chat.unread > 0) && (
            <button className="unread-indicator" onClick={scrollToLatest}>
              {chat.unread === 0
                ? t('Latest messages ↓', 'সর্বশেষ বার্তা ↓')
                : t(
                    `${chat.unread} new ${chat.unread === 1 ? 'message' : 'messages'} ↓`,
                    `${chat.unread.toLocaleString('bn-BD')}টি নতুন বার্তা ↓`,
                  )}
            </button>
          )}
          {hasRoom && (
            <div className="conversation-tools">
              <button
                className="text-link"
                aria-expanded={starters}
                onClick={() => setStarters((v) => !v)}
              >
                {t('Conversation ideas', 'আলাপের প্রশ্ন')}{' '}
                <span aria-hidden="true">{starters ? '−' : '+'}</span>
              </button>
              {starters && (
                <div className="starter-list">
                  <p>
                    {t(
                      'Optional ideas. Pick one to edit, then press Send yourself.',
                      'ঐচ্ছিক প্রশ্ন। বেছে নিয়ে সম্পাদনা করুন, পাঠাবেন আপনি নিজে।',
                    )}
                  </p>
                  {conversationStarters.map(([en, bn]) => (
                    <button
                      key={en}
                      className="starter"
                      disabled={!active}
                      onClick={() => {
                        const value = t(en, bn);
                        setDraft((old) =>
                          old.length + value.length + 1 <= chat.maxMessageLength
                            ? old
                              ? old + '\n' + value
                              : value
                            : old,
                        );
                        setStarters(false);
                        input.current?.focus({ preventScroll: true });
                      }}
                    >
                      {t(en, bn)}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          <form
            className="composer"
            onSubmit={(event) => {
              event.preventDefault();
              void send();
            }}
          >
            {emoji && (
              <div
                className="emoji-picker"
                role="group"
                onKeyDown={(event) => {
                  const buttons = Array.from(
                    event.currentTarget.querySelectorAll('button'),
                  );
                  const index = buttons.indexOf(
                    document.activeElement as HTMLButtonElement,
                  );
                  if (event.key === 'Escape') {
                    setEmoji(false);
                    input.current?.focus({ preventScroll: true });
                  } else if (
                    [
                      'ArrowRight',
                      'ArrowLeft',
                      'ArrowDown',
                      'ArrowUp',
                    ].includes(event.key)
                  ) {
                    event.preventDefault();
                    const step =
                      event.key === 'ArrowRight'
                        ? 1
                        : event.key === 'ArrowLeft'
                          ? -1
                          : event.key === 'ArrowDown'
                            ? 4
                            : -4;
                    buttons[
                      (index + step + buttons.length) % buttons.length
                    ]?.focus();
                  }
                }}
                aria-label={t('Choose emoji', 'ইমোজি বেছে নিন')}
              >
                {emojiChoices.map(([value, en, bn]) => (
                  <button
                    type="button"
                    key={value}
                    aria-label={t(en, bn)}
                    title={t(en, bn)}
                    onClick={() => {
                      const field = input.current;
                      const start = field?.selectionStart ?? draft.length,
                        end = field?.selectionEnd ?? draft.length;
                      const next =
                        draft.slice(0, start) + value + draft.slice(end);
                      if (next.length <= chat.maxMessageLength) setDraft(next);
                      setEmoji(false);
                      requestAnimationFrame(() => {
                        field?.focus();
                        field?.setSelectionRange(
                          start + value.length,
                          start + value.length,
                        );
                      });
                    }}
                  >
                    {value}
                  </button>
                ))}
              </div>
            )}
            <button
              className="icon-button"
              type="button"
              aria-label={t('Choose emoji', 'ইমোজি বেছে নিন')}
              aria-expanded={emoji}
              disabled={!active || pending}
              onClick={() => setEmoji(!emoji)}
            >
              <Icon name="smile" />
            </button>
            <label className="sr-only" htmlFor="message-input">
              {t('Your message', 'আপনার বার্তা')}
            </label>
            <textarea
              ref={input}
              id="message-input"
              rows={1}
              wrap="soft"
              enterKeyHint={
                window.matchMedia?.('(hover: none) and (pointer: coarse)')
                  .matches
                  ? 'enter'
                  : 'send'
              }
              maxLength={chat.maxMessageLength}
              disabled={!active || pending}
              value={draft}
              placeholder={
                !chat.connected
                  ? t('Connect to chat first…', 'আগে চ্যাটে সংযুক্ত হোন…')
                  : active
                    ? t('Say a little hello…', 'বার্তা লিখুন…')
                    : t('Waiting for a connection…', 'সংযোগের অপেক্ষায়…')
              }
              onBlur={() => chat.typingEvent(false)}
              onChange={(event) => {
                setDraft(event.target.value);
                chat.typingEvent(Boolean(event.target.value));
              }}
              onKeyDown={(event) => {
                const touchOnly = window.matchMedia?.(
                  '(hover: none) and (pointer: coarse)',
                ).matches;
                if (
                  !touchOnly &&
                  event.key === 'Enter' &&
                  !event.shiftKey &&
                  !event.ctrlKey &&
                  !event.altKey &&
                  !event.metaKey &&
                  !event.nativeEvent.isComposing &&
                  event.keyCode !== 229
                ) {
                  event.preventDefault();
                  void send();
                }
              }}
            />
            <button
              className="button primary send-button"
              disabled={!active || pending || !draft.trim()}
              aria-label={t('Send message', 'বার্তা পাঠান')}
            >
              <span>{t('Send', 'পাঠান')}</span>
              <Icon name="arrow" />
            </button>
          </form>
        </section>
      </div>
      {chat.restrictionUntil && chat.restrictionUntil > now && (
        <p className="feedback" role="status">
          {t('Temporary restriction until', 'সাময়িক বিরতি শেষ হবে')}{' '}
          {new Date(chat.restrictionUntil).toLocaleTimeString(
            language === 'bn' ? 'bn-BD' : 'en-BD',
          )}
          .{' '}
          {t(
            'You may still leave, block and report.',
            'শেষ করা, ব্লক ও রিপোর্ট করতে পারেন।',
          )}
        </p>
      )}
      {chat.error && (
        <p className="feedback error" role="alert">
          {errorLabels[chat.error] ??
            t(
              'That request could not be completed. Please try again.',
              'অনুরোধটি সম্পন্ন হয়নি। আবার চেষ্টা করুন।',
            )}
        </p>
      )}
      {feedback && (
        <p className="feedback" role="status">
          {feedback}
        </p>
      )}
      {dialog && (
        <Dialog
          title={
            dialog === 'report'
              ? t('Something didn’t feel right?', 'কিছু ঠিক মনে হয়নি?')
              : dialog === 'next'
                ? t('Ready for another hello?', 'নতুন আলাপের জন্য প্রস্তুত?')
                : dialog === 'block'
                  ? t('Block this stranger?', 'ব্লক করতে চান?')
                  : t('End this conversation?', 'এই আলাপ শেষ করতে চান?')
          }
          onClose={() => {
            if (!pending) setDialog(null);
          }}
        >
          {dialog === 'report' ? (
            <>
              {hasRoom && (
                <button
                  className="report-escape text-link danger-link"
                  onClick={() => {
                    setDialog(null);
                    void chat.leave();
                  }}
                >
                  {t('End chat now', 'এখনই আলাপ শেষ করুন')}
                </button>
              )}
              {platform?.evidenceEnabled && (
                <>
                  <label htmlFor="report-details">
                    {t(
                      'Optional report details · up to 1,000 characters',
                      'রিপোর্টের ঐচ্ছিক বিবরণ · সর্বোচ্চ ১,০০০ অক্ষর',
                    )}
                  </label>
                  <textarea
                    id="report-details"
                    value={details}
                    maxLength={1000}
                    onChange={(e) => setDetails(e.target.value)}
                    placeholder={t(
                      'Describe what happened. Avoid names, contact details and unrelated private information.',
                      'কী ঘটেছে লিখুন। নাম, যোগাযোগ বা অপ্রাসঙ্গিক ব্যক্তিগত তথ্য দেবেন না।',
                    )}
                  />
                  <label>
                    <input
                      type="checkbox"
                      checked={detailsConsent}
                      onChange={(e) => setDetailsConsent(e.target.checked)}
                    />{' '}
                    {t(
                      'I agree to encrypted storage of these details for the report retention period and audited case review.',
                      'রিপোর্টের ঘোষিত মেয়াদে এই বিবরণ এনক্রিপ্ট করে রাখা ও অডিটসহ পর্যালোচনায় সম্মতি দিচ্ছি।',
                    )}
                  </label>
                </>
              )}
              {platform?.evidenceEnabled && (
                <>
                  <fieldset className="evidence-selection">
                    <legend>
                      {t(
                        'Explicitly attach relevant received messages (optional)',
                        'প্রাসঙ্গিক পাওয়া বার্তা নিজে বেছে যুক্ত করুন (ঐচ্ছিক)',
                      )}
                    </legend>
                    {chat.messages
                      .filter((m) => m.side === 'stranger')
                      .slice(-10)
                      .map((m) => (
                        <label key={m.id}>
                          <input
                            type="checkbox"
                            checked={attached.includes(m.id)}
                            onChange={(e) =>
                              setAttached((old) =>
                                e.target.checked
                                  ? [...old, m.id]
                                  : old.filter((id) => id !== m.id),
                              )
                            }
                          />
                          <span>
                            {m.text.slice(0, 100)}
                            {m.text.length > 100 ? '…' : ''}
                          </span>
                        </label>
                      ))}
                    <p>
                      {t(
                        'Only selected messages and the excerpt below are submitted. Nothing is attached automatically.',
                        'শুধু বাছাই করা বার্তা ও নিচের অংশ পাঠানো হয়। স্বয়ংক্রিয়ভাবে কিছু যুক্ত হয় না।',
                      )}{' '}
                      {evidenceText.length.toLocaleString(
                        language === 'bn' ? 'bn-BD' : 'en-BD',
                      )}
                      /2000 {t('characters', 'অক্ষর')}
                    </p>
                  </fieldset>
                  <label htmlFor="report-evidence">
                    {t(
                      'Optional evidence · up to 2,000 characters',
                      'ঐচ্ছিক প্রমাণ · সর্বোচ্চ ২,০০০ অক্ষর',
                    )}
                  </label>
                  <textarea
                    id="report-evidence"
                    value={evidence}
                    maxLength={2000}
                    onChange={(e) => setEvidence(e.target.value)}
                    placeholder={t(
                      'Only share the relevant excerpt. Do not include personal details.',
                      'শুধু প্রাসঙ্গিক অংশ দিন। ব্যক্তিগত তথ্য দেবেন না।',
                    )}
                  />
                  <label>
                    <input
                      type="checkbox"
                      checked={evidenceConsent}
                      onChange={(e) => setEvidenceConsent(e.target.checked)}
                    />{' '}
                    {t(
                      `I consent to storing this submitted evidence encrypted for up to ${platform.reportRetentionDays} days (the report retention period) and to audited case review by authorized moderators.`,
                      `এই প্রমাণ সর্বোচ্চ ${platform.reportRetentionDays.toLocaleString('bn-BD')} দিন এনক্রিপ্ট করে রাখা ও অনুমোদিত মডারেটরের অডিটসহ পর্যালোচনায় সম্মতি দিচ্ছি।`,
                    )}
                  </label>
                </>
              )}
              {platform?.evidenceEnabled && (
                <p>
                  {t(
                    `Optional details and selected evidence are encrypted and expire with this report within ${platform.reportRetentionDays} days. Only authorized, audited case review may access them.`,
                    `ঐচ্ছিক বিবরণ ও বাছাই করা প্রমাণ এনক্রিপ্ট করা হয় এবং ${platform.reportRetentionDays.toLocaleString('bn-BD')} দিনের মধ্যে রিপোর্টের সঙ্গে মুছে যায়। শুধু অনুমোদিত অডিটসহ পর্যালোচনায় দেখা যায়।`,
                  )}
                </p>
              )}
              <label htmlFor="report-reason">{t('Reason', 'কারণ')}</label>
              <select
                id="report-reason"
                value={reason}
                onChange={(event) =>
                  setReason(event.target.value as typeof reason)
                }
              >
                {REPORT_REASONS.map((value) => (
                  <option key={value} value={value}>
                    {t(...reportCategoryLabels[value])}
                  </option>
                ))}
              </select>
              <p>
                {t(
                  'Reports contain a reason and internal session references, with the retention period in your privacy notice. Optional encrypted chat retention is disclosed separately before chatting. Authorized staff can review reports privately.',
                  'রিপোর্টে কারণ ও অভ্যন্তরীণ সেশন রেফারেন্স থাকে এবং ঘোষিত মেয়াদে মুছে যায়। ঐচ্ছিক এনক্রিপ্ট করা বার্তা সংরক্ষণের তথ্য আলাপের আগেই দেখানো হয়। অনুমোদিত কর্মীরা ব্যক্তিগতভাবে রিপোর্ট পর্যালোচনা করতে পারেন।',
                )}
              </p>
            </>
          ) : (
            <p>
              {dialog === 'block'
                ? t(
                    'Ends this conversation and prevents this pair from matching again while these guest sessions exist. A new session can bypass this block.',
                    'এই আলাপ শেষ হবে এবং এই সেশনগুলো থাকা পর্যন্ত আবার মিলবে না। নতুন সেশন দিয়ে ব্লক এড়ানো সম্ভব।',
                  )
                : t(
                    'This conversation will be cleared. You can’t return to its messages.',
                    'এই আলাপ মুছে যাবে। বার্তাগুলো আর ফিরে পাবেন না।',
                  )}
            </p>
          )}
          {chat.error && (
            <p role="alert">{errorLabels[chat.error] ?? chat.error}</p>
          )}
          {dialog === 'next' && (
            <label>
              <input
                type="checkbox"
                checked={preferences.values.confirmNext}
                onChange={(e) =>
                  preferences.change({ confirmNext: e.target.checked })
                }
              />
              {t(
                'Confirm before changing strangers',
                'আলাপসঙ্গী বদলানোর আগে নিশ্চিত করুন',
              )}
            </label>
          )}
          <div className="dialog-actions">
            {dialog === 'report' && hasRoom && (
              <button
                className="text-link danger-link"
                onClick={() => {
                  setDialog(null);
                  void chat.leave();
                }}
              >
                {t('End chat immediately', 'সঙ্গে সঙ্গে আলাপ শেষ করুন')}
              </button>
            )}
            <button
              className="button secondary"
              disabled={pending}
              onClick={() => {
                setEvidence('');
                setEvidenceConsent(false);
                setDialog(null);
              }}
            >
              {t('Stay here', 'এখানেই থাকুন')}
            </button>
            <button
              className="button primary"
              disabled={
                pending ||
                (dialog === 'report' &&
                  ((Boolean(evidenceText) && !evidenceConsent) ||
                    evidenceText.length > 2000 ||
                    (Boolean(details.trim()) && !detailsConsent)))
              }
              onClick={() => {
                setPending(true);
                const action =
                  dialog === 'next'
                    ? chat.skip()
                    : dialog === 'end'
                      ? chat.leave()
                      : dialog === 'block'
                        ? chat.request('moderation:block', {})
                        : chat.request('moderation:report', {
                            reason,
                            conversationId:
                              chat.room?.conversationId ?? recentRoom,
                            ...(details.trim() && detailsConsent
                              ? {
                                  details: details.trim(),
                                  detailsConsent: true as const,
                                }
                              : {}),
                            ...(evidenceText && evidenceConsent
                              ? {
                                  evidence: evidenceText,
                                  evidenceConsent: true as const,
                                }
                              : {}),
                          });
                void action.then((ok) => {
                  setPending(false);
                  if (ok) {
                    if (dialog === 'report') {
                      setEvidence('');
                      setAttached([]);
                      setDetails('');
                      setDetailsConsent(false);
                      setEvidenceConsent(false);
                    }
                    if (dialog === 'report')
                      setFeedback(
                        t(
                          (Boolean(evidenceText) && evidenceConsent) ||
                            (Boolean(details.trim()) && detailsConsent)
                            ? 'Report and your voluntarily submitted details/evidence were recorded for the disclosed retention period.'
                            : 'Report recorded. No chat text was included.',
                          (Boolean(evidenceText) && evidenceConsent) ||
                            (Boolean(details.trim()) && detailsConsent)
                            ? 'রিপোর্ট ও আপনার সম্মতিতে পাঠানো বিবরণ/প্রমাণ ঘোষিত মেয়াদের জন্য রাখা হয়েছে।'
                            : 'রিপোর্ট রাখা হয়েছে। বার্তার বিষয়বস্তু অন্তর্ভুক্ত হয়নি।',
                        ),
                      );
                    setDialog(null);
                  }
                });
              }}
            >
              {dialog === 'next'
                ? t('Find someone new', 'নতুন কাউকে খুঁজুন')
                : dialog === 'report'
                  ? t('Submit report', 'রিপোর্ট পাঠান')
                  : dialog === 'block'
                    ? t('Block & end', 'ব্লক ও শেষ করুন')
                    : t('End conversation', 'আলাপ শেষ করুন')}
            </button>
          </div>
        </Dialog>
      )}
    </main>
  );
}
