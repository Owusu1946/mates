/**
 * A coding run as Mates shows it, on the desktop and the phone: messages, groups of work, approvals and the files a turn
 * changed (T3 Code's timeline rows, apps/web/src/components/chat/MessagesTimeline.logic.ts).
 * live.ts makes them from the run's items.
 */

export type StepKind = "think" | "read" | "search" | "edit" | "command" | "tool";

/** A file's change: the diff when the coder gave one, else just its counts. */
export type Patch = { id: string; path: string; patch: string; additions?: number; deletions?: number };

export type Step = {
  id: string;
  kind: StepKind;
  label: string;
  target?: string;
  ms: number;
  failed?: boolean;
  thought?: string;
  output?: string;
  patch?: Patch;
};

export type RunItem =
  | { type: "message"; id: string; author: "me" | "mate"; text: string; pending?: boolean }
  | { type: "work"; id: string; steps: Step[]; durationMs: number }
  | { type: "approval"; id: string; verb: "run" | "change" | "read"; command: string; reason: string; state: "open" | "allowed" | "denied" }
  | { type: "changes"; id: string; patches: Patch[] };

/** The work still going: its steps so far, and the one under way. */
export type LiveGroup = { id: string; startedAt: number; steps: Step[]; current: Step | null };

export type RunStatus = "working" | "waiting" | "done" | "ready" | "failed";
