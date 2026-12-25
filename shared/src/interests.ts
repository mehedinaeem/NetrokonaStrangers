export const UPAZILA_PREFERENCES = [
  ['area-sadar', 'Netrokona Sadar', 'নেত্রকোণা সদর'],
  ['area-atpara', 'Atpara', 'আটপাড়া'],
  ['area-barhatta', 'Barhatta', 'বারহাট্টা'],
  ['area-durgapur', 'Durgapur', 'দুর্গাপুর'],
  ['area-kalmakanda', 'Kalmakanda', 'কলমাকান্দা'],
  ['area-kendua', 'Kendua', 'কেন্দুয়া'],
  ['area-khaliajuri', 'Khaliajuri', 'খালিয়াজুরী'],
  ['area-madan', 'Madan', 'মদন'],
  ['area-mohanganj', 'Mohanganj', 'মোহনগঞ্জ'],
  ['area-purbadhala', 'Purbadhala', 'পূর্বধলা'],
] as const;
export const INTEREST_CATEGORIES = [
  ['friendship', 'Friendship', 'বন্ধুত্ব'],
  ['campus', 'Local life', 'স্থানীয় জীবন'],
  ['study', 'Study', 'পড়াশোনা'],
  ['research', 'Research', 'গবেষণা'],
  ['career', 'Career', 'ক্যারিয়ার'],
  ['music', 'Music', 'গান'],
  ['literature', 'Literature', 'সাহিত্য'],
  ['technology', 'Technology', 'প্রযুক্তি'],
  ['talking', 'Just talking', 'শুধু আড্ডা'],
  ['travel', 'Travel & haors', 'ভ্রমণ ও হাওর'],
  ['food', 'Local food', 'স্থানীয় খাবার'],
  ['culture', 'Culture & stories', 'সংস্কৃতি ও গল্প'],
  ['football', 'Sports', 'খেলাধুলা'],
] as const;
export const INTEREST_VALUES = [
  ...UPAZILA_PREFERENCES.map(([id]) => id),
  'anything',
  'friendship',
  'campus',
  'study',
  'research',
  'career',
  'music',
  'literature',
  'technology',
  'talking',
  'tea',
  'books',
  'football',
  'travel',
  'food',
  'culture',
] as const;
export type InterestValue = (typeof INTEREST_VALUES)[number];
export function normalizeInterests(
  values: readonly InterestValue[],
): InterestValue[] {
  if (values.includes('anything')) return [];
  return [
    ...new Set(
      values.map((value) =>
        value === 'books' ? 'literature' : value === 'tea' ? 'talking' : value,
      ),
    ),
  ];
}
