export type GuestPreferences = {
  sound: boolean;
  notifications: boolean;
  confirmNext: boolean;
};
export const defaultGuestPreferences: GuestPreferences = {
  sound: true,
  notifications: true,
  confirmNext: true,
};
export function parseGuestPreferences(raw: string | null): GuestPreferences {
  try {
    const value = JSON.parse(raw ?? 'null');
    return {
      sound: typeof value?.sound === 'boolean' ? value.sound : true,
      notifications:
        typeof value?.notifications === 'boolean' ? value.notifications : true,
      confirmNext:
        typeof value?.confirmNext === 'boolean' ? value.confirmNext : true,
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
