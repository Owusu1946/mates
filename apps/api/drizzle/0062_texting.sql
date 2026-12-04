CREATE TABLE "text_events" (
	"id" text PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "text_lines" (
	"phone_number" text PRIMARY KEY NOT NULL,
	"state" text NOT NULL,
	"reason_codes" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "text_link_codes" (
	"code" text PRIMARY KEY NOT NULL,
	"clerk_user_id" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "text_links" (
	"handle" text PRIMARY KEY NOT NULL,
	"clerk_user_id" text NOT NULL,
	"chat_id" text,
	"linked_at" timestamp with time zone DEFAULT now() NOT NULL,
	"opted_out_at" timestamp with time zone,
	"last_mate_id" uuid,
	"last_mate_at" timestamp with time zone,
	"card_shared_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "text_notices" (
	"handle" text NOT NULL,
	"kind" text NOT NULL,
	"sent_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "text_notices_handle_kind_pk" PRIMARY KEY("handle","kind")
);
--> statement-breakpoint
CREATE TABLE "text_queue" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"clerk_user_id" text NOT NULL,
	"mate_id" uuid NOT NULL,
	"ask" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "text_runs" (
	"delegation_id" uuid PRIMARY KEY NOT NULL,
	"clerk_user_id" text NOT NULL,
	"handle" text NOT NULL,
	"chat_id" text NOT NULL,
	"mate_id" uuid NOT NULL,
	"message_id" text NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"delivered_at" timestamp with time zone,
	"delivered_status" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "text_runs" ADD CONSTRAINT "text_runs_delegation_id_delegations_id_fk" FOREIGN KEY ("delegation_id") REFERENCES "public"."delegations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "text_link_codes_user_idx" ON "text_link_codes" USING btree ("clerk_user_id");--> statement-breakpoint
CREATE INDEX "text_links_user_idx" ON "text_links" USING btree ("clerk_user_id");--> statement-breakpoint
CREATE INDEX "text_queue_mate_idx" ON "text_queue" USING btree ("mate_id","created_at");--> statement-breakpoint
CREATE INDEX "text_runs_pending_idx" ON "text_runs" USING btree ("delivered_at");