CREATE TABLE "message_reactions" (
	"clerk_user_id" text NOT NULL,
	"chat_id" text NOT NULL,
	"message_id" text NOT NULL,
	"row_id" text NOT NULL,
	"emoji" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "message_reactions_clerk_user_id_chat_id_message_id_row_id_emoji_pk" PRIMARY KEY("clerk_user_id","chat_id","message_id","row_id","emoji")
);
--> statement-breakpoint
ALTER TABLE "message_reactions" ADD CONSTRAINT "message_reactions_chat_id_message_id_chat_messages_chat_id_id_fk" FOREIGN KEY ("chat_id","message_id") REFERENCES "public"."chat_messages"("chat_id","id") ON DELETE cascade ON UPDATE no action;