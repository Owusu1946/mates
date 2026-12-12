import type { WorkflowCard } from "@expojet/api-contract";

type MessagePart = { type: string; toolCallId?: string; result?: unknown };

function workflowCard(part: MessagePart): WorkflowCard | undefined {
  if (part.type !== "tool-call") return undefined;
  return part.result as WorkflowCard | undefined;
}

/** Another tool in the same message already surfaced lookup rows (email, Drive, etc.). */
export function messageHasLookupItems(parts: readonly MessagePart[], skipToolCallId?: string) {
  for (const part of parts) {
    if (part.type !== "tool-call" || (skipToolCallId && part.toolCallId === skipToolCallId)) continue;
    const card = workflowCard(part);
    if (!card) continue;
    const count = card.items?.length ?? 0;
    if (count > 0 && (card.kind === "results" || (card.lookupScopes?.length ?? 0) > 0)) return true;
  }
  return false;
}

export type AppPageThreadMode = "compact" | "teaser";

export function appPageThreadMode(parts: readonly MessagePart[], toolCallId: string | undefined, card: WorkflowCard): AppPageThreadMode {
  if (card.kind !== "page" || card.page?.format !== "app") return "compact";
  return messageHasLookupItems(parts, toolCallId) ? "teaser" : "compact";
}