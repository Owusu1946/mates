CREATE TABLE "code_run_items" (
	"run_id" uuid NOT NULL,
	"item_id" text NOT NULL,
	"seq" integer NOT NULL,
	"turn" integer NOT NULL,
	"type" text NOT NULL,
	"status" text NOT NULL,
	"item" jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "code_run_items_run_id_item_id_pk" PRIMARY KEY("run_id","item_id")
);
--> statement-breakpoint
ALTER TABLE "code_runs" ADD COLUMN "engine_url" text;--> statement-breakpoint
ALTER TABLE "code_runs" ADD COLUMN "engine_session" text;--> statement-breakpoint
ALTER TABLE "code_run_items" ADD CONSTRAINT "code_run_items_run_id_code_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."code_runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "code_run_items_updated_idx" ON "code_run_items" USING btree ("run_id","updated_at");