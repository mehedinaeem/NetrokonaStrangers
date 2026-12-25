-- Hard bounds remain in the database even if maintenance is delayed or another writer is used.
CREATE FUNCTION nazrul_bound_rows() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE row_count bigint; cap integer; configured integer; already_exists boolean;
BEGIN
  PERFORM pg_advisory_xact_lock(14720, hashtext(TG_TABLE_NAME));
  PERFORM set_config('nazrul.counting','on',true);
  EXECUTE format('SELECT EXISTS(SELECT 1 FROM %I WHERE id = $1)', TG_TABLE_NAME) INTO already_exists USING NEW.id;
  IF already_exists THEN PERFORM set_config('nazrul.counting','',true); RETURN NEW; END IF;
  cap := CASE WHEN TG_TABLE_NAME = 'messages' THEN 10000 WHEN TG_TABLE_NAME = 'admins' THEN 1000 ELSE 100000 END;
  SELECT (value ->> CASE WHEN TG_TABLE_NAME = 'messages' THEN 'messageRows' ELSE 'maxRowsPerTable' END)::integer INTO configured FROM settings WHERE key = 'capacity';
  cap := LEAST(cap, COALESCE(configured, cap));
  EXECUTE format('SELECT count(*) FROM (SELECT 1 FROM %I LIMIT $1) AS bounded', TG_TABLE_NAME) INTO row_count USING cap;
  PERFORM set_config('nazrul.counting','',true);
  IF row_count >= cap THEN RAISE EXCEPTION 'database capacity reached' USING ERRCODE = '54000'; END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
DO $$ DECLARE name text; BEGIN
  FOREACH name IN ARRAY ARRAY['guest_sessions','chat_sessions','messages','reports','blocked_sessions','bans','admins','admin_sessions','audit_logs'] LOOP
    EXECUTE format('CREATE TRIGGER bounded_rows BEFORE INSERT ON %I FOR EACH ROW EXECUTE FUNCTION nazrul_bound_rows()',name);
  END LOOP;
END $$;
--> statement-breakpoint
CREATE FUNCTION nazrul_content_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE policy jsonb; room chat_sessions;
BEGIN
  IF TG_OP = 'UPDATE' THEN RAISE EXCEPTION 'retained messages are immutable'; END IF;
  SELECT value INTO policy FROM settings WHERE key = 'retention_policy';
  SELECT * INTO room FROM chat_sessions WHERE id = NEW.chat_session_id;
  IF policy IS NULL OR policy->>'contentRetention' <> 'moderation' OR room.retention_mode <> 'moderation' OR room.policy_version <> policy->>'version' OR NEW.expires_at > NEW.sent_at + make_interval(hours => (policy->>'retentionHours')::integer) THEN
    RAISE EXCEPTION 'message retention is disabled or not disclosed';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER content_guard BEFORE INSERT OR UPDATE ON messages FOR EACH ROW EXECUTE FUNCTION nazrul_content_guard();
--> statement-breakpoint
ALTER TABLE messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE messages FORCE ROW LEVEL SECURITY;
CREATE POLICY message_write ON messages FOR INSERT WITH CHECK (true);
CREATE POLICY message_delete ON messages FOR DELETE USING (true);
CREATE POLICY message_read ON messages FOR SELECT USING (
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
