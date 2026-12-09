import type { CodeItem } from "@muse-clone/code-core";
import { patchFileStat, type FileStat } from "./diffStat.logic.ts";
import { isActive, liveRun } from "./liveRun.logic.ts";
import type { Step } from "./runItems.ts";

/**
 * A coding run as one line in the chat, in plain words: what it's doing now, or what it did. It
 * reads the run itself, so it's current wherever it shows (a card in a message was a snapshot).
 */

export type RunLineTone = "working" | "waiting" | "done" | "failed" | "stopped";

export type RunLine = {
  tone: RunLineTone;
  text: string;
  /** The files it changed, latest change per file. */
  files: FileStat[];
  /** How long the work took, once there's any. */
  seconds: number | null;
  /** What it's waiting for you to answer. */
  approval: { id: string; verb: string; command: string } | null;
};

const fileName = (path: string) => path.split(/[\\/]/).pop() || path;
const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

/** The step under way, as a person would say it. */
function stepText(step: Step) {
  switch (step.kind) {
    case "think":
      return "Thinking";
    case "command":
      return step.target ? `Running ${clip(step.target, 60)}` : "Running a command";
    case "edit":
      return step.target ? `Editing ${fileName(step.target)}` : "Editing a file";
    case "search":
      return step.target ? `Searching for ${clip(step.target, 40)}` : "Searching";
    default:
      return step.label;
  }
}

/** Before the coder's own steps, the run's stage says what's happening. */
const STAGE: Record<string, (place: string) => string> = {
  queued: () => "Getting ready",
  cloning: (place) => `Opening ${place}`,
  coding: (place) => `Working in ${place}`,
  checking: () => "Checking the work",
  pushing: () => "Opening a pull request",
};

function seconds(items: CodeItem[]) {
  const starts = items.map((item) => (item.startedAt ? Date.parse(item.startedAt) : NaN)).filter(Number.isFinite);
  const ends = items.map((item) => (item.completedAt ? Date.parse(item.completedAt) : NaN)).filter(Number.isFinite);
  if (!starts.length || !ends.length) return null;
  return Math.max(0, Math.round((Math.max(...ends) - Math.min(...starts)) / 1000));
}

export function runLine(items: CodeItem[], status: string, place: string, pr: number | null): RunLine {
  const view = liveRun(items, status);
  const files = view.patches.map(patchFileStat);
  const base = { files, seconds: seconds(items), approval: null };
  const open = view.waitingOn ? view.items.find((item) => item.type === "approval" && item.id === view.waitingOn) : undefined;
  if (open?.type === "approval") return { ...base, tone: "waiting", text: `wants to ${open.verb} ${clip(open.command, 60)}`, approval: { id: open.id, verb: open.verb, command: open.command } };
  if (isActive(status)) {
    const current = view.live?.current ?? view.live?.steps.at(-1);
    return { ...base, tone: "working", text: current ? stepText(current) : (STAGE[status] ?? STAGE.coding!)(place) };
  }
  if (status === "done") {
    if (pr) return { ...base, tone: "done", text: `Opened pull request #${pr}` };
    return { ...base, tone: "done", text: files.length ? `Changed ${files.length === 1 ? "1 file" : `${files.length} files`} in ${place}` : `Finished in ${place}` };
  }
  if (status === "cancelled") return { ...base, tone: "stopped", text: "Stopped" };
  const error = [...items].reverse().find((item) => item.type === "error");
  return { ...base, tone: "failed", text: error?.type === "error" ? `Couldn’t finish: ${clip(error.message, 80)}` : "Couldn’t finish" };
}

/** "30s", "2m 5s": how long, short. */
export function shortDuration(total: number) {
  if (total < 60) return `${total}s`;
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  return rest ? `${minutes}m ${rest}s` : `${minutes}m`;
}
