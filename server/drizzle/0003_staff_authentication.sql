ALTER TABLE "audit_logs" DROP CONSTRAINT "audit_bounds";--> statement-breakpoint
ALTER TABLE "settings" DROP CONSTRAINT "settings_bounds";--> statement-breakpoint
ALTER TABLE "admins" ADD COLUMN "totp_secret" text;--> statement-breakpoint
ALTER TABLE "admins" ADD COLUMN "totp_key_id" text;--> statement-breakpoint
ALTER TABLE "admins" ADD COLUMN "totp_last_step" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "audit_logs" ADD COLUMN "target" text;--> statement-breakpoint
ALTER TABLE "audit_logs" ADD COLUMN "reason" text;--> statement-breakpoint
ALTER TABLE "guest_sessions" ADD COLUMN "last_active_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "guest_sessions" ADD COLUMN "conversation_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "guest_sessions" ADD COLUMN "message_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_bounds" CHECK ("audit_logs"."expires_at" > "audit_logs"."created_at" AND "audit_logs"."expires_at" <= "audit_logs"."created_at" + interval '365 days' AND "audit_logs"."action" IN ('content_access','content_access_denied','report_decision','report_assigned','admin_created','settings_updated','login','logout','ban_created','ban_revoked','data_deleted','totp_reset') AND "audit_logs"."purpose" IN ('investigate_report','moderate_report','operator_setup') AND "audit_logs"."outcome" IN ('allowed','denied','error'));--> statement-breakpoint
ALTER TABLE "settings" ADD CONSTRAINT "settings_bounds" CHECK ("settings"."key" IN ('retention_policy','capacity','platform') AND octet_length("settings"."value"::text) <= 8192);