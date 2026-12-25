export const conversationStarters = [
  [
    'Which place in Netrokona do you love most?',
    'নেত্রকোণার কোন জায়গাটি আপনার সবচেয়ে প্রিয়?',
  ],
  ['A song you’ve had on repeat lately?', 'ইদানীং কোন গান বারবার শুনছেন?'],
  [
    'What’s something you’d like to learn this year?',
    'এ বছর নতুন কী শিখতে চান?',
  ],
  [
    'Balish mishti or tea for an evening adda?',
    'সন্ধ্যার আড্ডায় বালিশ মিষ্টি, নাকি চা?',
  ],
  [
    'Bijoypur hills or a boat ride in the haor?',
    'বিজয়পুরের পাহাড়, নাকি হাওরে নৌকাভ্রমণ?',
  ],
  [
    'What local story would you tell a visitor?',
    'বাইরের কাউকে নেত্রকোণার কী গল্প বলবেন?',
  ],
] as const;
export const emojiChoices = [
  ['👋', 'Wave', 'হাত নাড়া'],
  ['😊', 'Smile', 'হাসি'],
  ['😂', 'Laugh', 'হাসাহাসি'],
  ['🙂', 'Slight smile', 'হালকা হাসি'],
  ['🤔', 'Thinking', 'ভাবনা'],
  ['🥹', 'Moved', 'আবেগ'],
  ['🙌', 'Celebrate', 'আনন্দ'],
  ['👍', 'Thumbs up', 'সমর্থন'],
  ['☕', 'Tea', 'চা'],
  ['📚', 'Books', 'বই'],
  ['🎵', 'Music', 'গান'],
  ['🌿', 'Leaf', 'সবুজ পাতা'],
  ['💚', 'Green heart', 'সবুজ হৃদয়'],
  ['✨', 'Sparkles', 'ঝিলিক'],
  ['🌼', 'Flower', 'ফুল'],
  ['😅', 'Relieved smile', 'স্বস্তির হাসি'],
] as const;
export function formatDuration(seconds: number, language: 'en' | 'bn') {
  const total = Math.max(0, Math.floor(seconds));
  const parts =
    total >= 3600
      ? [Math.floor(total / 3600), Math.floor(total / 60) % 60, total % 60]
      : [Math.floor(total / 60), total % 60];
  return parts
    .map((n) =>
      n.toLocaleString(language === 'bn' ? 'bn-BD' : 'en-BD', {
        minimumIntegerDigits: 2,
        useGrouping: false,
      }),
    )
    .join(':');
}
