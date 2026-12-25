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
          'Your current draft stays only in this tab. We’ll try to restore the same conversation during the brief recovery window. An offline reload cannot restore messages.',
          'আপনার খসড়া শুধু এই ট্যাবে থাকে। অল্প সময়ের মধ্যে একই আলাপে ফেরার চেষ্টা হবে। অফলাইনে রিলোড করলে বার্তা ফিরবে না।',
        )}
      </p>
      <button className="button secondary" onClick={retry} disabled={!online}>
        {t('Try connection again', 'আবার সংযোগ চেষ্টা করুন')}
      </button>
    </aside>
  );
}
