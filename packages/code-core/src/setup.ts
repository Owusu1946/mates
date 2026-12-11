import type { CodeItem } from "./items.js";

/**
 * What a run does before the coder starts (start the computer, install, check the project first),
 * as steps in its timeline, so the run shows it's working from the first second instead of
 * staying blank (T3 Code's worktree setup card does the same job). Each step is a `dynamic_tool`
 * item titled in plain words; the step under way is the one the timeline shows as live.
 */

/** Steps made here carry this tool name, so they can be told apart from the coder's own tools. */
export const SETUP_TOOL = "mates_setup";

export type SetupSteps = {
  /** Starts a step, finishing the one before it. */
  begin(id: string, title: string): void;
  /** Finishes the step under way: done, or failed. */
  end(failed?: boolean): void;
};

export function setupSteps(emit: (items: CodeItem[]) => void, now: () => Date = () => new Date()): SetupSteps {
  let current: Extract<CodeItem, { type: "dynamic_tool" }> | null = null;
  const finish = (failed: boolean) => {
    if (!current) return null;
    const done = { ...current, status: failed ? ("failed" as const) : ("completed" as const), completedAt: now().toISOString() };
    current = null;
    return done;
  };
  return {
    begin(id, title) {
      const previous = finish(false);
      current = { id: `setup-${id}`, turn: 1, type: "dynamic_tool", toolName: SETUP_TOOL, input: null, title, status: "running", startedAt: now().toISOString(), completedAt: null };
      emit(previous ? [previous, current] : [current]);
    },
    end(failed = false) {
      const done = finish(failed);
      if (done) emit([done]);
    },
  };
}

/** What you asked for, as the first item of a run's timeline: written the moment the run is made. */
export function requestItem(task: string, createdAt: Date): CodeItem {
  const at = createdAt.toISOString();
  return { id: "task", turn: 1, type: "user_message", text: task, status: "completed", title: null, startedAt: at, completedAt: at };
}
