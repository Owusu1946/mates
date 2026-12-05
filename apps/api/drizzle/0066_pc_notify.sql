ALTER TABLE "pc_devices" ADD COLUMN "timezone" text;--> statement-breakpoint
ALTER TABLE "pc_devices" ADD COLUMN "notify" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "pc_devices" ADD COLUMN "active_at" timestamp with time zone;