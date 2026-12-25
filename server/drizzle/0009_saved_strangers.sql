CREATE TABLE "saved_conversations" (
  "id" uuid PRIMARY KEY NOT NULL,
  "first" uuid NOT NULL,
  "second" uuid NOT NULL,
  "started_at" timestamp with time zone NOT NULL,
  "ended_at" timestamp with time zone,
  "expires_at" timestamp with time zone NOT NULL,
  CONSTRAINT "saved_conversation_bounds" CHECK ("saved_conversations"."first"<>"saved_conversations"."second" AND "saved_conversations"."expires_at">"saved_conversations"."started_at" AND "saved_conversations"."expires_at"<="saved_conversations"."started_at"+interval '30 days')
);
--> statement-breakpoint
CREATE TABLE "saved_credentials" (
  "token_hash" text PRIMARY KEY NOT NULL,
  "identity_id" uuid NOT NULL,
  "device_id" uuid NOT NULL,
  "expires_at" timestamp with time zone NOT NULL,
  CONSTRAINT "saved_token_bounds" CHECK (length("saved_credentials"."token_hash")=64)
);
--> statement-breakpoint
CREATE TABLE "saved_guest_bindings" (
  "guest_id" uuid PRIMARY KEY NOT NULL,
  "identity_id" uuid NOT NULL
);
--> statement-breakpoint
CREATE TABLE "saved_identities" (
  "id" uuid PRIMARY KEY NOT NULL,
  "created_at" timestamp with time zone NOT NULL,
  "expires_at" timestamp with time zone NOT NULL,
  "policy_version" text NOT NULL,
  "banned_until" timestamp with time zone,
  CONSTRAINT "saved_identity_bounds" CHECK ("saved_identities"."expires_at">"saved_identities"."created_at" AND "saved_identities"."expires_at"<="saved_identities"."created_at"+interval '90 days')
);
--> statement-breakpoint
CREATE TABLE "saved_invitations" (
  "id" uuid PRIMARY KEY NOT NULL,
  "sender" uuid NOT NULL,
  "recipient" uuid NOT NULL,
  "created_at" timestamp with time zone NOT NULL,
  "expires_at" timestamp with time zone NOT NULL,
  CONSTRAINT "saved_invitation_bounds" CHECK ("saved_invitations"."sender"<>"saved_invitations"."recipient" AND "saved_invitations"."expires_at">"saved_invitations"."created_at" AND "saved_invitations"."expires_at"<="saved_invitations"."created_at"+interval '60 seconds')
);
--> statement-breakpoint
CREATE TABLE "saved_links" (
  "owner" uuid NOT NULL,
  "peer" uuid NOT NULL,
  "nickname" text NOT NULL,
  "key_id" text NOT NULL,
  "blocked" boolean DEFAULT false NOT NULL,
  CONSTRAINT "saved_link_bounds" CHECK ("saved_links"."owner"<>"saved_links"."peer" AND octet_length("saved_links"."nickname")<=1024 AND length("saved_links"."key_id")=64)
);
--> statement-breakpoint
CREATE TABLE "saved_messages" (
  "id" uuid PRIMARY KEY NOT NULL,
  "conversation_id" uuid NOT NULL,
  "sender" uuid NOT NULL,
  "recipient" uuid NOT NULL,
  "ciphertext" text NOT NULL,
  "key_id" text NOT NULL,
  "sent_at" timestamp with time zone NOT NULL,
  "delivered_at" timestamp with time zone,
  "read_at" timestamp with time zone,
  CONSTRAINT "saved_message_bounds" CHECK ("saved_messages"."sender"<>"saved_messages"."recipient" AND octet_length("saved_messages"."ciphertext") BETWEEN 1 AND 24000 AND length("saved_messages"."key_id")=64 AND ("saved_messages"."delivered_at" IS NULL OR "saved_messages"."delivered_at">="saved_messages"."sent_at") AND ("saved_messages"."read_at" IS NULL OR ("saved_messages"."delivered_at" IS NOT NULL AND "saved_messages"."read_at">="saved_messages"."delivered_at")))
);
--> statement-breakpoint
CREATE TABLE "saved_security" (
  "id" uuid PRIMARY KEY NOT NULL,
  "identity_id" uuid NOT NULL,
  "device_id" uuid NOT NULL,
  "ciphertext" text NOT NULL,
  "key_id" text NOT NULL,
  "first_active" timestamp with time zone NOT NULL,
  "last_active" timestamp with time zone NOT NULL,
  "expires_at" timestamp with time zone NOT NULL,
  CONSTRAINT "saved_security_bounds" CHECK ("saved_security"."last_active">="saved_security"."first_active" AND "saved_security"."expires_at">"saved_security"."first_active" AND "saved_security"."expires_at"<="saved_security"."first_active"+interval '7 days' AND octet_length("saved_security"."ciphertext") BETWEEN 1 AND 4096 AND length("saved_security"."key_id")=64)
);
--> statement-breakpoint
ALTER TABLE "reports" ADD COLUMN "saved_conversation_id" uuid;--> statement-breakpoint
ALTER TABLE "reports" ADD COLUMN "reporter_identity_id" uuid;--> statement-breakpoint
ALTER TABLE "reports" ADD COLUMN "target_identity_id" uuid;--> statement-breakpoint
ALTER TABLE "saved_conversations" ADD CONSTRAINT "saved_conversations_first_saved_identities_id_fk" FOREIGN KEY ("first") REFERENCES "public"."saved_identities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "saved_conversations" ADD CONSTRAINT "saved_conversations_second_saved_identities_id_fk" FOREIGN KEY ("second") REFERENCES "public"."saved_identities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "saved_credentials" ADD CONSTRAINT "saved_credentials_identity_id_saved_identities_id_fk" FOREIGN KEY ("identity_id") REFERENCES "public"."saved_identities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "saved_guest_bindings" ADD CONSTRAINT "saved_guest_bindings_guest_id_guest_sessions_id_fk" FOREIGN KEY ("guest_id") REFERENCES "public"."guest_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "saved_guest_bindings" ADD CONSTRAINT "saved_guest_bindings_identity_id_saved_identities_id_fk" FOREIGN KEY ("identity_id") REFERENCES "public"."saved_identities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "saved_invitations" ADD CONSTRAINT "saved_invitations_sender_saved_identities_id_fk" FOREIGN KEY ("sender") REFERENCES "public"."saved_identities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "saved_invitations" ADD CONSTRAINT "saved_invitations_recipient_saved_identities_id_fk" FOREIGN KEY ("recipient") REFERENCES "public"."saved_identities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "saved_links" ADD CONSTRAINT "saved_links_owner_saved_identities_id_fk" FOREIGN KEY ("owner") REFERENCES "public"."saved_identities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "saved_links" ADD CONSTRAINT "saved_links_peer_saved_identities_id_fk" FOREIGN KEY ("peer") REFERENCES "public"."saved_identities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "saved_messages" ADD CONSTRAINT "saved_messages_conversation_id_saved_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."saved_conversations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "saved_messages" ADD CONSTRAINT "saved_messages_sender_saved_identities_id_fk" FOREIGN KEY ("sender") REFERENCES "public"."saved_identities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "saved_messages" ADD CONSTRAINT "saved_messages_recipient_saved_identities_id_fk" FOREIGN KEY ("recipient") REFERENCES "public"."saved_identities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "saved_security" ADD CONSTRAINT "saved_security_identity_id_saved_identities_id_fk" FOREIGN KEY ("identity_id") REFERENCES "public"."saved_identities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "saved_conversation_first" ON "saved_conversations" USING btree ("first");--> statement-breakpoint
CREATE INDEX "saved_conversation_second" ON "saved_conversations" USING btree ("second");--> statement-breakpoint
CREATE INDEX "saved_conversation_expiry" ON "saved_conversations" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "saved_credential_identity" ON "saved_credentials" USING btree ("identity_id");--> statement-breakpoint
CREATE INDEX "saved_binding_identity" ON "saved_guest_bindings" USING btree ("identity_id");--> statement-breakpoint
CREATE INDEX "saved_identity_expiry" ON "saved_identities" USING btree ("expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "saved_invitation_pair" ON "saved_invitations" USING btree ("sender","recipient");--> statement-breakpoint
CREATE INDEX "saved_invitation_recipient" ON "saved_invitations" USING btree ("recipient");--> statement-breakpoint
CREATE UNIQUE INDEX "saved_link_pair" ON "saved_links" USING btree ("owner","peer");--> statement-breakpoint
CREATE INDEX "saved_link_peer" ON "saved_links" USING btree ("peer");--> statement-breakpoint
CREATE INDEX "saved_message_conversation" ON "saved_messages" USING btree ("conversation_id","sent_at","id");--> statement-breakpoint
CREATE INDEX "saved_security_identity" ON "saved_security" USING btree ("identity_id");--> statement-breakpoint
CREATE INDEX "saved_security_expiry" ON "saved_security" USING btree ("expires_at");--> statement-breakpoint
ALTER TABLE "reports" ADD CONSTRAINT "reports_saved_conversation_id_saved_conversations_id_fk" FOREIGN KEY ("saved_conversation_id") REFERENCES "public"."saved_conversations"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reports" ADD CONSTRAINT "reports_reporter_identity_id_saved_identities_id_fk" FOREIGN KEY ("reporter_identity_id") REFERENCES "public"."saved_identities"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reports" ADD CONSTRAINT "reports_target_identity_id_saved_identities_id_fk" FOREIGN KEY ("target_identity_id") REFERENCES "public"."saved_identities"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
-- Reviewed bounds for new persistent tables. Application writes serialize through Persistence.
CREATE FUNCTION saved_bound_rows() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE cap integer; n bigint; previous text:=current_setting('saved.counting',true); present boolean;
BEGIN
  PERFORM pg_advisory_xact_lock(14721,hashtext(TG_TABLE_NAME));
  PERFORM set_config('saved.counting','on',true);
  IF TG_TABLE_NAME='saved_links' THEN
    SELECT EXISTS(SELECT 1 FROM saved_links WHERE owner=NEW.owner AND peer=NEW.peer) INTO present;
  ELSIF TG_TABLE_NAME='saved_credentials' THEN
    SELECT EXISTS(SELECT 1 FROM saved_credentials WHERE token_hash=NEW.token_hash) INTO present;
  ELSIF TG_TABLE_NAME='saved_guest_bindings' THEN
    SELECT EXISTS(SELECT 1 FROM saved_guest_bindings WHERE guest_id=NEW.guest_id) INTO present;
  ELSIF TG_TABLE_NAME='saved_invitations' THEN
    SELECT EXISTS(SELECT 1 FROM saved_invitations WHERE sender=NEW.sender AND recipient=NEW.recipient) INTO present;
  ELSE
    EXECUTE format('SELECT EXISTS(SELECT 1 FROM %I WHERE id=$1)',TG_TABLE_NAME) INTO present USING NEW.id;
  END IF;
  IF present THEN PERFORM set_config('saved.counting',COALESCE(previous,''),true); RETURN NEW; END IF;
  SELECT LEAST(CASE WHEN TG_TABLE_NAME='saved_messages' THEN 10000 ELSE 100000 END,COALESCE((value->>CASE WHEN TG_TABLE_NAME='saved_messages' THEN 'messageRows' ELSE 'maxRowsPerTable' END)::integer,10000)) INTO cap FROM settings WHERE key='capacity';
  cap:=COALESCE(cap,10000);
  EXECUTE format('SELECT count(*) FROM (SELECT 1 FROM %I LIMIT $1) b',TG_TABLE_NAME) INTO n USING cap;
  IF n>=cap THEN RAISE EXCEPTION 'saved data capacity reached' USING ERRCODE='54000'; END IF;
  IF TG_TABLE_NAME='saved_links' THEN
    PERFORM id FROM saved_identities WHERE id=NEW.owner FOR UPDATE;
    SELECT count(*) INTO n FROM saved_links WHERE owner=NEW.owner;
    IF n>=100 AND NOT EXISTS(SELECT 1 FROM saved_links WHERE owner=NEW.owner AND peer=NEW.peer) THEN RAISE EXCEPTION 'saved contacts capacity reached' USING ERRCODE='54000'; END IF;
  END IF;
  PERFORM set_config('saved.counting',COALESCE(previous,''),true);
  RETURN NEW;
END $$;
--> statement-breakpoint
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['saved_identities','saved_credentials','saved_guest_bindings','saved_links','saved_conversations','saved_messages','saved_security','saved_invitations'] LOOP
    EXECUTE format('CREATE TRIGGER saved_capacity BEFORE INSERT ON %I FOR EACH ROW EXECUTE FUNCTION saved_bound_rows()',t);
  END LOOP;
END $$;
--> statement-breakpoint
CREATE FUNCTION saved_message_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='INSERT' AND NOT EXISTS(SELECT 1 FROM settings WHERE key='retention_policy' AND value->>'savedStrangers'='true') THEN RAISE EXCEPTION 'saved retention is disabled'; END IF;
  IF TG_OP='INSERT' AND NOT EXISTS(SELECT 1 FROM saved_conversations c JOIN saved_identities a ON a.id=c.first JOIN saved_identities b ON b.id=c.second WHERE c.id=NEW.conversation_id AND c.expires_at>now() AND c.ended_at IS NULL AND a.expires_at>now() AND b.expires_at>now() AND ((c.first=NEW.sender AND c.second=NEW.recipient) OR (c.second=NEW.sender AND c.first=NEW.recipient))) THEN RAISE EXCEPTION 'invalid saved conversation'; END IF;
  IF TG_OP='UPDATE' AND (NEW.id<>OLD.id OR NEW.conversation_id<>OLD.conversation_id OR NEW.sender<>OLD.sender OR NEW.recipient<>OLD.recipient OR NEW.ciphertext<>OLD.ciphertext OR NEW.key_id<>OLD.key_id OR NEW.sent_at<>OLD.sent_at) THEN RAISE EXCEPTION 'saved content is immutable'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER saved_message_guard BEFORE INSERT OR UPDATE ON saved_messages FOR EACH ROW EXECUTE FUNCTION saved_message_guard();
--> statement-breakpoint
ALTER TABLE saved_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE saved_messages FORCE ROW LEVEL SECURITY;
CREATE POLICY saved_message_insert ON saved_messages FOR INSERT WITH CHECK(true);
CREATE POLICY saved_message_update ON saved_messages FOR UPDATE USING(true) WITH CHECK(true);
CREATE POLICY saved_message_delete ON saved_messages FOR DELETE USING(true);
CREATE POLICY saved_message_read ON saved_messages FOR SELECT USING(
  current_setting('saved.counting',true)='on' OR
  EXISTS(SELECT 1 FROM saved_conversations c WHERE c.id=saved_messages.conversation_id AND c.expires_at>now() AND (c.first::text=current_setting('saved.actor',true) OR c.second::text=current_setting('saved.actor',true))) OR
  EXISTS(SELECT 1 FROM audit_logs a JOIN reports r ON r.id=a.report_id JOIN admins m ON m.id=a.actor_id WHERE a.id::text=current_setting('saved.audit',true) AND a.action='content_access' AND a.purpose='investigate_report' AND a.outcome='allowed' AND a.created_at>now()-interval '5 minutes' AND a.expires_at>now() AND r.saved_conversation_id=saved_messages.conversation_id AND r.expires_at>now() AND r.status IN('open','under_review') AND m.active AND (m.role='administrator' OR (m.role='moderator' AND r.assigned_admin_id=m.id)) AND EXISTS(SELECT 1 FROM saved_conversations c WHERE c.id=saved_messages.conversation_id AND c.expires_at>now()))
);
--> statement-breakpoint
ALTER TABLE saved_security ENABLE ROW LEVEL SECURITY;
ALTER TABLE saved_security FORCE ROW LEVEL SECURITY;
CREATE POLICY saved_security_insert ON saved_security FOR INSERT WITH CHECK(true);
CREATE POLICY saved_security_update ON saved_security FOR UPDATE USING(true) WITH CHECK(true);
CREATE POLICY saved_security_delete ON saved_security FOR DELETE USING(true);
CREATE POLICY saved_security_read ON saved_security FOR SELECT USING(
  current_setting('saved.counting',true)='on' OR
  EXISTS(SELECT 1 FROM audit_logs a JOIN reports r ON r.id=a.report_id JOIN admins m ON m.id=a.actor_id WHERE a.id::text=current_setting('saved.audit',true) AND a.action='content_access' AND a.purpose='investigate_report' AND a.outcome='allowed' AND a.created_at>now()-interval '5 minutes' AND a.expires_at>now() AND r.target_identity_id=saved_security.identity_id AND r.expires_at>now() AND r.status IN('open','under_review') AND m.active AND m.role='administrator' AND saved_security.expires_at>now())
);
