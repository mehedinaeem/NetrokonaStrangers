import type { RetentionPolicy } from '@nazrul-stranger/shared';
import { useCopy } from '../lib/i18n';
export function RetentionNotice({
  policy,
  error,
  compact = false,
}: {
  policy: RetentionPolicy | null;
  error: boolean;
  compact?: boolean;
}) {
  const t = useCopy();
  if (policy && !error)
    return (
      <details className="retention-notice retention-disclosure">
        <summary>
          {t('Before you chat: data & privacy', 'আলাপের আগে: তথ্য ও গোপনীয়তা')}
        </summary>
        <p>
          {compact
            ? t(
                'You can chat without sharing your name or identity. No name, account or personal details are required. Your chat partner cannot see your personal identity unless you share it yourself.',
                'নাম-পরিচয় না জানিয়েই চ্যাট করতে পারবেন। কোনো নাম, অ্যাকাউন্ট বা ব্যক্তিগত তথ্য দেওয়ার প্রয়োজন নেই। আপনি নিজে শেয়ার না করলে চ্যাটসঙ্গী আপনার ব্যক্তিগত পরিচয় দেখতে পান না।',
              )
            : t(policy.noticeEn, policy.noticeBn)}
        </p>
        {compact && (
          <a className="text-link" href="#/privacy">
            {t('Full privacy notice', 'সম্পূর্ণ গোপনীয়তার নোটিশ')}
          </a>
        )}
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
