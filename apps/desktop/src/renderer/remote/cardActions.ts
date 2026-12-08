import { useAuth } from "../auth/account.ts";
import { useQueryClient } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";
import { allConnected, choiceFor, type CardAction, type CardStatus } from "../chat/cards/cardAnswers.logic.ts";
import { cancelConnecting, connectShared } from "./apps.ts";
import { useChatActions } from "./send.ts";


let statuses: Record<string, CardStatus> = {};
const listeners = new Set<() => void>();
export function setCardStatus(key: string, status: CardStatus | null) {
  const { [key]: _, ...rest } = statuses;
  statuses = status ? { ...rest, [key]: status } : rest;
  for (const listener of listeners) listener();
}
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const cardKey = (rowId: string, index: number) => `${rowId}:${index}`;

const connectedByRun = new Map<string, Set<string>>();

export type CardTarget = {
  rowId: string;
  replyId: string;
  index: number;
  resumeRunId: string | undefined;
  app?: string;
  apps?: string[];
};

export function useCardActions(chatId: string) {
  const chat = useChatActions(chatId);
  const { getToken } = useAuth();
  const client = useQueryClient();
  const current = useSyncExternalStore(subscribe, () => statuses);

  async function resume(target: CardTarget, key: string, choice: string | undefined, pending: string) {
    if (!target.resumeRunId) return;
    setCardStatus(key, { pending });
    const failed = await chat.resume(target.replyId, target.resumeRunId, choice);
    if (failed) setCardStatus(key, { error: failed });
  }

  async function connect(target: CardTarget, key: string) {
    if (!target.app || !target.resumeRunId) return;
    setCardStatus(key, { pending: "Finish signing in, in your browser…" });
    const outcome = await connectShared(() => getToken(), client, target.app);
    if (outcome === "cancelled") return setCardStatus(key, null);
    if (outcome !== "connected") return setCardStatus(key, { error: outcome });
    const done = connectedByRun.get(target.resumeRunId) ?? new Set<string>();
    done.add(target.app);
    connectedByRun.set(target.resumeRunId, done);
    if (!allConnected(done, target.apps ?? [target.app])) return setCardStatus(key, { pending: "Connected. Waiting on the other apps…" });
    connectedByRun.delete(target.resumeRunId);
    await resume(target, key, undefined, "Connected. Carrying on…");
  }

  async function answer(target: CardTarget, action: CardAction) {
    const key = cardKey(target.rowId, target.index);
    if (action.type === "cancelConnect") {
      if (target.app) cancelConnecting(target.app);
      return;
    }
    const status = statuses[key];
    if (status && "pending" in status) return;
    if (action.type === "connect") return connect(target, key);
    const { choice, pending } = choiceFor(action);
    await resume(target, key, choice, pending);
  }

  return { statuses: current, answer };
}
