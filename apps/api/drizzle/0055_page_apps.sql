CREATE TABLE "page_state" (
	"page_id" uuid NOT NULL,
	"key" text NOT NULL,
	"value" jsonb NOT NULL,
	"bytes" integer NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "page_state_page_id_key_pk" PRIMARY KEY("page_id","key")
);
--> statement-breakpoint
ALTER TABLE "page_versions" ALTER COLUMN "doc" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "page_versions" ADD COLUMN "html" text;--> statement-breakpoint
ALTER TABLE "pages" ADD COLUMN "format" text DEFAULT 'doc' NOT NULL;--> statement-breakpoint
ALTER TABLE "pages" ADD COLUMN "html" text;--> statement-breakpoint
ALTER TABLE "pages" ADD COLUMN "uses" jsonb;--> statement-breakpoint
ALTER TABLE "pages" ADD COLUMN "height" integer;--> statement-breakpoint
ALTER TABLE "pages" ADD COLUMN "context" text;--> statement-breakpoint
ALTER TABLE "page_state" ADD CONSTRAINT "page_state_page_id_pages_id_fk" FOREIGN KEY ("page_id") REFERENCES "public"."pages"("id") ON DELETE cascade ON UPDATE no action;