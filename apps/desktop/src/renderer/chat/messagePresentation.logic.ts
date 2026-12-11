import type { Message } from "../data/sampleCrew.ts";

// Keep structured answers and work outputs roomy. Decide only after streaming settles.
export function usesConversationBubble(message: Message) {
  if (message.live || message.card || message.cards?.length || message.files?.length) return false;
  const text = message.text.trim();
  if (!text || text.length > 400 || text.split(/\n\s*\n/).length > 2) return false;
  return !/(^|\n)\s*(?:#{1,6}\s|[-*+]\s|\d+[.)]\s|>|\|)|[`~]{3}|`|https?:\/\/|\[[^\]]+\]\(/m.test(text);
}
