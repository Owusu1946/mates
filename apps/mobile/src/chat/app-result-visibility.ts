import type { WorkflowCard } from "@expojet/api-contract";
import { isMessageLive, type LiveMessage } from "./message-live.ts";

export function appResultVisibility({ kind, message, hasAnswer, threadRunning }: {
  kind: WorkflowCard["kind"];
  message: LiveMessage;
  hasAnswer: boolean;
  threadRunning: boolean;
}) {
  const live = isMessageLive({ message });
  const runStatus = (message.metadata?.custom as { runStatus?: unknown } | undefined)?.runStatus;
  const completed = !live && message.status?.type === "complete" && (runStatus === undefined || runStatus === "completed");
  return {
    showResults: kind !== "results" || !live || hasAnswer,
    showFollowUps: completed && !threadRunning && hasAnswer,
  };
}
