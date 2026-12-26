import type { RetentionPolicy } from '@nazrul-stranger/shared';
import { useCopy } from '../lib/i18n';
export function RetentionNotice({
  policy,
  error,
}: {
  policy: RetentionPolicy | null;
  error: boolean;
}) {
  const t = useCopy();
  if (policy && !error)
    return (
      <details className="retention-notice retention-disclosure">
        <summary>
          {t('Before you chat: data & privacy', 'আলাপের আগে: তথ্য ও গোপনীয়তা')}
        </summary>
        <p>{t(policy.noticeEn, policy.noticeBn)}</p>
      </details>
    );
  return (
    <div className="retention-notice" role={error ? 'alert' : 'note'}>
      <strong>
        {t('Before you chat: data & privacy', 'আলাপের আগে: তথ্য ও গোপনীয়তা')}
      </strong>
      <p>
        {policy
          ? t(policy.noticeEn, policy.noticeBn)
          : error
            ? t(
                'Privacy information could not load. Reload this page before starting chat.',
                'গোপনীয়তার তথ্য লোড হয়নি। চ্যাট শুরুর আগে পাতা রিফ্রেশ করুন।',
              )
            : t(
                'Loading the current privacy notice…',
                'বর্তমান গোপনীয়তার তথ্য লোড হচ্ছে…',
              )}
      </p>
    </div>
  );
}
