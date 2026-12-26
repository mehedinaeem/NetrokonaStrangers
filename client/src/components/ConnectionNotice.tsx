import { useCopy } from '../lib/i18n';
export function ConnectionNotice({
  online,
  reconnecting,
  retry,
}: {
  online: boolean;
  reconnecting: boolean;
  retry: () => void;
}) {
  const t = useCopy();
  if (online && !reconnecting) return null;
  return (
    <aside className="connection-notice" role="status" aria-live="polite">
      <strong>
        {!online
          ? t('You’re offline.', 'ইন্টারনেট সংযোগ নেই।')
          : t('Reconnecting to the adda…', 'আড্ডায় আবার সংযোগ হচ্ছে…')}
      </strong>
      <p>
        {t(
          'Trying to restore your connection. Reloading offline clears messages.',
          'সংযোগ ফেরানোর চেষ্টা চলছে। অফলাইনে রিলোড করলে বার্তা মুছে যাবে।',
        )}
      </p>
      <button className="button secondary" onClick={retry} disabled={!online}>
        {t('Try connection again', 'আবার সংযোগ চেষ্টা করুন')}
      </button>
    </aside>
  );
}
