import { Dialog } from './Dialog';
import { useCopy } from '../lib/i18n';
import type { ChatPreferences } from '../lib/useChatPreferences';
export function ChatSettings({
  preferences: p,
  onClose,
}: {
  preferences: ChatPreferences;
  onClose: () => void;
}) {
  const t = useCopy();
  return (
    <Dialog
      title={t('Make yourself comfortable', 'আপনার মতো করে নিন')}
      onClose={onClose}
    >
      <div className="guest-settings">
        <label>
          <input
            type="checkbox"
            checked={p.values.sound}
            onChange={(e) => void p.setSound(e.target.checked)}
          />
          <span>
            {t('Message sounds', 'বার্তার শব্দ')}
            <small>
              {t(
                'A quiet tone for new messages and a new match.',
                'নতুন বার্তা ও আলাপসঙ্গীর জন্য হালকা শব্দ।',
              )}
            </small>
          </span>
        </label>
        <label>
          <input
            type="checkbox"
            checked={p.values.notifications && p.permission === 'granted'}
            disabled={p.permission === 'unsupported'}
            onChange={(e) => void p.setNotifications(e.target.checked)}
          />
          <span>
            {t('Browser notifications', 'ব্রাউজার নোটিফিকেশন')}
            <small>
              {t(
                'Generic alerts only, while this tab is open. No message text or identity on your lock screen.',
                'শুধু সাধারণ জানান দেওয়া, এই ট্যাব খোলা থাকলে। লক স্ক্রিনে বার্তা বা পরিচয় দেখায় না।',
              )}
            </small>
          </span>
        </label>
        {p.permission === 'denied' && (
          <p role="status">
            {t(
              'Notifications are blocked in browser settings. Change the site permission there, then enable them here.',
              'ব্রাউজার সেটিংসে নোটিফিকেশন বন্ধ আছে। সেখানে অনুমতি বদলে এখানে চালু করুন।',
            )}
          </p>
        )}
        {p.permission === 'unsupported' && (
          <p>
            {t(
              'This browser does not offer notifications here. Some phones require installing the app first.',
              'এখানে এই ব্রাউজারে নোটিফিকেশন নেই। কিছু ফোনে আগে অ্যাপ ইনস্টল করতে হয়।',
            )}
          </p>
        )}
        <label>
          <input
            type="checkbox"
            checked={p.values.confirmNext}
            onChange={(e) => p.change({ confirmNext: e.target.checked })}
          />
          <span>
            {t('Confirm before Next stranger', 'পরের আলাপসঙ্গীর আগে নিশ্চিত করুন')}
            <small>
              {t(
                'End chat and Block always stay immediate.',
                'আলাপ শেষ ও ব্লক সবসময় সঙ্গে সঙ্গে কাজ করে।',
              )}
            </small>
          </span>
        </label>
        <p>
          {t(
            'Only these preferences, theme and language are saved on this device. Conversations and interests are not saved.',
            'এই ডিভাইসে শুধু এই পছন্দ, থিম ও ভাষা থাকে। আলাপ বা আগ্রহ জমা হয় না।',
          )}
        </p>
        {p.feedback && (
          <p role="status">
            {p.feedback === 'sound-unavailable'
              ? t(
                  'Sound could not start. Try enabling it again after interacting with the page.',
                  'শব্দ চালু হয়নি। পাতায় কিছু করার পর আবার চেষ্টা করুন।',
                )
              : t(
                  'Notifications are unavailable. You can continue chatting normally.',
                  'নোটিফিকেশন চালু হয়নি। স্বাভাবিকভাবে আলাপ চালিয়ে যেতে পারেন।',
                )}
          </p>
        )}
        <button className="button primary" onClick={onClose}>
          {t('Done', 'ঠিক আছে')}
        </button>
      </div>
    </Dialog>
  );
}
