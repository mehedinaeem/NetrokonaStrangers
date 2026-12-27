import { createHash } from 'node:crypto';
import type { Environment } from '../config/env.js';
export function retentionPolicy(env: Environment) {
  const enabled = env.MESSAGE_RETENTION_MODE === 'moderation';
  const saved = env.SAVED_STRANGERS_ENABLED === 'true';
  const hours = enabled ? env.MODERATION_CONTENT_RETENTION_HOURS : 0;
  const noticeEn = `You can chat without sharing your name or identity. No name, account or personal details are required. Your chat partner cannot see your personal identity unless you share it yourself. ${saved ? `Starting chat accepts encrypted storage of message text and conversation details for up to ${env.SAVED_HISTORY_DAYS} days.${enabled ? ` A separate encrypted moderation copy may be retained for up to ${hours} hours.` : ''} A secure cookie and random ID provide returning access for up to ${env.SAVED_IDENTITY_DAYS} days; losing the cookie loses access. IP address, random device ID, browser/OS and activity times are encrypted in restricted security logs for up to ${env.SAVED_SECURITY_DAYS} days. Staff access to stored messages and security logs requires an open report, authorization and an audit. You can delete history and identity data in Saved Strangers.` : enabled ? `Message text is encrypted and retained for moderation for up to ${hours} hours. Authorized staff may access it only for an open report with an audit.` : 'Ordinary conversation text is not stored on the server.'} ${!saved && env.DATABASE_URL ? `Anonymous session/conversation metadata is kept for up to ${env.GUEST_METADATA_RETENTION_DAYS}/${env.CHAT_METADATA_RETENTION_DAYS} days. ` : ''}Non-identifying aggregate analytics record approximate IP-derived country, region, city and Bangladesh district counts (using a local database without storing raw IP addresses or GPS coordinates) and coarse device, OS, browser, screen-size and PWA-mode categories without device fingerprinting. Text you submit with consent in a report may be stored separately for up to ${env.REPORT_RETENTION_DAYS} days. The server and hosting provider process network information; this is not absolute anonymity or end-to-end encryption.`;
  const noticeBn = `নাম-পরিচয় না জানিয়েই চ্যাট করতে পারবেন। কোনো নাম, অ্যাকাউন্ট বা ব্যক্তিগত তথ্য দেওয়ার প্রয়োজন নেই। আপনি নিজে শেয়ার না করলে চ্যাটসঙ্গী আপনার ব্যক্তিগত পরিচয় দেখতে পান না। ${saved ? `চ্যাট শুরু করলে বার্তার লেখা ও আলাপের তথ্য সর্বোচ্চ ${env.SAVED_HISTORY_DAYS} দিন এনক্রিপ্ট করে রাখতে সম্মতি দিচ্ছেন।${enabled ? ` মডারেশনের পৃথক এনক্রিপ্ট করা কপি সর্বোচ্চ ${hours} ঘণ্টা থাকতে পারে।` : ''} নিরাপদ কুকি ও এলোমেলো আইডি দিয়ে সর্বোচ্চ ${env.SAVED_IDENTITY_DAYS} দিন ফিরে আসতে পারবেন; কুকি হারালে প্রবেশাধিকার হারাবেন। আইপি, এলোমেলো ডিভাইস আইডি, ব্রাউজার/ওএস ও সক্রিয়তার সময় সর্বোচ্চ ${env.SAVED_SECURITY_DAYS} দিন সীমিত নিরাপত্তা লগে এনক্রিপ্ট করে রাখা হয়। সংরক্ষিত বার্তা ও নিরাপত্তা লগ দেখতে কর্মীর খোলা রিপোর্ট, অনুমোদন ও অডিট লাগে। Saved Strangers থেকে ইতিহাস ও আইডির তথ্য মুছতে পারেন।` : enabled ? `মডারেশনের জন্য কথোপকথনের লেখা সর্বোচ্চ ${hours} ঘণ্টা এনক্রিপ্ট করে রাখা হয়। শুধু খোলা রিপোর্টের জন্য অনুমোদিত কর্মী অডিটসহ দেখতে পারেন।` : 'সার্ভারে সাধারণ কথোপকথনের লেখা সংরক্ষণ করা হয় না।'} ${!saved && env.DATABASE_URL ? `বেনামি সেশন/আলাপের মেটাডেটা সর্বোচ্চ ${env.GUEST_METADATA_RETENTION_DAYS}/${env.CHAT_METADATA_RETENTION_DAYS} দিন রাখা হয়। ` : ''}পরিচয়হীন সামগ্রিক পরিসংখ্যানে স্থানীয় ডেটাবেস থেকে আনুমানিক দেশ, অঞ্চল, শহর ও বাংলাদেশের জেলার সংখ্যা (মূল আইপি বা জিপিএস সংরক্ষণ না করে) এবং ডিভাইস, ওএস, ব্রাউজার, স্ক্রিন-সাইজ ও পিডব্লিউএ ধরন (ফিঙ্গারপ্রিন্টিং ছাড়া) রাখা হয়। আপনি সম্মতি দিয়ে রিপোর্টে পাঠানো লেখা সর্বোচ্চ ${env.REPORT_RETENTION_DAYS} দিন আলাদাভাবে রাখা হতে পারে। সার্ভার ও হোস্টিং সেবা নেটওয়ার্কের তথ্য প্রক্রিয়া করে; এটি সম্পূর্ণ অজ্ঞাত থাকা বা এন্ড-টু-এন্ড এনক্রিপশনের নিশ্চয়তা নয়।`;
  const version = createHash('sha256')
    .update(
      JSON.stringify({
        mode: env.MESSAGE_RETENTION_MODE,
        hours,
        guests: env.GUEST_METADATA_RETENTION_DAYS,
        chats: env.CHAT_METADATA_RETENTION_DAYS,
        reports: env.REPORT_RETENTION_DAYS,
        persisted: Boolean(env.DATABASE_URL),
        saved,
        identityDays: env.SAVED_IDENTITY_DAYS,
        historyDays: env.SAVED_HISTORY_DAYS,
        securityDays: env.SAVED_SECURITY_DAYS,
        revision: 7,
        noticeEn,
        noticeBn,
      }),
    )
    .digest('hex');
  return {
    version,
    savedStrangers: saved,
    savedHistoryDays: env.SAVED_HISTORY_DAYS,
    contentRetention: env.MESSAGE_RETENTION_MODE,
    retentionHours: hours,
    noticeEn,
    noticeBn,
  };
}
