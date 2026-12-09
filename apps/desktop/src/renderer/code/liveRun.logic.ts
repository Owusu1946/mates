import type { CodeItem } from "@muse-clone/code-core";
import type { LiveGroup, Patch, RunItem, RunStatus, Step } from "./runItems.ts";

/**
 * A run's items as the timeline shows them, with T3 Code's rules
 * (apps/web/src/components/chat/MessagesTimeline.logic.ts `deriveMessagesTimelineRows`): work
 * between two messages folds into one group, a turn's changed files show when the turn ends, and
 * while the run works its latest work stays live, with the step under way.
 */

export type LiveRun = {
  items: RunItem[];
  live: LiveGroup | null;
  /** The approval the run is waiting on, if any. */
  waitingOn: string | null;
  /** Every file the run changed, latest change per file: the diff panel's. */
  patches: Patch[];
};

const ACTIVE = new Set(["queued", "cloning", "coding", "checking", "pushing"]);

export const isActive = (status: string) => ACTIVE.has(status);

/** Where a run stands, for its dot: working, waiting on you, done, or not (failed or stopped). */
export function runStatusOf(status: string, waiting = false): RunStatus {
  if (waiting) return "waiting";
  if (ACTIVE.has(status)) return "working";
  if (status === "done") return "done";
  return status === "cancelled" ? "ready" : "failed";
}

const duration = (item: CodeItem) => {
  const started = item.startedAt ? Date.parse(item.startedAt) : NaN;
  const ended = item.completedAt ? Date.parse(item.completedAt) : NaN;
  return Number.isFinite(started) && Number.isFinite(ended) ? Math.max(0, ended - started) : 0;
};

const going = (item: CodeItem) => item.status === "running" || item.status === "pending";

/** One item as a step of work, labelled the way T3 Code's work log does, by what it did. */
function stepOf(item: CodeItem): Step | null {
  const base = { id: item.id, ms: duration(item), ...(item.status === "failed" ? { failed: true } : {}) };
  switch (item.type) {
    case "reasoning":
      return item.text.trim() ? { ...base, kind: "think", label: going(item) ? "Thinking" : "Thought", thought: item.text } : null;
    case "command_execution":
      return { ...base, kind: "command", label: going(item) ? "Running" : "Ran", target: item.input, ...(item.output ? { output: item.output } : {}), ...(item.exitCode !== undefined && item.exitCode !== 0 ? { failed: true } : {}) };
    case "file_change":
      return { ...base, kind: "edit", label: going(item) ? "Editing" : "Edited", target: item.fileName, patch: { id: item.id, path: item.fileName, patch: item.diff ?? "", additions: item.additions, deletions: item.deletions } };
    case "file_search":
      return { ...base, kind: "search", label: going(item) ? "Searching" : "Searched", ...(item.pattern ? { target: item.pattern } : {}) };
    case "web_search":
      return { ...base, kind: "search", label: going(item) ? "Searching the web" : "Searched the web", ...(item.query || item.url ? { target: item.query ?? item.url } : {}) };
    case "dynamic_tool":
      return { ...base, kind: "tool", label: item.title ?? item.toolName, ...(item.output ? { output: item.output } : {}) };
    case "error":
      return { ...base, kind: "tool", label: item.message.slice(0, 300), failed: true };
    default:
      return null;
  }
}

const VERB = { command: "run", "file-change": "change", "file-read": "read" } as const;
const REASON = { command: "It needs your OK to run this command.", "file-change": "It needs your OK to change these files.", "file-read": "It needs your OK to read these files." } as const;

export function liveRun(codeItems: CodeItem[], status: string): LiveRun {
  const active = isActive(status);
  const items: RunItem[] = [];
  const patches = new Map<string, Patch>();
  let turnPatches = new Map<string, Patch>();
  let steps: Step[] = [];
  let firstAt: number | null = null;
  let lastAt: number | null = null;
  let turn: number | null = null;
  let waitingOn: string | null = null;

  const flush = () => {
    if (steps.length) items.push({ type: "work", id: `work-${steps[0]!.id}`, steps, durationMs: firstAt !== null && lastAt !== null ? Math.max(0, lastAt - firstAt) : steps.reduce((sum, step) => sum + step.ms, 0) });
    steps = [];
    firstAt = lastAt = null;
  };
  // A turn's changed files show once it ends, the way T3 Code puts a turn's diff summary after it.
  const endTurn = () => {
    flush();
    if (turnPatches.size && turn !== null) items.push({ type: "changes", id: `changes-${turn}`, patches: [...turnPatches.values()] });
    turnPatches = new Map();
  };

  for (const item of codeItems) {
    if (turn !== null && item.turn !== turn) endTurn();
    turn = item.turn;
    if (item.type === "user_message" || item.type === "assistant_message") {
      flush();
      if (item.text.trim()) items.push({ type: "message", id: item.id, author: item.type === "user_message" ? "me" : "mate", text: item.text, ...(item.status === "pending" ? { pending: true } : {}) });
      continue;
    }
    if (item.type === "approval") {
      flush();
      const state = item.decision === "decline" ? "denied" : item.decision ? "allowed" : active ? "open" : "denied";
      if (state === "open") waitingOn = item.id;
      items.push({ type: "approval", id: item.id, verb: VERB[item.kind], command: item.patterns.join(" ") || item.title || "", reason: REASON[item.kind], state });
      continue;
    }
    const step = stepOf(item);
    if (!step) continue;
    steps.push(step);
    const started = item.startedAt ? Date.parse(item.startedAt) : NaN;
    const ended = item.completedAt ? Date.parse(item.completedAt) : started;
    if (Number.isFinite(started)) firstAt ??= started;
    if (Number.isFinite(ended)) lastAt = Math.max(lastAt ?? ended, ended);
    if (step.patch) {
      patches.set(step.patch.path, step.patch);
      turnPatches.set(step.patch.path, step.patch);
    }
  }

  // Still working: the latest work stays live (the step under way last), and its turn isn't over.
  if (active && steps.length) {
    const last = codeItems.at(-1);
    const current = last && going(last) ? (steps.at(-1) ?? null) : null;
    return { items, live: { id: `live-${steps[0]!.id}`, startedAt: firstAt ?? Date.now(), steps: current ? steps.slice(0, -1) : steps, current }, waitingOn, patches: [...patches.values()] };
  }
  if (active) flush();
  else endTurn();
  return { items, live: null, waitingOn, patches: [...patches.values()] };
}
