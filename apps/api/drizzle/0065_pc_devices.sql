CREATE TABLE "pc_activity" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"clerk_user_id" text NOT NULL,
	"device_id" uuid,
	"method" text,
	"detail" text,
	"ok" boolean,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "pc_devices" (
	"id" uuid PRIMARY KEY NOT NULL,
	"clerk_user_id" text NOT NULL,
	"name" text,
	"platform" text,
	"app_version" text,
	"capabilities" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"grants" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"paused" boolean DEFAULT false NOT NULL,
	"last_seen_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "computer_goals" ADD COLUMN "place" text DEFAULT 'cloud' NOT NULL;--> statement-breakpoint
ALTER TABLE "pc_activity" ADD CONSTRAINT "pc_activity_device_id_pc_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."pc_devices"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "pc_activity_user_idx" ON "pc_activity" USING btree ("clerk_user_id","at");--> statement-breakpoint
CREATE INDEX "pc_devices_user_idx" ON "pc_devices" USING btree ("clerk_user_id");