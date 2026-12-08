import type { StoredItem, StoredMessage } from "@muse-clone/client-core";


export type Thread = { items: StoredItem[]; headId: string | null; hasMore: boolean; live: string[] };

export const emptyThread = (): Thread => ({ items: [], headId: null, hasMore: false, live: [] });

export function withSent(thread: Thread, message: { id: string; text: string; createdAt: string; attachments?: { id: string }[] }, parentId: string | null): Thread {
  if (thread.items.some((item) => item.message.id === message.id)) return thread;
  const stored: StoredMessage = { id: message.id, role: "user", createdAt: message.createdAt, content: [{ type: "text", text: message.text }], ...(message.attachments?.length ? { attachments: message.attachments } : {}) };
  return { ...thread, items: [...thread.items, { message: stored, parentId }], headId: message.id };
}

export type ReplyWrite = { id: string; parentId: string; content: unknown[]; live: boolean; status?: StoredMessage["status"]; createdAt?: string };

export function withReply(thread: Thread, reply: ReplyWrite): Thread {
  const content = reply.content as StoredMessage["content"];
  const status = reply.status ?? (reply.live ? { type: "running" } : { type: "complete", reason: "stop" });
  const held = thread.items.some((item) => item.message.id === reply.id);
  const items = held
    ? thread.items.map((item) => (item.message.id === reply.id ? { ...item, message: { ...item.message, content: content.length ? content : item.message.content, status } } : item))
    : [...thread.items, { message: { id: reply.id, role: "assistant" as const, createdAt: reply.createdAt ?? new Date().toISOString(), content, status }, parentId: reply.parentId }];
  const live = reply.live ? [...new Set([...thread.live, reply.id])] : thread.live.filter((id) => id !== reply.id);
  return { ...thread, items, live, headId: held ? thread.headId : reply.id };
}

export function withoutMessages(thread: Thread, ids: string[]): Thread {
  const gone = new Set(ids);
  const items = thread.items.filter((item) => !gone.has(item.message.id));
  const head = thread.headId && gone.has(thread.headId) ? (thread.items.find((item) => item.message.id === thread.headId)?.parentId ?? null) : thread.headId;
  return { ...thread, items, headId: head && gone.has(head) ? (items.at(-1)?.message.id ?? null) : head, live: thread.live.filter((id) => !gone.has(id)) };
}
