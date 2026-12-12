CREATE TABLE "code_projects" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"clerk_user_id" text NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"template" text NOT NULL,
	"scaffolded" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
DROP INDEX "code_runs_active_branch_idx";--> statement-breakpoint
ALTER TABLE "code_runs" ALTER COLUMN "installation_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "code_runs" ADD COLUMN "project_id" uuid;--> statement-breakpoint
CREATE INDEX "code_projects_user_idx" ON "code_projects" USING btree ("clerk_user_id","updated_at");--> statement-breakpoint
ALTER TABLE "code_runs" ADD CONSTRAINT "code_runs_project_id_code_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."code_projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "code_runs_active_project_idx" ON "code_runs" USING btree ("project_id") WHERE project_id IS NOT NULL AND status IN ('queued','cloning','coding','checking','pushing');--> statement-breakpoint
CREATE UNIQUE INDEX "code_runs_active_branch_idx" ON "code_runs" USING btree ("repo","branch") WHERE project_id IS NULL AND status IN ('queued','cloning','coding','checking','pushing');