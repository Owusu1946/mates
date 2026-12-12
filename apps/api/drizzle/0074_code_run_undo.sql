ALTER TABLE "code_runs" ADD COLUMN "start_commit" text;--> statement-breakpoint
ALTER TABLE "code_runs" ADD COLUMN "end_commit" text;--> statement-breakpoint
ALTER TABLE "code_runs" ADD COLUMN "undone_at" timestamp with time zone;