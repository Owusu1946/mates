import type { Card, CardStatus } from "../../data/sampleCrew.ts";


export type ResumeAction =
  | { type: "approve" }
  | { type: "always" }
  | { type: "decline" }
  | { type: "choose"; optionId: string }
  | { type: "plan"; actionIds: string[] }
  | { type: "planDecline" };

export type CardAction = ResumeAction | { type: "connect" } | { type: "cancelConnect" };

export type { CardStatus };

export function choiceFor(action: ResumeAction): { choice: string; pending: string } {
  switch (action.type) {
    case "approve":
      return { choice: "approve", pending: "Doing it now…" };
    case "always":
      return { choice: "always", pending: "Doing it now…" };
    case "decline":
      return { choice: "decline", pending: "Leaving it…" };
    case "choose":
      return { choice: action.optionId, pending: "Carrying on…" };
    case "plan":
      return { choice: `approve:${action.actionIds.join(",")}`, pending: "Starting…" };
    case "planDecline":
      return { choice: "decline", pending: "Leaving it…" };
  }
}

export const isConnectUrl = (url: unknown): url is string => typeof url === "string" && /^https:\/\/connect\.composio\.(dev|ai)\//.test(url);

export const allConnected = (connected: ReadonlySet<string>, needed: readonly string[]) => needed.every((app) => connected.has(app));

export function awaitsAnswer(card: Card): boolean {
  if (card.type === "approval" || card.type === "choice") return card.state === "open";
  if (card.type === "plan") return card.state === "review";
  if (card.type === "connect") return card.state !== "connected";
  return false;
}

export function shownStatus(card: Card, status: CardStatus | undefined): CardStatus | undefined {
  if (!status) return undefined;
  return awaitsAnswer(card) ? status : undefined;
}
