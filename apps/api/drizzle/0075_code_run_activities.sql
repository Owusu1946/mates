CREATE TABLE "code_run_activities" (
	"run_id" uuid NOT NULL,
	"activity_id" text NOT NULL,
	"clerk_user_id" text NOT NULL,
	"token" text NOT NULL,
	"apns_environment" text,
	"last_tone" text,
	"last_text" text,
	"last_pushed_at" timestamp with time zone,
	"ended_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "code_run_activities_run_id_activity_id_pk" PRIMARY KEY("run_id","activity_id")
);
--> statement-breakpoint
ALTER TABLE "code_run_activities" ADD CONSTRAINT "code_run_activities_run_id_code_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."code_runs"("id") ON DELETE cascade ON UPDATE no action;