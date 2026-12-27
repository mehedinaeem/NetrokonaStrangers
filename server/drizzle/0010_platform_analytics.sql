CREATE TABLE "analytics_buckets" (
	"kind" text NOT NULL,
	"bucket" timestamp with time zone NOT NULL,
	"observed_from" timestamp with time zone DEFAULT now() NOT NULL,
	"peak_concurrency" integer DEFAULT 0 NOT NULL,
	"visits" bigint DEFAULT 0 NOT NULL,
	"guest_sessions" bigint DEFAULT 0 NOT NULL,
	"new_sessions" bigint DEFAULT 0 NOT NULL,
	"returning_sessions" bigint DEFAULT 0 NOT NULL,
	"mobile_visits" bigint DEFAULT 0 NOT NULL,
	"desktop_visits" bigint DEFAULT 0 NOT NULL,
	"tablet_visits" bigint DEFAULT 0 NOT NULL,
	"unknown_visits" bigint DEFAULT 0 NOT NULL,
	"conversations_started" bigint DEFAULT 0 NOT NULL,
	"conversations_ended" bigint DEFAULT 0 NOT NULL,
	"successful_conversations" bigint DEFAULT 0 NOT NULL,
	"accepted_messages" bigint DEFAULT 0 NOT NULL,
	"delivered_messages" bigint DEFAULT 0 NOT NULL,
	"read_messages" bigint DEFAULT 0 NOT NULL,
	"match_attempts" bigint DEFAULT 0 NOT NULL,
	"failed_matches" bigint DEFAULT 0 NOT NULL,
	"wait_total_ms" bigint DEFAULT 0 NOT NULL,
	"wait_samples" bigint DEFAULT 0 NOT NULL,
	"duration_seconds" bigint DEFAULT 0 NOT NULL,
	"duration_samples" bigint DEFAULT 0 NOT NULL,
	"reports" bigint DEFAULT 0 NOT NULL,
	"restrictions" bigint DEFAULT 0 NOT NULL,
	"resolved_reports" bigint DEFAULT 0 NOT NULL,
	CONSTRAINT "analytics_buckets_kind_bucket_pk" PRIMARY KEY("kind","bucket"),
	CONSTRAINT "analytics_bucket_kind" CHECK ("analytics_buckets"."kind" IN ('hour','day','lifetime') AND ("analytics_buckets"."kind"<>'lifetime' OR "analytics_buckets"."bucket"='2000-01-01T00:00:00Z'::timestamptz) AND ("analytics_buckets"."kind"='lifetime' OR "analytics_buckets"."bucket" BETWEEN '2020-01-01'::timestamptz AND '2100-01-01'::timestamptz)),
	CONSTRAINT "analytics_bucket_alignment" CHECK (("analytics_buckets"."kind"<>'hour' OR date_trunc('hour',"analytics_buckets"."bucket" AT TIME ZONE 'UTC')="analytics_buckets"."bucket" AT TIME ZONE 'UTC') AND ("analytics_buckets"."kind"<>'day' OR date_trunc('day',"analytics_buckets"."bucket" AT TIME ZONE 'Asia/Dhaka')="analytics_buckets"."bucket" AT TIME ZONE 'Asia/Dhaka')),
	CONSTRAINT "analytics_counter_bounds" CHECK ("analytics_buckets"."peak_concurrency" BETWEEN 0 AND 2000 AND "analytics_buckets"."visits" BETWEEN 0 AND 9007199254740991 AND "analytics_buckets"."guest_sessions" BETWEEN 0 AND 9007199254740991 AND "analytics_buckets"."new_sessions" BETWEEN 0 AND 9007199254740991 AND "analytics_buckets"."returning_sessions" BETWEEN 0 AND 9007199254740991 AND "analytics_buckets"."mobile_visits" BETWEEN 0 AND 9007199254740991 AND "analytics_buckets"."desktop_visits" BETWEEN 0 AND 9007199254740991 AND "analytics_buckets"."tablet_visits" BETWEEN 0 AND 9007199254740991 AND "analytics_buckets"."unknown_visits" BETWEEN 0 AND 9007199254740991 AND "analytics_buckets"."conversations_started" BETWEEN 0 AND 9007199254740991 AND "analytics_buckets"."conversations_ended" BETWEEN 0 AND 9007199254740991 AND "analytics_buckets"."successful_conversations" BETWEEN 0 AND 9007199254740991 AND "analytics_buckets"."accepted_messages" BETWEEN 0 AND 9007199254740991 AND "analytics_buckets"."delivered_messages" BETWEEN 0 AND 9007199254740991 AND "analytics_buckets"."read_messages" BETWEEN 0 AND 9007199254740991 AND "analytics_buckets"."match_attempts" BETWEEN 0 AND 9007199254740991 AND "analytics_buckets"."failed_matches" BETWEEN 0 AND 9007199254740991 AND "analytics_buckets"."wait_total_ms" BETWEEN 0 AND 9007199254740991 AND "analytics_buckets"."wait_samples" BETWEEN 0 AND 9007199254740991 AND "analytics_buckets"."duration_seconds" BETWEEN 0 AND 9007199254740991 AND "analytics_buckets"."duration_samples" BETWEEN 0 AND 9007199254740991 AND "analytics_buckets"."reports" BETWEEN 0 AND 9007199254740991 AND "analytics_buckets"."restrictions" BETWEEN 0 AND 9007199254740991 AND "analytics_buckets"."resolved_reports" BETWEEN 0 AND 9007199254740991)
);
--> statement-breakpoint
ALTER TABLE "chat_sessions" ADD COLUMN "delivered_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "chat_sessions" ADD CONSTRAINT "chat_delivered_bounds" CHECK ("chat_sessions"."delivered_count" BETWEEN 0 AND "chat_sessions"."message_count");
--> statement-breakpoint
-- Only aggregates: at most 744 hourly + 366 daily + one lifetime row,
-- with headroom for cleanup and concurrent inserts. No visitor event ledger.
CREATE FUNCTION nazrul_bound_analytics() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM analytics_buckets WHERE kind=NEW.kind AND bucket=NEW.bucket) THEN RETURN NEW; END IF;
  PERFORM pg_advisory_xact_lock(14725,1);
  IF NOT EXISTS (SELECT 1 FROM analytics_buckets WHERE kind=NEW.kind AND bucket=NEW.bucket)
    AND (SELECT count(*) FROM analytics_buckets) >= 1200 THEN
    RAISE EXCEPTION 'Aggregate capacity reached' USING ERRCODE='54000';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER analytics_capacity BEFORE INSERT ON analytics_buckets FOR EACH ROW EXECUTE FUNCTION nazrul_bound_analytics();
