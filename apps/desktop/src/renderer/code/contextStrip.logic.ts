import type { IconName } from "../components/ui/Icon.tsx";

/**
 * The context strip under the composer (T3 Code's BranchToolbar, apps/web/src/components/
 * BranchToolbar.logic.ts): where the work runs, in which checkout, on which branch or folder, and
 * how much the coder may do without asking.
 */

export type PermissionMode = "supervised" | "auto-accept-edits" | "full-access";

/** T3 Code's runtime modes and their words (chat/runtimeModeConfig.ts), without Auto: OpenCode has none. */
export const PERMISSION_MODES: { mode: PermissionMode; label: string; description: string; icon: IconName }[] = [
  { mode: "supervised", label: "Supervised", description: "Ask before commands and file changes.", icon: "shield" },
  { mode: "auto-accept-edits", label: "Auto-accept edits", description: "Auto-approve edits, ask before other actions.", icon: "pen" },
  { mode: "full-access", label: "Full access", description: "Allow commands and edits without prompts.", icon: "check" },
];

/** T3 Code's default for new threads. */
export const DEFAULT_PERMISSION_MODE: PermissionMode = "full-access";

export const permissionModeOf = (raw: unknown): PermissionMode => PERMISSION_MODES.find((option) => option.mode === raw)?.mode ?? DEFAULT_PERMISSION_MODE;

/** Whether a new run here may choose between the current checkout and a new worktree (T3 Code's `offersWorkspaceModes`). */
export function offersWorkspaceModes(input: { isScratchProject: boolean; isGitRepo: boolean }): boolean {
  return !input.isScratchProject && input.isGitRepo;
}

/**
 * Whether the strip shows (T3 Code's `shouldShowComposerContextStrip`): always for new work, since
 * it names the permissions the first send uses; on a run, only when there's a branch or a place
 * other than this computer to name.
 */
export function shouldShowContextStrip(input: { isNewRun: boolean; isGitRepo: boolean; place: "this PC" | "cloud" }): boolean {
  return input.isNewRun || input.isGitRepo || input.place !== "this PC";
}

// Hysteresis keeps labels from flapping at the width boundary (T3 Code: 16 px).
const COMPACT_EXPAND_HYSTERESIS_PX = 16;

/** Whether the strip's labels give way to icons (T3 Code's `resolveContextStripLabelsCompact`). */
export function stripLabelsCompact(input: { compact: boolean; neededWidth: number; availableWidth: number }): boolean {
  return input.compact ? input.neededWidth > input.availableWidth - COMPACT_EXPAND_HYSTERESIS_PX : input.neededWidth > input.availableWidth;
}

/** A folder's name for the strip; the full path is a hover and a copy away. */
export const folderLabel = (path: string) => path.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || path;
