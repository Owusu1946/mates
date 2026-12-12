CREATE TABLE "code_site_publishes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"clerk_user_id" text NOT NULL,
	"run_id" uuid,
	"commit" text,
	"deployment_id" text,
	"status" text NOT NULL,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ready_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "code_sites" (
	"project_id" uuid PRIMARY KEY NOT NULL,
	"clerk_user_id" text NOT NULL,
	"name" text NOT NULL,
	"vercel_project_id" text,
	"status" text NOT NULL,
	"url" text,
	"live_deployment_id" text,
	"published_run_id" uuid,
	"published_commit" text,
	"published_at" timestamp with time zone,
	"custom_domain" text,
	"domain_verified" boolean DEFAULT false NOT NULL,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "code_site_publishes" ADD CONSTRAINT "code_site_publishes_project_id_code_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."code_projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "code_sites" ADD CONSTRAINT "code_sites_project_id_code_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."code_projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "code_site_publishes_project_idx" ON "code_site_publishes" USING btree ("project_id","created_at");--> statement-breakpoint
CREATE INDEX "code_site_publishes_user_idx" ON "code_site_publishes" USING btree ("clerk_user_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "code_sites_name_idx" ON "code_sites" USING btree ("name");