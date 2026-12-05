import type { WorkflowCard } from "./integrations.js";

type Status = NonNullable<WorkflowCard["activityStatus"]>;
const labels: Record<Status, string> = {
  queued: "Queued", running: "Working on your request", waiting: "Waiting for your input",
  completed: "Completed", failed: "Couldn’t finish", cancelled: "Stopped",
};

/** Preserve observed history; a pause, failure or cancellation is never a success. */
export function activityCard(card: WorkflowCard, status: Status, at: string): WorkflowCard {
  const { finishedAt: _previousEnd, ...previous } = card;
  const active = status === "queued" || status === "running";
  const stepState = status === "completed" ? "done" : status === "failed" ? "error" : status === "cancelled" ? "cancelled" : status === "waiting" || status === "queued" ? "waiting" : "running";
  return {
    ...previous, activityStatus: status,
    phase: active ? "running" : status === "completed" ? "done" : status === "waiting" ? "waiting" : "error",
    label: status === "running" && card.activityStatus !== "waiting" ? card.label : labels[status],
    ...(active ? {} : { finishedAt: at }),
    ...(card.activity ? { activity: card.activity.map(step => step.state === "done" || step.state === "error" || step.state === "cancelled" || step.state === "observed" ? step : { ...step, state: stepState }) } : {}),
  };
}

/** A resumed execution replaces its own segment while keeping earlier observed stages. */
export function mergeActivity(previous: WorkflowCard, next: WorkflowCard): WorkflowCard {
  if (previous.kind !== "step" || next.kind !== "step" || !previous.activity?.length || !next.activity) return next;
  const segment = Date.parse(next.startedAt ?? "");
  const first = Date.parse(previous.startedAt ?? "");
  if (!Number.isFinite(segment) || !Number.isFinite(first) || segment <= first) return next;
  const earlier = previous.activity.filter(step => !step.startedAt || !Number.isFinite(Date.parse(step.startedAt)) || Date.parse(step.startedAt) < segment)
    .map(step => step.state === "running" || step.state === "waiting" ? { ...step, state: "observed" as const } : step);
  return { ...next, startedAt: previous.startedAt, activity: [...earlier, ...next.activity] };
}

const isFallback = (part: Record<string, unknown>) => part.type === "tool-call" && (part.result as WorkflowCard | undefined)?.kind === "step" && typeof part.toolCallId === "string" && (part.toolCallId.startsWith("run_activity_") || part.toolCallId.startsWith("queued_"));
const earlierStart = (...values: (string | undefined)[]) => values.filter((value): value is string => !!value && Number.isFinite(Date.parse(value))).sort((a, b) => Date.parse(a) - Date.parse(b))[0];

/** Stored with the message and SSE/poll snapshots so reopening a chat keeps its real outcome. */
export function runActivity(content: Record<string, unknown>[], id: string, status: Status, startedAt: string, at: string) {
  const fallbackId = `run_activity_${id}`;
  const previousFallback = content.find(part => isFallback(part))?.result as WorkflowCard | undefined;
  const observed = content.filter(part => !isFallback(part));
  const lastWaiting = observed.findLast(part => part.type === "tool-call" && (part.result as WorkflowCard | undefined)?.kind === "step" && (part.result as WorkflowCard).phase === "waiting");
  const result = observed.map(part => {
    const card = part.result as WorkflowCard | undefined;
    if (part.type !== "tool-call" || card?.kind !== "step") return part;
    const resumed = part === lastWaiting && status === "running" && !!card.finishedAt && Date.parse(card.finishedAt) <= Date.parse(startedAt);
    if (card.phase !== "running" && !resumed) return part;
    return { ...part, result: activityCard({ ...card, startedAt: earlierStart(card.startedAt, previousFallback?.startedAt, startedAt) }, status, at) };
  });
  const hasOutcome = result.some(part => part.type === "tool-call" && (part.result as WorkflowCard | undefined)?.kind === "step" && (part.result as WorkflowCard).activityStatus === status);
  if (!hasOutcome) {
    const first = earlierStart(previousFallback?.startedAt, startedAt);
    const finishedAt = previousFallback?.activityStatus === status ? previousFallback.finishedAt : undefined;
    result.unshift({ type: "tool-call", toolCallId: fallbackId, toolName: "cooper_workflow", args: {}, argsText: "{}",
      result: activityCard({ kind: "step", phase: "running", label: labels[status], startedAt: first }, status, finishedAt ?? at) });
  }
  return result;
}
