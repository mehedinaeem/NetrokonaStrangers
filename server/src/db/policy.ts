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
        revision: 5,
      }),
    )
    .digest('hex');
  return {
    version,
    savedStrangers: saved,
    savedHistoryDays: env.SAVED_HISTORY_DAYS,
    contentRetention: env.MESSAGE_RETENTION_MODE,
    retentionHours: hours,
    noticeEn: `You can chat without sharing your name or identity. No name, account or personal details are required. Your chat partner cannot see your personal identity unless you share it yourself.`,
    noticeBn: `নাম-পরিচয় না জানিয়েই চ্যাট করতে পারবেন। কোনো নাম, অ্যাকাউন্ট বা ব্যক্তিগত তথ্য দেওয়ার প্রয়োজন নেই। আপনি নিজে শেয়ার না করলে চ্যাটসঙ্গী আপনার ব্যক্তিগত পরিচয় দেখতে পান না। `,
  };
}
