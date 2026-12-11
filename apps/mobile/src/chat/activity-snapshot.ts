import type { WorkflowCard } from "@expojet/api-contract";
import { runningActivityLabel } from "./activity-model.ts";

type RunStatus = NonNullable<WorkflowCard["activityStatus"]>;
const labels: Record<RunStatus, string> = { queued: "Queued", running: "Working on your request", waiting: "Waiting for your input", completed: "Completed", failed: "Couldn’t finish", cancelled: "Stopped" };
export const isActivityStatus = (value: unknown): value is RunStatus => typeof value === "string" && Object.hasOwn(labels, value);

export function activitySnapshot(content: Record<string, unknown>[], status: RunStatus, info: { id: string; createdAt?: string; updatedAt?: string }) {
  const rootId = `run_activity_${info.id}`;
  const isFallback = (part: Record<string, unknown>) => part.type === "tool-call" && (part.result as WorkflowCard | undefined)?.kind === "step" && typeof part.toolCallId === "string" && (part.toolCallId.startsWith("run_activity_") || part.toolCallId.startsWith("queued_"));
  const fallback = content.findLast(isFallback)?.result as WorkflowCard | undefined;
  const tracked = content.filter(part => !isFallback(part)).map(part => ({ part, card: part.result as WorkflowCard | undefined }))
    .filter(({ part, card }) => part.type === "tool-call" && card?.kind === "step" && (card.activityStatus || card.activity?.length));
  const lastStage = tracked.at(-1);
  const active = status === "queued" || status === "running";
  const normalize = (card: WorkflowCard): WorkflowCard => {
    const { finishedAt: _end, ...previous } = card;
    const finishedAt = card.finishedAt ?? info.updatedAt;
    const stepState = status === "completed" ? "done" : status === "failed" ? "error" : status === "cancelled" ? "cancelled" : status === "waiting" || status === "queued" ? "waiting" : "running";
    const activity: WorkflowCard["activity"] = card.activity?.map(step => step.state !== "running" && step.state !== "waiting" ? step : {
      ...step, state: stepState,
    });
    return {
      ...previous, activityStatus: status,
      phase: active ? "running" : status === "completed" ? "done" : status === "waiting" ? "waiting" : "error",
      label: status === "running" ? runningActivityLabel({ ...card, activity }) ?? labels.running : labels[status],
      startedAt: card.startedAt ?? info.createdAt,
      ...(!active && finishedAt ? { finishedAt } : {}),
      ...(activity ? { activity } : {}),
    };
  };
  const result = content.filter(part => !isFallback(part)).map(part => {
    const card = part.result as WorkflowCard | undefined;
    if (part.type !== "tool-call" || card?.kind !== "step") return part;
    const resumed = part === lastStage?.part && status === "running" && card.phase === "waiting" && !!card.finishedAt && !!info.createdAt && Date.parse(card.finishedAt) <= Date.parse(info.createdAt);
    if (card.phase === "running" || resumed || (part === lastStage?.part && !card.activityStatus)) return { ...part, result: normalize(card) };
    return part;
  });
  if (!result.some(part => part.type === "tool-call" && (part.result as WorkflowCard | undefined)?.kind === "step" && (part.result as WorkflowCard).activityStatus === status)) {
    result.unshift({ type: "tool-call", toolCallId: rootId, toolName: "cooper_workflow", args: {}, argsText: "{}", result: normalize({ ...fallback, kind: "step", phase: "running", label: fallback?.label ?? labels[status], ...(fallback?.activityStatus !== status ? { finishedAt: undefined } : {}) }) });
  }
  return result;
}
