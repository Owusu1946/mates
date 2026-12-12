ALTER TABLE "message_reactions" ADD COLUMN "participant_id" text;
--> statement-breakpoint
UPDATE "message_reactions" SET "participant_id" = "clerk_user_id";
--> statement-breakpoint
-- Keep the latest choice when a participant previously left several emoji.
DELETE FROM "message_reactions" WHERE ctid IN (
  SELECT row_tid FROM (
    SELECT ctid AS row_tid, row_number() OVER (
      PARTITION BY "clerk_user_id", "chat_id", "message_id", "row_id", "participant_id"
      ORDER BY "created_at" DESC, "emoji"
    ) AS position FROM "message_reactions"
  ) ranked WHERE position > 1
);
--> statement-breakpoint
ALTER TABLE "message_reactions" ALTER COLUMN "participant_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "message_reactions" DROP CONSTRAINT "message_reactions_clerk_user_id_chat_id_message_id_row_id_emoji_pk";
--> statement-breakpoint
ALTER TABLE "message_reactions" ADD CONSTRAINT "message_reactions_clerk_user_id_chat_id_message_id_row_id_participant_id_pk" PRIMARY KEY("clerk_user_id","chat_id","message_id","row_id","participant_id");
