import { useState } from 'react';
import { Dialog } from './Dialog';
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
    [feedback, setFeedback] = useState('');
  if (!session?.enabled) return null;
  return (
    <>
      <button
        className="icon-button save-stranger"
        disabled={!conversationId || !connected || !session.id}
        aria-label={t('Save stranger', 'আলাপসঙ্গী সংরক্ষণ করুন')}
        onClick={() => {
          setFeedback('');
          setOpen(true);
        }}
      >
        ♡
      </button>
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
              setPending(true);
              void savedRequest('/strangers', session.csrf, {
                conversationId,
                nickname,
              })
                .then(() => setFeedback(t('Saved.', 'সংরক্ষিত হয়েছে।')))
                .catch((e) => setFeedback(e.message))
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
            {feedback && <p role="status">{feedback}</p>}
          </form>
        </Dialog>
      )}
    </>
  );
}
