import { INTEREST_VALUES, normalizeInterests } from './interests.js';
export * from './interests.js';
import { reportRequestSchema, blockRequestSchema } from './moderation.js';
export * from './moderation.js';
import { z } from 'zod';
export const healthResponseSchema = z.object({
  status: z.literal('ok'),
  service: z.literal('nazrul-stranger'),
});
export type HealthResponse = z.infer<typeof healthResponseSchema>;
export const guestConsentSchema = z.strictObject({
  rulesAccepted: z.literal(true),
  policyVersion: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .optional(),
  adult: z.literal(true),
});
export const emptyEventSchema = z.strictObject({});
export const interestSchema = z.enum(INTEREST_VALUES);
export const matchRequestSchema = z
  .strictObject({
    interests: z
      .array(interestSchema)
      .max(3)
      .refine((values) => new Set(values).size === values.length)
      .refine((values) => !values.includes('anything') || values.length === 1)
      .default([]),
  })
  .transform((data) => ({ interests: normalizeInterests(data.interests) }));
export const MAX_TEXT_LENGTH = 4000;
export const DEFAULT_TEXT_LENGTH = 2000;
export const messageRequestSchema = z.strictObject({
  conversationId: z.uuid(),
  clientMessageId: z.uuid(),
  text: z
    .string()
    .trim()
    .min(1)
    .max(MAX_TEXT_LENGTH)
    .refine((value) =>
      [...value].every((character) => {
        const point = character.codePointAt(0)!;
        return (
          !(point < 32 && ![9, 10, 13].includes(point)) &&
          point !== 127 &&
          !(point >= 0xd800 && point <= 0xdfff)
        );
      }),
    ),
});
export type MessageRequest = z.infer<typeof messageRequestSchema>;
export type MessageReceipt = {
  conversationId: string;
  clientMessageId: string;
  id: string;
  sentAt: number;
  delivery: 'sent' | 'delivered';
  deliveredAt?: number;
};
export type MessageAck = (
  result:
    { ok: true; message: MessageReceipt } | { ok: false; code: ErrorCode },
) => void;
export const receivedRequestSchema = z.strictObject({
  conversationId: z.uuid(),
  id: z.uuid(),
});
export type ChatMessage = {
  conversationId: string;
  id: string;
  text: string;
  sentAt: number;
} & ({ side: 'self'; clientMessageId: string } | { side: 'stranger' });
export type DeliveryReceipt = {
  conversationId: string;
  id: string;
  deliveredAt: number;
};
export type ChatConfig = {
  maxMessageLength: number;
  typingTimeoutMs: number;
  serverTime: number;
};
export const typingRequestSchema = z.strictObject({
  conversationId: z.uuid(),
  typing: z.boolean(),
});
export type Interest = z.infer<typeof interestSchema>;
export type ErrorCode =
  | 'MAINTENANCE'
  | 'CONTENT_BLOCKED'
  | 'MESSAGE_REPEATED'
  | 'SPAM_DETECTED'
  | 'TEMPORARILY_RESTRICTED'
  | 'ALREADY_REPORTED'
  | 'BLOCK_NOT_PERSISTED'
  | 'NOT_FOUND'
  | 'INVALID_INPUT'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'RATE_LIMITED'
  | 'CAPACITY'
  | 'ALREADY_CONNECTED'
  | 'NOT_CONNECTED'
  | 'NOT_MATCHED'
  | 'PEER_OFFLINE'
  | 'INTERNAL_ERROR'
  | 'DUPLICATE_CONFLICT'
  | 'MESSAGE_LIMIT'
  | 'POLICY_CHANGED';
export type Ack = (
  result: { ok: true } | { ok: false; code: ErrorCode },
) => void;
export const matchmakingStateSchema = z.enum([
  'IDLE',
  'WAITING',
  'MATCHED',
  'RECONNECTING',
  'DISCONNECTED',
]);
export type MatchmakingState = z.infer<typeof matchmakingStateSchema>;
export const conversationGuardSchema = z.strictObject({
  conversationId: z.uuid(),
});
export const leaveRequestSchema = z.strictObject({
  conversationId: z.uuid().optional(),
});
export type PartnerLeftReason =
  'left' | 'skipped' | 'disconnected' | 'expired' | 'blocked' | 'shutdown';
