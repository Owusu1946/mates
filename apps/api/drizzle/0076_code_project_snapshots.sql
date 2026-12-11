CREATE TABLE "code_project_snapshots" (
	"project_id" uuid PRIMARY KEY NOT NULL,
	"run_id" uuid,
	"commit" text,
	"files" jsonb NOT NULL,
	"archive" "bytea",
	"archive_bytes" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "code_project_snapshots" ADD CONSTRAINT "code_project_snapshots_project_id_code_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."code_projects"("id") ON DELETE cascade ON UPDATE no action;