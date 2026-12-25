ALTER TABLE "daily_analytics" DROP CONSTRAINT "analytics_bounds";--> statement-breakpoint
ALTER TABLE "daily_analytics" ADD COLUMN "active_guest_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "daily_analytics" ADD COLUMN "peak_concurrency" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "guest_sessions" ADD COLUMN "last_active_day" date;--> statement-breakpoint
CREATE INDEX "guest_activity_idx" ON "guest_sessions" USING btree ("last_active_at");--> statement-breakpoint
ALTER TABLE "admins" ADD CONSTRAINT "admin_totp_bounds" CHECK ("admins"."totp_last_step" >= 0 AND (("admins"."totp_secret" IS NULL AND "admins"."totp_key_id" IS NULL) OR (octet_length("admins"."totp_secret") BETWEEN 1 AND 512 AND length("admins"."totp_key_id")=64)));--> statement-breakpoint
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_metadata_bounds" CHECK (("audit_logs"."target" IS NULL OR length("audit_logs"."target")<=128) AND ("audit_logs"."reason" IS NULL OR length("audit_logs"."reason")<=64));--> statement-breakpoint
ALTER TABLE "daily_analytics" ADD CONSTRAINT "analytics_bounds" CHECK ("daily_analytics"."day" BETWEEN '2020-01-01'::date AND '2100-01-01'::date AND "daily_analytics"."active_guest_count" >= 0 AND "daily_analytics"."peak_concurrency" >= 0 AND "daily_analytics"."guest_count" >= 0 AND "daily_analytics"."chat_count" >= 0 AND "daily_analytics"."message_count" >= 0 AND "daily_analytics"."report_count" >= 0 AND "daily_analytics"."duration_seconds" >= 0);--> statement-breakpoint
ALTER TABLE "guest_sessions" ADD CONSTRAINT "guest_counters" CHECK ("guest_sessions"."conversation_count" >= 0 AND "guest_sessions"."message_count" >= 0);--> statement-breakpoint
ALTER TABLE "reports" ADD CONSTRAINT "evidence_bounds" CHECK (("reports"."evidence_ciphertext" IS NULL AND "reports"."evidence_key_id" IS NULL) OR (octet_length("reports"."evidence_ciphertext") BETWEEN 1 AND 16000 AND length("reports"."evidence_key_id")=64));
--> statement-breakpoint
-- Case-scoped audited deletion may see ciphertext only to delete matching rows.
ALTER POLICY message_read ON messages USING (
  EXISTS(SELECT 1 FROM audit_logs d JOIN reports dr ON dr.id::text=d.target JOIN admins da ON da.id=d.actor_id WHERE d.id::text=current_setting('nazrul.delete_access',true) AND d.action='data_deleted' AND d.outcome='allowed' AND d.created_at>now()-interval '5 minutes' AND d.expires_at>now() AND da.active AND da.role='administrator' AND dr.chat_session_id=messages.chat_session_id) OR
  current_setting('nazrul.counting',true) = 'on' OR
  (current_setting('nazrul.cleanup',true) = 'on' AND (expires_at <= now() OR EXISTS(SELECT 1 FROM settings WHERE key = 'retention_policy' AND value->>'contentRetention' = 'disabled')))
  OR (expires_at > now() AND EXISTS (
    SELECT 1 FROM audit_logs a JOIN reports r ON r.id = a.report_id JOIN admins m ON m.id = a.actor_id
    WHERE a.id::text = current_setting('nazrul.content_access',true)
      AND a.action = 'content_access' AND a.purpose = 'investigate_report' AND a.outcome = 'allowed'
      AND a.created_at > now() - interval '5 minutes' AND a.expires_at > now()
      AND m.active AND (m.role = 'administrator' OR (m.role = 'moderator' AND r.assigned_admin_id = m.id))
      AND r.status IN ('open','under_review') AND r.expires_at > now() AND r.chat_session_id = messages.chat_session_id
  ))
);
