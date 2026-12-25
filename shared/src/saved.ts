import { z } from 'zod';
export const savedActionSchema = z.strictObject({
  id: z.uuid(),
  action: z.enum(['rename', 'remove', 'block', 'invite']),
  nickname: z.string().trim().max(40).optional(),
});
export const savePartnerSchema = z.strictObject({
  conversationId: z.uuid(),
  nickname: z.string().trim().max(40).default(''),
});
export const savedInviteSchema = z.strictObject({
  id: z.uuid(),
  accept: z.boolean(),
});
export const savedReportSchema = z.strictObject({
  id: z.uuid(),
  conversationId: z.uuid().optional(),
  reason: z.enum([
    'harassment',
    'sexual-harassment',
    'threats',
    'hate-speech',
    'spam',
    'private-information',
    'impersonation',
    'other',
  ]),
});
export const savedSessionSchema = z.strictObject({
  enabled: z.boolean(),
  id: z.uuid().optional(),
  csrf: z.string().optional(),
  expiresAt: z.string().optional(),
  identityDays: z.number(),
  historyDays: z.number(),
  securityDays: z.number(),
});
export const savedListSchema = z.object({
  strangers: z.array(
    z.object({
      id: z.uuid(),
      nickname: z.string(),
      mutual: z.boolean(),
      blocked: z.boolean(),
      online: z.boolean().nullable(),
    }),
  ),
  invitations: z.array(
    z.object({ id: z.uuid(), strangerId: z.uuid(), expiresAt: z.string() }),
  ),
});
export const savedHistorySchema = z.object({
  conversations: z.array(
    z.object({
      id: z.uuid(),
      startedAt: z.string(),
      endedAt: z.string().nullable(),
      expiresAt: z.string(),
      peer: z.uuid(),
    }),
  ),
});
export const savedMessagesSchema = z.object({
  messages: z.array(
    z.object({
      id: z.uuid(),
      sender: z.uuid(),
      recipient: z.uuid(),
      text: z.string(),
      sentAt: z.string(),
      deliveredAt: z.string().nullable(),
      readAt: z.string().nullable(),
    }),
  ),
  hasMore: z.boolean(),
});
export type SavedSession = z.infer<typeof savedSessionSchema>;
export type SavedList = z.infer<typeof savedListSchema>;
export type SavedHistory = z.infer<typeof savedHistorySchema>;
export type SavedMessages = z.infer<typeof savedMessagesSchema>;
