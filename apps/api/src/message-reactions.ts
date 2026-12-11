import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { MESSAGE_REACTIONS } from "../../../packages/api-contract/src/message-reactions.js";
import { getDb } from "./db/client.js";
import { chatMessages, chats, messageReactions } from "./db/schema.js";

export const reactionInputSchema = z.object({
  emoji: z.enum(MESSAGE_REACTIONS.map(({ emoji }) => emoji)),
  active: z.boolean(),
  rowId: z.string().min(1).max(300),
});

export async function listMessageReactions(userId: string, chatId: string) {
  const [chat] = await getDb()
    .select({ id: chats.id })
    .from(chats)
    .where(and(eq(chats.id, chatId), eq(chats.clerkUserId, userId)))
    .limit(1);
  if (!chat) return null;
  return getDb()
    .select({
      messageId: messageReactions.messageId,
      rowId: messageReactions.rowId,
      emoji: messageReactions.emoji,
      participantId: messageReactions.participantId,
      mine: sql<boolean>`${messageReactions.participantId} = ${userId}`,
    })
    .from(messageReactions)
    .where(and(eq(messageReactions.clerkUserId, userId), eq(messageReactions.chatId, chatId)));
}

// Explicit add/remove makes retries safe. Reactions never resume runs or approve work.
export async function setMessageReaction(userId: string, chatId: string, messageId: string, input: z.infer<typeof reactionInputSchema>) {
  const [saved] = await getDb()
    .select({ message: chatMessages.message })
    .from(chatMessages)
    .innerJoin(chats, eq(chats.id, chatMessages.chatId))
    .where(and(eq(chats.clerkUserId, userId), eq(chatMessages.chatId, chatId), eq(chatMessages.id, messageId)))
    .limit(1);
  if (!saved || !["user", "assistant"].includes(String(saved.message.role))) return "NOT_FOUND";
  // A stored group reply can render as several mate turns. React only to the chosen turn.
  const suffix = input.rowId.slice(messageId.length);
  const parts = Array.isArray(saved.message.content) ? saved.message.content : [];
  const speakers = parts.filter((part) => part?.type === "tool-call" && part.result?.kind === "speaker").length;
  if (
    input.rowId !== messageId &&
    !(input.rowId.startsWith(messageId) && /^:[1-9]\d*$/.test(suffix) && Number(suffix.slice(1)) <= speakers)
  )
    return "NOT_FOUND";
  const status = saved.message.status as { type?: string } | undefined;
  if (status?.type === "running") return "MESSAGE_NOT_READY";
  if (input.active) {
    await getDb()
      .insert(messageReactions)
      .values({ clerkUserId: userId, chatId, messageId, rowId: input.rowId, participantId: userId, emoji: input.emoji })
      .onConflictDoUpdate({
        target: [
          messageReactions.clerkUserId,
          messageReactions.chatId,
          messageReactions.messageId,
          messageReactions.rowId,
          messageReactions.participantId,
        ],
        set: { emoji: input.emoji, createdAt: new Date() },
      });
  } else {
    await getDb()
      .delete(messageReactions)
      .where(
        and(
          eq(messageReactions.clerkUserId, userId),
          eq(messageReactions.chatId, chatId),
          eq(messageReactions.messageId, messageId),
          eq(messageReactions.rowId, input.rowId),
          eq(messageReactions.participantId, userId),
          eq(messageReactions.emoji, input.emoji),
        ),
      );
  }
  return "OK";
}
