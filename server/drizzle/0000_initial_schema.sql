CREATE TABLE "admin_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"admin_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "admin_session_bounds" CHECK (length("admin_sessions"."token_hash") = 64 AND "admin_sessions"."expires_at" > "admin_sessions"."created_at" AND "admin_sessions"."expires_at" <= "admin_sessions"."created_at" + interval '12 hours')
);
--> statement-breakpoint
CREATE TABLE "admins" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"username" text NOT NULL,
	"password_hash" text NOT NULL,
	"role" text DEFAULT 'moderator' NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "admin_values" CHECK (length("admins"."username") BETWEEN 3 AND 64 AND length("admins"."password_hash") BETWEEN 20 AND 256 AND "admins"."role" IN ('administrator','moderator','auditor'))
);
--> statement-breakpoint
CREATE TABLE "audit_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"actor_id" uuid,
	"report_id" uuid,
	"action" text NOT NULL,
	"purpose" text NOT NULL,
	"outcome" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "audit_bounds" CHECK ("audit_logs"."expires_at" > "audit_logs"."created_at" AND "audit_logs"."expires_at" <= "audit_logs"."created_at" + interval '365 days' AND "audit_logs"."action" IN ('content_access','content_access_denied','report_decision','report_assigned','admin_created','settings_updated') AND "audit_logs"."purpose" IN ('investigate_report','moderate_report','operator_setup') AND "audit_logs"."outcome" IN ('allowed','denied','error'))
);
--> statement-breakpoint
CREATE TABLE "bans" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"guest_session_id" uuid NOT NULL,
	"report_id" uuid,
	"created_by" uuid,
	"reason" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone,
	CONSTRAINT "ban_bounds" CHECK (length("bans"."reason") BETWEEN 1 AND 64 AND "bans"."expires_at" > "bans"."created_at" AND "bans"."expires_at" <= "bans"."created_at" + interval '30 days')
);
--> statement-breakpoint
CREATE TABLE "blocked_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"blocker_id" uuid NOT NULL,
	"blocked_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "blocked_values" CHECK ("blocked_sessions"."blocker_id" <> "blocked_sessions"."blocked_id" AND "blocked_sessions"."expires_at" > "blocked_sessions"."created_at" AND "blocked_sessions"."expires_at" <= "blocked_sessions"."created_at" + interval '7 days')
);
--> statement-breakpoint
CREATE TABLE "chat_sessions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"first_guest_id" uuid,
	"second_guest_id" uuid,
	"started_at" timestamp with time zone NOT NULL,
	"ended_at" timestamp with time zone,
	"last_activity_at" timestamp with time zone NOT NULL,
	"duration_seconds" integer DEFAULT 0 NOT NULL,
	"message_count" integer DEFAULT 0 NOT NULL,
	"end_reason" text,
	"retention_mode" text DEFAULT 'disabled' NOT NULL,
	"policy_version" text NOT NULL,
	"retained_until" timestamp with time zone NOT NULL,
	CONSTRAINT "chat_times" CHECK ("chat_sessions"."last_activity_at" >= "chat_sessions"."started_at" AND ("chat_sessions"."ended_at" IS NULL OR "chat_sessions"."ended_at" >= "chat_sessions"."started_at") AND "chat_sessions"."duration_seconds" >= 0 AND "chat_sessions"."message_count" >= 0 AND "chat_sessions"."retained_until" > "chat_sessions"."started_at" AND "chat_sessions"."retained_until" <= "chat_sessions"."started_at" + interval '30 days'),
	CONSTRAINT "chat_participants" CHECK ("chat_sessions"."first_guest_id" IS NULL OR "chat_sessions"."second_guest_id" IS NULL OR "chat_sessions"."first_guest_id" <> "chat_sessions"."second_guest_id"),
	CONSTRAINT "chat_mode" CHECK ("chat_sessions"."retention_mode" IN ('disabled','moderation'))
);
--> statement-breakpoint
CREATE TABLE "daily_analytics" (
	"day" date PRIMARY KEY NOT NULL,
	"guest_count" integer DEFAULT 0 NOT NULL,
	"chat_count" integer DEFAULT 0 NOT NULL,
	"message_count" integer DEFAULT 0 NOT NULL,
	"report_count" integer DEFAULT 0 NOT NULL,
	"duration_seconds" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "analytics_bounds" CHECK ("daily_analytics"."day" BETWEEN '2020-01-01'::date AND '2100-01-01'::date AND "daily_analytics"."guest_count" >= 0 AND "daily_analytics"."chat_count" >= 0 AND "daily_analytics"."message_count" >= 0 AND "daily_analytics"."report_count" >= 0 AND "daily_analytics"."duration_seconds" >= 0)
);
--> statement-breakpoint
CREATE TABLE "guest_sessions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"absolute_expires_at" timestamp with time zone NOT NULL,
	"retained_until" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone,
	"policy_version" text NOT NULL,
	CONSTRAINT "guest_times" CHECK ("guest_sessions"."expires_at" > "guest_sessions"."created_at" AND "guest_sessions"."absolute_expires_at" >= "guest_sessions"."expires_at" AND "guest_sessions"."retained_until" > "guest_sessions"."created_at" AND "guest_sessions"."retained_until" <= "guest_sessions"."created_at" + interval '30 days')
);
--> statement-breakpoint
CREATE TABLE "messages" (
	"id" uuid PRIMARY KEY NOT NULL,
	"chat_session_id" uuid NOT NULL,
	"sender_guest_id" uuid,
	"sent_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"ciphertext" text NOT NULL,
	"key_id" text NOT NULL,
	CONSTRAINT "message_bounds" CHECK ("messages"."expires_at" > "messages"."sent_at" AND "messages"."expires_at" <= "messages"."sent_at" + interval '72 hours' AND octet_length("messages"."ciphertext") BETWEEN 1 AND 24000 AND length("messages"."key_id") = 64)
);
--> statement-breakpoint
CREATE TABLE "reports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"chat_session_id" uuid,
	"reporter_guest_id" uuid,
	"target_guest_id" uuid,
	"reason" text NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"assigned_admin_id" uuid,
	"decision" text,
	"decided_by" uuid,
	"decided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "report_values" CHECK ("reports"."reason" IN ('harassment','sexual-content','spam','threats') AND "reports"."status" IN ('open','under_review','resolved') AND ("reports"."decision" IS NULL OR "reports"."decision" IN ('dismissed','warned','banned')) AND ("reports"."reporter_guest_id" IS NULL OR "reports"."target_guest_id" IS NULL OR "reports"."reporter_guest_id" <> "reports"."target_guest_id") AND "reports"."expires_at" > "reports"."created_at" AND "reports"."expires_at" <= "reports"."created_at" + interval '30 days')
);
--> statement-breakpoint
CREATE TABLE "settings" (
	"key" text PRIMARY KEY NOT NULL,
	"value" jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "settings_bounds" CHECK ("settings"."key" IN ('retention_policy','capacity') AND octet_length("settings"."value"::text) <= 4096)
);
--> statement-breakpoint
ALTER TABLE "admin_sessions" ADD CONSTRAINT "admin_sessions_admin_id_admins_id_fk" FOREIGN KEY ("admin_id") REFERENCES "public"."admins"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actor_id_admins_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."admins"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_report_id_reports_id_fk" FOREIGN KEY ("report_id") REFERENCES "public"."reports"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bans" ADD CONSTRAINT "bans_guest_session_id_guest_sessions_id_fk" FOREIGN KEY ("guest_session_id") REFERENCES "public"."guest_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bans" ADD CONSTRAINT "bans_report_id_reports_id_fk" FOREIGN KEY ("report_id") REFERENCES "public"."reports"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bans" ADD CONSTRAINT "bans_created_by_admins_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."admins"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blocked_sessions" ADD CONSTRAINT "blocked_sessions_blocker_id_guest_sessions_id_fk" FOREIGN KEY ("blocker_id") REFERENCES "public"."guest_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blocked_sessions" ADD CONSTRAINT "blocked_sessions_blocked_id_guest_sessions_id_fk" FOREIGN KEY ("blocked_id") REFERENCES "public"."guest_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_sessions" ADD CONSTRAINT "chat_sessions_first_guest_id_guest_sessions_id_fk" FOREIGN KEY ("first_guest_id") REFERENCES "public"."guest_sessions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_sessions" ADD CONSTRAINT "chat_sessions_second_guest_id_guest_sessions_id_fk" FOREIGN KEY ("second_guest_id") REFERENCES "public"."guest_sessions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_chat_session_id_chat_sessions_id_fk" FOREIGN KEY ("chat_session_id") REFERENCES "public"."chat_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_sender_guest_id_guest_sessions_id_fk" FOREIGN KEY ("sender_guest_id") REFERENCES "public"."guest_sessions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reports" ADD CONSTRAINT "reports_chat_session_id_chat_sessions_id_fk" FOREIGN KEY ("chat_session_id") REFERENCES "public"."chat_sessions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reports" ADD CONSTRAINT "reports_reporter_guest_id_guest_sessions_id_fk" FOREIGN KEY ("reporter_guest_id") REFERENCES "public"."guest_sessions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reports" ADD CONSTRAINT "reports_target_guest_id_guest_sessions_id_fk" FOREIGN KEY ("target_guest_id") REFERENCES "public"."guest_sessions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reports" ADD CONSTRAINT "reports_assigned_admin_id_admins_id_fk" FOREIGN KEY ("assigned_admin_id") REFERENCES "public"."admins"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reports" ADD CONSTRAINT "reports_decided_by_admins_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."admins"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "admin_token_idx" ON "admin_sessions" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "admin_session_expiry_idx" ON "admin_sessions" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "admin_session_actor_idx" ON "admin_sessions" USING btree ("admin_id");--> statement-breakpoint
CREATE UNIQUE INDEX "admin_username_idx" ON "admins" USING btree ("username");--> statement-breakpoint
CREATE INDEX "audit_expiry_idx" ON "audit_logs" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "audit_actor_idx" ON "audit_logs" USING btree ("actor_id","created_at");--> statement-breakpoint
CREATE INDEX "ban_subject_idx" ON "bans" USING btree ("guest_session_id","expires_at");--> statement-breakpoint
CREATE INDEX "ban_expiry_idx" ON "bans" USING btree ("expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "blocked_pair_idx" ON "blocked_sessions" USING btree ("blocker_id","blocked_id");--> statement-breakpoint
CREATE INDEX "blocked_reverse_idx" ON "blocked_sessions" USING btree ("blocked_id");--> statement-breakpoint
CREATE INDEX "blocked_expiry_idx" ON "blocked_sessions" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "chat_retention_idx" ON "chat_sessions" USING btree ("retained_until");--> statement-breakpoint
CREATE INDEX "chat_open_idx" ON "chat_sessions" USING btree ("ended_at");--> statement-breakpoint
CREATE INDEX "chat_first_idx" ON "chat_sessions" USING btree ("first_guest_id");--> statement-breakpoint
CREATE INDEX "chat_second_idx" ON "chat_sessions" USING btree ("second_guest_id");--> statement-breakpoint
CREATE INDEX "guest_expiry_idx" ON "guest_sessions" USING btree ("retained_until");--> statement-breakpoint
CREATE INDEX "message_expiry_idx" ON "messages" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "message_chat_time_idx" ON "messages" USING btree ("chat_session_id","sent_at","id");--> statement-breakpoint
CREATE INDEX "report_expiry_idx" ON "reports" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "report_review_idx" ON "reports" USING btree ("status","assigned_admin_id");--> statement-breakpoint
CREATE INDEX "report_chat_idx" ON "reports" USING btree ("chat_session_id");