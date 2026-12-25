import {
  REPORT_REASONS,
  DEFAULT_COMMUNITY_RULES,
} from '@nazrul-stranger/shared';
import { z } from 'zod';
export const loginSchema = z.strictObject({
  username: z.string().regex(/^[a-zA-Z0-9_.-]{3,64}$/),
  password: z.string().min(1).max(128),
  code: z
    .string()
    .regex(/^\d{6}$/)
    .optional(),
});
export const querySchema = z.strictObject({
  page: z.coerce.number().int().min(1).max(1000).default(1),
  search: z.string().max(64).default(''),
  filter: z
    .enum([
      'all',
      'active',
      'open',
      'resolved',
      'banned',
      'low',
      'medium',
      'high',
      'critical',
    ])
    .default('all'),
});
export const reasonSchema = z.enum([
  ...REPORT_REASONS,
  'rules-violation',
  'sexual-content',
]);
export const platformSchema = z.strictObject({
  maintenance: z.boolean().default(false),
  maxConnections: z.number().int().min(1).max(2000).default(500),
  maxMessageLength: z.number().int().min(1).max(2000).default(2000),
  httpRate: z.number().int().min(1).max(10000).default(120),
  chatRate: z.number().int().min(1).max(600).default(60),
  eventRate: z.number().int().min(1).max(10000).default(300),
  reportsEnabled: z.boolean().default(true),
  announcement: z.string().max(500).default(''),
  communityRules: z.string().max(2000).default(DEFAULT_COMMUNITY_RULES),
  savedIdentityDays: z.number().int().min(1).max(90).default(30),
  savedHistoryDays: z.number().int().min(1).max(30).default(7),
  savedSecurityDays: z.number().int().min(1).max(7).default(3),
  retentionMode: z.enum(['disabled', 'moderation']).default('disabled'),
  retentionHours: z.number().int().min(1).max(72).default(24),
  guestDays: z.number().int().min(1).max(30).default(7),
  chatDays: z.number().int().min(1).max(30).default(7),
  reportDays: z.number().int().min(1).max(30).default(7),
});
export type PlatformSettings = z.infer<typeof platformSchema>;
