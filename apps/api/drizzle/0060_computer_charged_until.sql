ALTER TABLE "computers" ALTER COLUMN "provider" SET DEFAULT 'e2b';--> statement-breakpoint
ALTER TABLE "computers" ADD COLUMN "charged_until" timestamp with time zone;