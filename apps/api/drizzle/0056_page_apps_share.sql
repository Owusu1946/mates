CREATE TABLE "page_shared" (
	"page_id" uuid NOT NULL,
	"key" text NOT NULL,
	"value" jsonb NOT NULL,
	"bytes" integer NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "page_shared_page_id_key_pk" PRIMARY KEY("page_id","key")
);
--> statement-breakpoint
ALTER TABLE "pages" ADD COLUMN "visitor_ask" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "page_shared" ADD CONSTRAINT "page_shared_page_id_pages_id_fk" FOREIGN KEY ("page_id") REFERENCES "public"."pages"("id") ON DELETE cascade ON UPDATE no action;