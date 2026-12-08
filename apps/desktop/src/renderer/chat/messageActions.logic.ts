import type { Message, Quote } from "../data/sampleCrew.ts";


const QUOTE_CHARS = 140;

export function quoteOf(message: Pick<Message, "id" | "author" | "text">): Quote {
  const line = message.text.replace(/\s+/g, " ").trim();
  return { id: message.id, author: message.author, text: line.length > QUOTE_CHARS ? `${line.slice(0, QUOTE_CHARS - 1).trimEnd()}…` : line };
}

export function regenerableId(messages: Message[]): string | null {
  const last = messages.at(-1);
  return last && last.author !== "me" && last.text.trim() && !last.card ? last.id : null;
}

export function answererFor(quote: Quote | undefined, mateIds: string[], leadId: string): string {
  return quote && quote.author !== "me" && mateIds.includes(quote.author) ? quote.author : leadId;
}

export const pinnedOf = (messages: Message[]) => messages.filter((message) => message.pinned);
