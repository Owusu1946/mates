import { createContext } from "react";
import type { Card } from "../data/sampleCrew.ts";

/**
 * A coding run shows as one line in the chat, on the latest message about it: the line follows the
 * run live, so the "working on it" message's line would only repeat the "saved" message's one.
 */

type WithCards = { id: string; card?: Card; cards?: Card[] };

/** Each run's latest message, by run id. */
export function latestRunMessages(messages: readonly WithCards[]): Map<string, string> {
  const latest = new Map<string, string>();
  for (const message of messages)
    for (const card of message.cards ?? (message.card ? [message.card] : [])) if (card.type === "run") latest.set(card.runId, message.id);
  return latest;
}

export const RunLinesContext = createContext<Map<string, string>>(new Map());
