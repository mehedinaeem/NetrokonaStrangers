export const chatErrors: Record<string, readonly [string, string]> = {
  MAINTENANCE: [
    'Matching is paused for maintenance. You can finish or end this conversation.',
    'রক্ষণাবেক্ষণের জন্য নতুন আলাপ বন্ধ। চলতি আলাপ চালাতে বা শেষ করতে পারেন।',
  ],
  NOT_MATCHED: [
    'This conversation is no longer available. Last-stranger reports and blocks expire after five minutes or session expiry.',
    'এই আলাপ আর পাওয়া যাচ্ছে না। শেষ আলাপের রিপোর্ট/ব্লক পাঁচ মিনিট বা সেশনের মেয়াদ শেষে বন্ধ হয়।',
  ],
  CONTENT_BLOCKED: [
    'This message was not sent: a basic safety rule flagged abusive language or a threat. Filters can make mistakes.',
    'বার্তা পাঠানো হয়নি: সাধারণ নিরাপত্তা পরীক্ষায় আপত্তিকর ভাষা বা হুমকি ধরা পড়েছে। পরীক্ষায় ভুল হতে পারে।',
  ],
  MESSAGE_REPEATED: [
    'This repeated message was not sent. Avoid sending the same text repeatedly.',
    'একই বার্তা বারবার পাঠানোয় পাঠানো হয়নি। একই লেখা বারবার পাঠাবেন না।',
  ],
  SPAM_DETECTED: [
    'This message resembles spam and was not sent. Reduce repeated text or links.',
    'বার্তাটি স্প্যামের মতো হওয়ায় পাঠানো হয়নি। একই লেখা বা লিংক কমান।',
  ],
  TEMPORARILY_RESTRICTED: [
    'Sending and matching are temporarily paused after repeated safety violations. You can still end, block or report.',
    'বারবার নিরাপত্তার নিয়ম ভাঙায় পাঠানো ও নতুন আলাপ সাময়িক বন্ধ। শেষ করা, ব্লক ও রিপোর্ট করতে পারেন।',
  ],
  ALREADY_REPORTED: [
    'A report for this conversation is already recorded.',
    'এই আলাপের রিপোর্ট ইতিমধ্যে রাখা হয়েছে।',
  ],
  BLOCK_NOT_PERSISTED: [
    'Contact ended and this pair is blocked live. The database copy could not be saved.',
    'আলাপ শেষ ও এই সেশনে ব্লক হয়েছে। ডেটাবেসে কপি রাখা যায়নি।',
  ],
  ALREADY_CONNECTED: [
    'This guest is connected in another tab. Close it before trying again.',
    'এই সেশন অন্য ট্যাবে খোলা আছে। সেটি বন্ধ করে আবার চেষ্টা করুন।',
  ],
  CONNECTION_LOST: [
    'Connection lost. Reconnecting…',
    'সংযোগ বিচ্ছিন্ন। আবার চেষ্টা হচ্ছে…',
  ],
  SESSION_EXPIRED: [
    'Your session expired. Return home and accept the rules again.',
    'সেশনের মেয়াদ শেষ। হোমে ফিরে নিয়ম মেনে আবার শুরু করুন।',
  ],
  SERVICE_RESTARTED: [
    'The service restarted. Return home for a fresh session.',
    'সেবা আবার চালু হয়েছে। হোমে ফিরে নতুন সেশন শুরু করুন।',
  ],
  RATE_LIMITED: [
    'A little too fast. Wait briefly before trying again.',
    'একটু দ্রুত হয়ে যাচ্ছে। কিছুক্ষণ পর চেষ্টা করুন।',
  ],
  REQUEST_TIMEOUT: [
    'No reply from the server. Check your connection before retrying.',
    'সার্ভার থেকে উত্তর নেই। আবার চেষ্টার আগে সংযোগ দেখুন।',
  ],
  PEER_OFFLINE: [
    'Your stranger is reconnecting. This message was not sent.',
    'আলাপসঙ্গী আবার সংযুক্ত হচ্ছেন। বার্তাটি পাঠানো হয়নি।',
  ],
  MESSAGE_LIMIT: [
    'This conversation reached its message limit. End it to start fresh.',
    'এই আলাপে বার্তার সীমা শেষ। নতুনভাবে শুরু করতে আলাপ শেষ করুন।',
  ],
  DUPLICATE_CONFLICT: [
    'This retry differs from the original message.',
    'আবার পাঠানোর লেখাটি মূল বার্তার সঙ্গে মিলছে না।',
  ],
  INVALID_INPUT: [
    'The message is empty, too long or contains unsupported characters.',
    'বার্তা ফাঁকা, বেশি বড় বা অসমর্থিত অক্ষর আছে।',
  ],
  POLICY_CHANGED: [
    'Privacy settings changed. Return home to review the current notice.',
    'গোপনীয়তার নিয়ম বদলেছে। হোমে ফিরে বর্তমান নোটিশ দেখুন।',
  ],
  ORIGIN_NOT_ALLOWED: [
    'This address cannot connect. Open the original site address.',
    'এই ঠিকানা থেকে সংযোগ হচ্ছে না। আসল সাইটের ঠিকানা খুলুন।',
  ],
  SERVICE_UNAVAILABLE: [
    'The service is unavailable. Try again shortly.',
    'সেবা পাওয়া যাচ্ছে না। কিছুক্ষণ পর চেষ্টা করুন।',
  ],
  CAPACITY: [
    'The service is busy. Try again shortly.',
    'সেবায় চাপ বেশি। কিছুক্ষণ পর চেষ্টা করুন।',
  ],
};
