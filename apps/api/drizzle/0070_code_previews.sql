CREATE TABLE "code_previews" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"clerk_user_id" text NOT NULL,
	"project_id" uuid NOT NULL,
	"status" text DEFAULT 'starting' NOT NULL,
	"sandbox_id" text,
	"url" text,
	"script" text,
	"error" text,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"stopped_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "code_previews" ADD CONSTRAINT "code_previews_project_id_code_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."code_projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "code_previews_user_idx" ON "code_previews" USING btree ("clerk_user_id","started_at");--> statement-breakpoint
CREATE UNIQUE INDEX "code_previews_active_project_idx" ON "code_previews" USING btree ("project_id") WHERE status IN ('starting','live');