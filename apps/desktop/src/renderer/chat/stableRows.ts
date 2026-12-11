import { keepUnchanged } from "../data/messages.logic.ts";
import type { Message } from "../data/sampleCrew.ts";

const shown = new Map<string, Message[]>();

export function stableRows(chatId: string, rows: Message[]): Message[] {
  const kept = keepUnchanged(shown.get(chatId) ?? [], rows);
  shown.set(chatId, kept);
  return kept;
}
