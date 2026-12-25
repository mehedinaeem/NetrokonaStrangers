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
          title={t('Save this stranger', 'আলাপসঙ্গীকে সংরক্ষণ করুন')}
          onClose={() => {
            if (!pending) setOpen(false);
          }}
        >
          <p>
            {t(
              'Saving is private. Saving each other consents to future invitations and sharing online status. A new direct chat starts only after an invitation is accepted.',
              'সংরক্ষণ ব্যক্তিগত। দুজন সংরক্ষণ করলে পরের আমন্ত্রণ ও অনলাইন অবস্থা দেখাতে সম্মতি হয়। নতুন আমন্ত্রণ গ্রহণ করলেই সরাসরি আড্ডা শুরু হবে।',
            )}
          </p>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              setPending(true);
              void savedRequest('/strangers', session.csrf, {
                conversationId,
                nickname,
              })
                .then(() =>
                  setFeedback(
                    t(
                      'Saved. Manage this contact in Saved Strangers.',
                      'সংরক্ষিত। Saved Strangers থেকে পরিবর্তন করতে পারেন।',
                    ),
                  ),
                )
                .catch((e) => setFeedback(e.message))
                .finally(() => setPending(false));
            }}
          >
            <label htmlFor="saved-nickname">
              {t('Private nickname (optional)', 'ব্যক্তিগত ডাকনাম (ঐচ্ছিক)')}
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
