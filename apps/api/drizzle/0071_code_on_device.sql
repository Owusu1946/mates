ALTER TABLE "code_runs" ADD COLUMN "device_id" uuid;--> statement-breakpoint
ALTER TABLE "pc_devices" ADD COLUMN "code_repos" jsonb DEFAULT '[]'::jsonb NOT NULL;