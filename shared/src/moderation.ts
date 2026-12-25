import { z } from 'zod';
export const REPORT_REASONS = [
  'harassment',
  'sexual-harassment',
  'threats',
  'hate-speech',
  'spam',
  'private-information',
  'impersonation',
  'other',
] as const;
export const reportReasonSchema = z.enum(REPORT_REASONS);
export type ReportReason = z.infer<typeof reportReasonSchema>;
export const reportCategoryLabels: Record<
  ReportReason,
  readonly [string, string]
> = {
  harassment: ['Harassment', 'হয়রানি'],
  'sexual-harassment': ['Sexual harassment', 'যৌন হয়রানি'],
  threats: ['Threats', 'হুমকি'],
  'hate-speech': ['Hate speech', 'বিদ্বেষমূলক বক্তব্য'],
  spam: ['Spam', 'স্প্যাম'],
  'private-information': ['Sharing private information', 'ব্যক্তিগত তথ্য ছড়ানো'],
  impersonation: ['Impersonation', 'অন্যের পরিচয় ব্যবহার'],
  other: ['Other inappropriate behavior', 'অন্যান্য অনুপযুক্ত আচরণ'],
};
export const severitySchema = z.enum(['low', 'medium', 'high', 'critical']);
export type Severity = z.infer<typeof severitySchema>;
export const reportRequestSchema = z
  .strictObject({
    conversationId: z.uuid().optional(),
    reason: z
      .union([reportReasonSchema, z.literal('sexual-content')])
      .transform((v) =>
        v === 'sexual-content' ? ('sexual-harassment' as const) : v,
      ),
    details: z.string().trim().min(1).max(1000).optional(),
    detailsConsent: z.literal(true).optional(),
    evidence: z.string().trim().min(1).max(2000).optional(),
    evidenceConsent: z.literal(true).optional(),
  })
  .refine(
    (v) =>
      (!v.evidence || v.evidenceConsent === true) &&
      (!v.details || v.detailsConsent === true),
  );
export const blockRequestSchema = z.strictObject({
  conversationId: z.uuid().optional(),
});
export type ReportRequest = z.infer<typeof reportRequestSchema>;
