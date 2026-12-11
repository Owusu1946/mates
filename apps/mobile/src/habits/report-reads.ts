import { runRequest } from "../chat/background-chat";

type ReadType = "feed" | "deck" | "call_notes" | "meeting_notes" | "link" | "watch" | "nudge";
type Read = { type: ReadType; ref?: string; label?: string; chatId?: string; at: string };

let queue: Read[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;
let tokenSource: (() => Promise<string | null>) | null = null;

export function reportRead(getToken: () => Promise<string | null>, read: Omit<Read, "at">) {
  tokenSource = getToken;
  queue.push({ ...read, label: read.label?.slice(0, 160), at: new Date().toISOString() });
  if (queue.length >= 20) return void flush();
  timer ??= setTimeout(() => void flush(), 30_000);
}

async function flush() {
  if (timer) clearTimeout(timer);
  timer = null;
  const events = queue.splice(0, 50);
  if (!events.length || !tokenSource) return;
  await runRequest(tokenSource, "activity", { events }).catch(() => undefined);
}
