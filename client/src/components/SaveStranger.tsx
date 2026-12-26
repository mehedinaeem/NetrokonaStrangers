import { useEffect, useState } from 'react';
import { Dialog } from './Dialog';
import { Icon } from './Icon';
import { useCopy } from '../lib/i18n';
import { savedRequest, useSavedSession } from '../lib/saved-api';
export function SaveStranger({
  conversationId,
  connected,
}: {
  conversationId?: string;
  connected: boolean;
}) {
  const t = useCopy();
  const { session } = useSavedSession();
  const [open, setOpen] = useState(false),
    [nickname, setNickname] = useState(''),
    [pending, setPending] = useState(false),
    [feedback, setFeedback] = useState(''),
    [notice, setNotice] = useState(false);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(false), 10000);
    return () => window.clearTimeout(timer);
  }, [notice]);
  if (!session?.enabled) return null;
  return (
    <>
      <button
        className="icon-button save-stranger"
        disabled={!conversationId || !connected || !session.id}
        aria-label={t('Save stranger', 'আলাপসঙ্গী সংরক্ষণ করুন')}
        onClick={() => {
          setFeedback('');
          setNotice(false);
          setOpen(true);
        }}
      >
        ♡
      </button>
      {notice && (
        <aside className="save-notification">
          <p role="status" aria-atomic="true">
            {t(
              'Saved! Find them in Saved on the homepage. See their online status when you both save each other.',
              'সংরক্ষিত! হোমপেজের ‘সংরক্ষিত’ তালিকায় পাবেন। দুজনই সংরক্ষণ করলে অনলাইন অবস্থা দেখা যাবে।',
            )}
          </p>
          <button
            type="button"
            className="icon-button"
            aria-label={t('Dismiss notification', 'নোটিফিকেশন বন্ধ করুন')}
            onClick={() => setNotice(false)}
          >
            <Icon name="close" />
          </button>
        </aside>
      )}
      {open && (
        <Dialog
          title={t('Save stranger', 'আলাপসঙ্গী সংরক্ষণ')}
          onClose={() => {
            if (!pending) setOpen(false);
          }}
        >
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (pending) return;
              setFeedback('');
              setPending(true);
              void savedRequest('/strangers', session.csrf, {
                conversationId,
                nickname,
              })
                .then(() => {
                  setOpen(false);
                  setNickname('');
                  setNotice(true);
                })
                .catch((error: unknown) =>
                  setFeedback(
                    error instanceof Error
                      ? error.message
                      : t(
                          'Could not save. Please try again.',
                          'সংরক্ষণ হয়নি। আবার চেষ্টা করুন।',
                        ),
                  ),
                )
                .finally(() => setPending(false));
            }}
          >
            <label htmlFor="saved-nickname">
              {t('Nickname (optional)', 'ডাকনাম (ঐচ্ছিক)')}
            </label>
            <input
              id="saved-nickname"
              value={nickname}
              maxLength={40}
              onChange={(e) => setNickname(e.target.value)}
              autoComplete="off"
            />
            <div className="dialog-actions">
              <button className="button primary" disabled={pending}>
                {t('Save stranger', 'সংরক্ষণ করুন')}
              </button>
              <a className="text-link" href="#/saved">
                {t('Saved Strangers', 'সংরক্ষিত আলাপসঙ্গী')}
              </a>
            </div>
            {feedback && <p role="alert">{feedback}</p>}
          </form>
        </Dialog>
      )}
    </>
  );
}
