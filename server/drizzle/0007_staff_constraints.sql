ALTER TABLE "admins" DROP CONSTRAINT "admin_totp_bounds";--> statement-breakpoint
ALTER TABLE "audit_logs" DROP CONSTRAINT "audit_metadata_bounds";--> statement-breakpoint
ALTER TABLE "reports" DROP CONSTRAINT "evidence_bounds";--> statement-breakpoint
ALTER TABLE "admins" ADD CONSTRAINT "admin_totp_bounds" CHECK ("admins"."totp_last_step" >= 0 AND (("admins"."totp_secret" IS NULL AND "admins"."totp_key_id" IS NULL) OR ("admins"."totp_secret" IS NOT NULL AND "admins"."totp_key_id" IS NOT NULL AND octet_length("admins"."totp_secret") BETWEEN 1 AND 512 AND length("admins"."totp_key_id")=64)));--> statement-breakpoint
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_metadata_bounds" CHECK (("audit_logs"."target" IS NULL OR length("audit_logs"."target")<=128) AND ("audit_logs"."reason" IS NULL OR length("audit_logs"."reason")<=64) AND ("audit_logs"."details" IS NULL OR octet_length("audit_logs"."details"::text)<=8192));--> statement-breakpoint
ALTER TABLE "reports" ADD CONSTRAINT "evidence_bounds" CHECK (("reports"."evidence_ciphertext" IS NULL AND "reports"."evidence_key_id" IS NULL) OR ("reports"."evidence_ciphertext" IS NOT NULL AND "reports"."evidence_key_id" IS NOT NULL AND octet_length("reports"."evidence_ciphertext") BETWEEN 1 AND 16000 AND length("reports"."evidence_key_id")=64));
--> statement-breakpoint
-- Invalidate password-only sessions issued before the new staff authentication boundary.
DELETE FROM admin_sessions;
