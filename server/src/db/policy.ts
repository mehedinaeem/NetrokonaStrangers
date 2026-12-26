import { createHash } from 'node:crypto';
import type { Environment } from '../config/env.js';
export function retentionPolicy(env: Environment) {
  const enabled = env.MESSAGE_RETENTION_MODE === 'moderation';
  const saved = env.SAVED_STRANGERS_ENABLED === 'true';
  const hours = enabled ? env.MODERATION_CONTENT_RETENTION_HOURS : 0;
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
        revision: 6,
      }),
    )
    .digest('hex');
  const noticeEn = [
    'You can chat without sharing your name or identity. No name, account or personal details are required.',
    enabled
      ? `When both guests accept this notice, chat text is encrypted and stored for up to ${hours} hours. Staff may access it only for a valid open report, with an audit record.`
      : !saved
        ? 'Ordinary conversation text is not stored.'
        : '',
    saved
      ? `Saved Strangers creates a persistent pseudonymous identity and keeps conversation history in encrypted storage of message text for up to ${env.SAVED_HISTORY_DAYS} days; encrypted security logs, including your IP address, are kept for up to ${env.SAVED_SECURITY_DAYS} days.`
      : '',
    'Your chat partner cannot see your personal identity unless you share it yourself.',
  ]
    .filter(Boolean)
    .join(' ');
  const noticeBn = [
    'নাম-পরিচয় না জানিয়েই চ্যাট করতে পারবেন। কোনো নাম, অ্যাকাউন্ট বা ব্যক্তিগত তথ্য দেওয়ার প্রয়োজন নেই।',
    enabled
      ? `এই নোটিশে দুজন অতিথি সম্মতি দিলে, চ্যাটের লেখা এনক্রিপ্ট করে সর্বোচ্চ ${hours} ঘণ্টা রাখা হয়। বৈধ খোলা রিপোর্টের জন্যই অনুমোদিত কর্মীরা নিরীক্ষা নথিসহ এটি দেখতে পারেন।`
      : !saved
        ? 'সাধারণ চ্যাটের লেখা সংরক্ষণ করা হয় না।'
        : '',
    saved
      ? `Saved Strangers একটি স্থায়ী ছদ্মনাম পরিচয় তৈরি করে এবং এনক্রিপ্ট করা বার্তার লেখা কথোপকথনের ইতিহাস হিসেবে সর্বোচ্চ ${env.SAVED_HISTORY_DAYS} দিন রাখে; আপনার আইপি ঠিকানাসহ এনক্রিপ্ট করা নিরাপত্তা লগ সর্বোচ্চ ${env.SAVED_SECURITY_DAYS} দিন রাখা হয়।`
      : '',
    'আপনি নিজে শেয়ার না করলে চ্যাটসঙ্গী আপনার ব্যক্তিগত পরিচয় দেখতে পান না।',
  ]
    .filter(Boolean)
    .join(' ');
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
