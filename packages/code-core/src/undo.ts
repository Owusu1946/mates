/**
 * Undoing a finished run, safely (docs/desktop/coding.md, PR 5c). Only what the run changed goes
 * back, and only where it's still exactly as the run left it: a file you've changed since is kept
 * as it is. T3 Code restores whole checkouts, so it allows restoring only in an isolated worktree;
 * Mates' runs work in your folder or the project itself, so it goes file by file instead.
 *
 * Versions are Git blob ids: what the file was before the run, after it, and now (null: no file).
 */

export type UndoFile = { path: string; before: string | null; after: string | null; current: string | null };

export type UndoStep =
  /** Put the file back as it was before the run. */
  | { path: string; action: "restore"; blob: string }
  /** The run created it: remove it. */
  | { path: string; action: "delete" }
  /** Already as it was before the run: nothing to do. */
  | { path: string; action: "none" }
  /** You've changed it since the run: left as it is. */
  | { path: string; action: "keep" };

export function planUndo(files: readonly UndoFile[]): UndoStep[] {
  return files.map(({ path, before, after, current }) => {
    if (current === before) return { path, action: "none" };
    if (current !== after) return { path, action: "keep" };
    return before === null ? { path, action: "delete" } : { path, action: "restore", blob: before };
  });
}

export type UndoResult = { restored: string[]; kept: string[] };

/** What an undo did, for the person: the files put back (or removed), and the ones left because they changed since. */
export const undoResult = (steps: readonly UndoStep[]): UndoResult => ({
  restored: steps.filter((step) => step.action === "restore" || step.action === "delete").map((step) => step.path),
  kept: steps.filter((step) => step.action === "keep").map((step) => step.path),
});

/** `git diff --name-only -z` output: the paths a run changed. */
export const changedPaths = (nameOnlyZ: string) => nameOnlyZ.split("\0").filter(Boolean);
