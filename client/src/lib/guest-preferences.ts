export type GuestPreferences = {
  sound: boolean;
  notifications: boolean;
  confirmNext: boolean;
};
export const defaultGuestPreferences: GuestPreferences = {
  sound: false,
  notifications: false,
  confirmNext: true,
};
export function parseGuestPreferences(raw: string | null): GuestPreferences {
  try {
    const value = JSON.parse(raw ?? 'null');
    return {
      sound: value?.sound === true,
      notifications: value?.notifications === true,
      confirmNext: value?.confirmNext !== false,
    };
  } catch {
    return { ...defaultGuestPreferences };
  }
}
export const genericNotification = (
  kind: 'message' | 'match',
  language: 'en' | 'bn',
) => ({
  title: 'Netrokona Strangers',
  body:
    language === 'bn'
      ? kind === 'message'
        ? 'আপনার খোলা চ্যাটে নতুন বার্তা এসেছে।'
        : 'আপনার আলাপসঙ্গী প্রস্তুত।'
      : kind === 'message'
        ? 'A new message is waiting in your open chat.'
        : 'Your stranger is ready.',
  tag: 'nazrul-chat',
  icon: '/icons/icon-192.png',
  badge: '/icons/icon-192.png',
  data: { url: '/#/chat' },
});