export type MatchmakingStatus = {
  state: MatchmakingState;
  reason?: 'cancelled' | 'timeout' | PartnerLeftReason;
};
export type MatchedPayload = {
  conversationId: string;
  startedAt: number;
  resumed: boolean;
};
export interface ClientEvents {
  'matchmaking:join': (
    data: z.infer<typeof matchRequestSchema>,
    ack?: Ack,
  ) => void;
  'matchmaking:cancel': (data: Record<string, never>, ack?: Ack) => void;
  'matchmaking:skip': (
    data: z.infer<typeof conversationGuardSchema>,
    ack?: Ack,
  ) => void;
  'chat:leave': (data: z.infer<typeof leaveRequestSchema>, ack?: Ack) => void;
  'chat:message': (
    data: z.infer<typeof messageRequestSchema>,
    ack?: MessageAck,
  ) => void;
  'chat:received': (
    data: z.infer<typeof receivedRequestSchema>,
    ack?: Ack,
  ) => void;
  'chat:typing': (data: z.infer<typeof typingRequestSchema>, ack?: Ack) => void;
  'moderation:report': (
    data: z.infer<typeof reportRequestSchema>,
    ack?: Ack,
  ) => void;
  'moderation:block': (
    data: z.infer<typeof blockRequestSchema>,
    ack?: Ack,
  ) => void;
}
export interface ServerEvents {
  'platform:update': (data: PublicPlatform) => void;
  'moderation:restriction': (data: { until: number }) => void;
  'presence:update': (data: { online: number }) => void;
  'matchmaking:state': (data: MatchmakingStatus) => void;
  'matchmaking:waiting': (data: { since: number }) => void;
  'matchmaking:matched': (data: MatchedPayload) => void;
  'chat:partner-left': (data: {
    reason: PartnerLeftReason;
    temporary: boolean;
  }) => void;
  'chat:config': (data: ChatConfig) => void;
  'chat:message': (data: ChatMessage) => void;
  'chat:receipt': (data: DeliveryReceipt) => void;
  'chat:typing': (data: { conversationId: string; typing: boolean }) => void;
  'session:ended': (data: {
    reason: 'expired' | 'renewed' | 'revoked' | 'shutdown';
  }) => void;
  'app:error': (data: { code: ErrorCode }) => void;
}
export const presenceResponseSchema = z.strictObject({
  online: z.number().int().nonnegative(),
});
export const sessionResponseSchema = z.strictObject({
  accepted: z.literal(true),
  expiresAt: z.number(),
  absoluteExpiresAt: z.number(),
});

export const retentionPolicySchema = z.object({
  version: z.string(),
  contentRetention: z.enum(['disabled', 'moderation']),
  retentionHours: z.number().int().min(0).max(72),
  noticeEn: z.string(),
  noticeBn: z.string(),
});
export type RetentionPolicy = z.infer<typeof retentionPolicySchema>;

export const platformResponseSchema = z.strictObject({
  maintenance: z.boolean(),
  announcement: z.string().max(500),
  communityRules: z.string().max(2000),
  reportsEnabled: z.boolean(),
  evidenceEnabled: z.boolean(),
  reportRetentionDays: z.number().int().min(1).max(30),
  restrictionSeconds: z.number().int().min(60).max(3600),
});
export type PublicPlatform = z.infer<typeof platformResponseSchema>;

export const DEFAULT_COMMUNITY_RULES =
  'Be kind. Keep personal details private. No harassment, sexual content, spam or threats.';
export const DEFAULT_COMMUNITY_RULES_BN =
  'ভদ্র থাকুন। ব্যক্তিগত তথ্য গোপন রাখুন। হয়রানি, যৌন বিষয়বস্তু, স্প্যাম বা হুমকি নয়।';

// Explicit public disclosure allowlist; never spread environment/configuration into a response.
export const privacyResponseSchema = z.strictObject({
  persisted: z.boolean(),
  guestDays: z.number().int().min(1).max(30),
  chatDays: z.number().int().min(1).max(30),
  reportDays: z.number().int().min(1).max(30),
  auditDays: z.number().int().min(7).max(365),
  analyticsDays: z.number().int().min(1).max(365),
  sessionIdleSeconds: z.number().int().min(60).max(86400),
  sessionAbsoluteSeconds: z.number().int().min(300).max(604800),
  reconnectSeconds: z.number().int().min(1).max(120),
  adminSessionSeconds: z.number().int().min(300).max(43200),
  operatorEmail: z.email().max(254).nullable(),
});
export type PublicPrivacy = z.infer<typeof privacyResponseSchema>;
export const clientMetricsSchema = z.strictObject({
  screen: z.enum(['small', 'medium', 'large', 'desktop', 'wide']),
  displayMode: z.enum(['pwa', 'browser']),
});
export type ClientMetrics = z.infer<typeof clientMetricsSchema>;
export * from './saved.js';
