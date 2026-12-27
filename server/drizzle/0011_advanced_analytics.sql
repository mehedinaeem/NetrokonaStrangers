CREATE TABLE "analytics_geo" (
	"kind" text NOT NULL,
	"bucket" timestamp with time zone NOT NULL,
	"dimension" text NOT NULL,
	"country_code" text NOT NULL,
	"label" text NOT NULL,
	"visits" bigint DEFAULT 0 NOT NULL,
	"conversations" bigint DEFAULT 0 NOT NULL,
	CONSTRAINT "analytics_geo_kind_bucket_dimension_country_code_label_pk" PRIMARY KEY("kind","bucket","dimension","country_code","label"),
	CONSTRAINT "analytics_geo_kind" CHECK ("analytics_geo"."kind" IN ('day','lifetime') AND ("analytics_geo"."kind"<>'lifetime' OR "analytics_geo"."bucket"='2000-01-01T00:00:00Z'::timestamptz) AND ("analytics_geo"."kind"='lifetime' OR ("analytics_geo"."bucket" BETWEEN '2020-01-01'::timestamptz AND '2100-01-01'::timestamptz AND date_trunc('day',"analytics_geo"."bucket" AT TIME ZONE 'Asia/Dhaka')="analytics_geo"."bucket" AT TIME ZONE 'Asia/Dhaka'))),
	CONSTRAINT "analytics_geo_dimension" CHECK ("analytics_geo"."dimension" IN ('country','region','city','bd_district') AND "analytics_geo"."country_code" ~ '^[A-Z]{2}$' AND length("analytics_geo"."label") BETWEEN 1 AND 80),
	CONSTRAINT "analytics_geo_bounds" CHECK ("analytics_geo"."visits" BETWEEN 0 AND 9007199254740991 AND "analytics_geo"."conversations" BETWEEN 0 AND 9007199254740991)
);
--> statement-breakpoint
ALTER TABLE "analytics_buckets" ADD COLUMN "longest_duration_seconds" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "analytics_buckets" ADD COLUMN "max_conversation_messages" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "analytics_buckets" ADD COLUMN "dur_under_30s" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "analytics_buckets" ADD COLUMN "dur_30_60s" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "analytics_buckets" ADD COLUMN "dur_1_5m" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "analytics_buckets" ADD COLUMN "dur_5_15m" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "analytics_buckets" ADD COLUMN "dur_15_30m" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "analytics_buckets" ADD COLUMN "dur_30_60m" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "analytics_buckets" ADD COLUMN "dur_over_60m" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "analytics_buckets" ADD COLUMN "geo_domestic_visits" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "analytics_buckets" ADD COLUMN "geo_international_visits" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "analytics_buckets" ADD COLUMN "geo_unknown_visits" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "analytics_buckets" ADD COLUMN "geo_domestic_conversations" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "analytics_buckets" ADD COLUMN "geo_international_conversations" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "analytics_buckets" ADD COLUMN "geo_unknown_conversations" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "analytics_buckets" ADD COLUMN "os_android" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "analytics_buckets" ADD COLUMN "os_ios" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "analytics_buckets" ADD COLUMN "os_windows" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "analytics_buckets" ADD COLUMN "os_linux" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "analytics_buckets" ADD COLUMN "os_macos" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "analytics_buckets" ADD COLUMN "os_other" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "analytics_buckets" ADD COLUMN "browser_chrome" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "analytics_buckets" ADD COLUMN "browser_safari" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "analytics_buckets" ADD COLUMN "browser_firefox" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "analytics_buckets" ADD COLUMN "browser_edge" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "analytics_buckets" ADD COLUMN "browser_samsung" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "analytics_buckets" ADD COLUMN "browser_opera" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "analytics_buckets" ADD COLUMN "browser_facebook" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "analytics_buckets" ADD COLUMN "browser_messenger" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "analytics_buckets" ADD COLUMN "browser_other" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "analytics_buckets" ADD COLUMN "screen_small" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "analytics_buckets" ADD COLUMN "screen_medium" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "analytics_buckets" ADD COLUMN "screen_large" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "analytics_buckets" ADD COLUMN "screen_desktop" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "analytics_buckets" ADD COLUMN "screen_wide" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "analytics_buckets" ADD COLUMN "mode_pwa" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "analytics_buckets" ADD COLUMN "mode_browser" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
CREATE INDEX "analytics_geo_lookup_idx" ON "analytics_geo" USING btree ("kind","dimension","bucket");--> statement-breakpoint
ALTER TABLE "analytics_buckets" ADD CONSTRAINT "analytics_extended_bounds" CHECK ("analytics_buckets"."longest_duration_seconds" BETWEEN 0 AND 8640000 AND "analytics_buckets"."max_conversation_messages" BETWEEN 0 AND 100000 AND "analytics_buckets"."dur_under_30s" BETWEEN 0 AND 9007199254740991 AND "analytics_buckets"."dur_30_60s" BETWEEN 0 AND 9007199254740991 AND "analytics_buckets"."dur_1_5m" BETWEEN 0 AND 9007199254740991 AND "analytics_buckets"."dur_5_15m" BETWEEN 0 AND 9007199254740991 AND "analytics_buckets"."dur_15_30m" BETWEEN 0 AND 9007199254740991 AND "analytics_buckets"."dur_30_60m" BETWEEN 0 AND 9007199254740991 AND "analytics_buckets"."dur_over_60m" BETWEEN 0 AND 9007199254740991 AND "analytics_buckets"."geo_domestic_visits" BETWEEN 0 AND 9007199254740991 AND "analytics_buckets"."geo_international_visits" BETWEEN 0 AND 9007199254740991 AND "analytics_buckets"."geo_unknown_visits" BETWEEN 0 AND 9007199254740991 AND "analytics_buckets"."geo_domestic_conversations" BETWEEN 0 AND 9007199254740991 AND "analytics_buckets"."geo_international_conversations" BETWEEN 0 AND 9007199254740991 AND "analytics_buckets"."geo_unknown_conversations" BETWEEN 0 AND 9007199254740991 AND "analytics_buckets"."os_android" BETWEEN 0 AND 9007199254740991 AND "analytics_buckets"."os_ios" BETWEEN 0 AND 9007199254740991 AND "analytics_buckets"."os_windows" BETWEEN 0 AND 9007199254740991 AND "analytics_buckets"."os_linux" BETWEEN 0 AND 9007199254740991 AND "analytics_buckets"."os_macos" BETWEEN 0 AND 9007199254740991 AND "analytics_buckets"."os_other" BETWEEN 0 AND 9007199254740991 AND "analytics_buckets"."browser_chrome" BETWEEN 0 AND 9007199254740991 AND "analytics_buckets"."browser_safari" BETWEEN 0 AND 9007199254740991 AND "analytics_buckets"."browser_firefox" BETWEEN 0 AND 9007199254740991 AND "analytics_buckets"."browser_edge" BETWEEN 0 AND 9007199254740991 AND "analytics_buckets"."browser_samsung" BETWEEN 0 AND 9007199254740991 AND "analytics_buckets"."browser_opera" BETWEEN 0 AND 9007199254740991 AND "analytics_buckets"."browser_facebook" BETWEEN 0 AND 9007199254740991 AND "analytics_buckets"."browser_messenger" BETWEEN 0 AND 9007199254740991 AND "analytics_buckets"."browser_other" BETWEEN 0 AND 9007199254740991 AND "analytics_buckets"."screen_small" BETWEEN 0 AND 9007199254740991 AND "analytics_buckets"."screen_medium" BETWEEN 0 AND 9007199254740991 AND "analytics_buckets"."screen_large" BETWEEN 0 AND 9007199254740991 AND "analytics_buckets"."screen_desktop" BETWEEN 0 AND 9007199254740991 AND "analytics_buckets"."screen_wide" BETWEEN 0 AND 9007199254740991 AND "analytics_buckets"."mode_pwa" BETWEEN 0 AND 9007199254740991 AND "analytics_buckets"."mode_browser" BETWEEN 0 AND 9007199254740991);
--> statement-breakpoint
-- Cap geographical aggregate rows across daily detail and lifetime rollups.
CREATE FUNCTION nazrul_bound_analytics_geo() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM analytics_geo WHERE kind=NEW.kind AND bucket=NEW.bucket AND dimension=NEW.dimension AND country_code=NEW.country_code AND label=NEW.label) THEN RETURN NEW; END IF;
  PERFORM pg_advisory_xact_lock(14725,2);
  IF NOT EXISTS (SELECT 1 FROM analytics_geo WHERE kind=NEW.kind AND bucket=NEW.bucket AND dimension=NEW.dimension AND country_code=NEW.country_code AND label=NEW.label)
    AND (SELECT count(*) FROM analytics_geo) >= 50000 THEN
    RAISE EXCEPTION 'Geographical aggregate capacity reached' USING ERRCODE='54000';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER analytics_geo_capacity BEFORE INSERT ON analytics_geo FOR EACH ROW EXECUTE FUNCTION nazrul_bound_analytics_geo();
