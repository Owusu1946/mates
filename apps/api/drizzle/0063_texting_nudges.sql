ALTER TABLE "text_links" ADD COLUMN "nudges_unanswered" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "text_links" ADD COLUMN "last_nudge_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "text_links" ADD COLUMN "nudge_day" text;--> statement-breakpoint
ALTER TABLE "text_links" ADD COLUMN "nudges_today" integer DEFAULT 0 NOT NULL;