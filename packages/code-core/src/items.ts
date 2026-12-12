/**
 * What a coding run did, one row per thing, the same wherever the run happens (the cloud or your
 * PC). Ported from T3 Code's turn items (packages/contracts/src/orchestrationV2.ts,
 * `OrchestrationV2TurnItem`), cut to the kinds our engine produces.
 */

export type CodeItemStatus = "pending" | "running" | "waiting" | "completed" | "failed" | "interrupted";

type Base = {
  /** Stable across updates: an update to the same thing replaces the row. */
  id: string;
  /** The turn it belongs to, counted from 1. */
  turn: number;
  status: CodeItemStatus;
  title: string | null;
  startedAt: string | null;
  completedAt: string | null;
};

export type FileChange = { operation: string; path: string; oldPath?: string };
export type SearchResult = { fileName: string; line?: number; preview?: string };

export type CodeItem = Base &
  (
    /** Your words: the task, or a message sent while it works (pending until the coder takes it). */
    | { type: "user_message"; text: string }
    | { type: "assistant_message"; text: string }
    | { type: "reasoning"; text: string }
    | { type: "command_execution"; input: string; output?: string; exitCode?: number }
    | { type: "file_change"; fileName: string; diff?: string; changes?: FileChange[]; additions?: number; deletions?: number }
    | { type: "file_search"; pattern?: string; results?: SearchResult[] }
    | { type: "web_search"; query?: string; url?: string; snippet?: string }
    | { type: "dynamic_tool"; toolName: string; input: unknown; output?: string }
    | { type: "approval"; kind: ApprovalKind; patterns: string[]; decision?: ApprovalDecision }
    | { type: "error"; message: string }
  );

/** What an approval asks about (T3 Code's `openCodePermissionRequestKind`). */
export type ApprovalKind = "command" | "file-change" | "file-read";
/** Every request can be declined. */
export type ApprovalDecision = "accept" | "acceptAlways" | "decline";

/** How much the coder may do without asking (T3 Code's runtime modes). */
export type PermissionMode = "supervised" | "auto-accept-edits" | "full-access";

/** Long output stays on the item as its tail only: the wire stays small (T3 Code's rule). */
export const OUTPUT_TAIL_CHARS = 16_000;

export function outputTail(output: string | undefined) {
  if (output === undefined || output.length <= OUTPUT_TAIL_CHARS) return output;
  return `…${output.slice(-OUTPUT_TAIL_CHARS)}`;
}
