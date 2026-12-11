import { and, desc, eq, sql } from "drizzle-orm";
import { getDb } from "./db/client.js";
import { chatMessages, chats } from "./db/schema.js";

export async function searchConversationHistory(userId: string, query: string) {
  const text = sql<string>`coalesce((select string_agg(part->>'text', ' ') from jsonb_array_elements(case when jsonb_typeof(${chatMessages.message}->'content') = 'array' then ${chatMessages.message}->'content' else '[]'::jsonb end) as part where part->>'type' = 'text'), '')`;
  const escaped = query.replace(/[\\%_]/g, "\\$&");
  const rows = await getDb()
    .select({
      id: chatMessages.id,
      chatId: chats.id,
      title: chats.title,
      role: sql<string>`${chatMessages.message}->>'role'`,
      text,
      createdAt: chatMessages.createdAt,
    })
    .from(chatMessages)
    .innerJoin(chats, eq(chats.id, chatMessages.chatId))
    .where(
      and(
        eq(chats.clerkUserId, userId),
        sql`${chatMessages.message}->>'role' in ('user', 'assistant')`,
        sql`length(${text}) > 0`,
        query ? sql`${text} ilike ${`%${escaped}%`}` : undefined,
      ),
    )
    .orderBy(desc(chatMessages.createdAt))
    .limit(30);
  return rows.map((row) => {
    const match = query ? row.text.toLowerCase().indexOf(query.toLowerCase()) : 0;
    const start = Math.max(0, match - 80);
    return { ...row, text: `${start ? "…" : ""}${row.text.slice(start, start + 600)}${row.text.length > start + 600 ? "…" : ""}` };
  });
}
