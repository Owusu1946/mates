import type { Patch } from "./runItems.ts";

/**
 * Where the diff panel's changes come from (T3 Code's diff scopes): this run, what isn't
 * committed, the whole branch against its base, or one commit. Only a Git folder on this computer
 * has more than this run.
 */
export type DiffSource = { kind: "run" } | { kind: "uncommitted" } | { kind: "branch" } | { kind: "commit"; sha: string; subject: string };

export type BranchCommit = { sha: string; subject: string; committedAt: string };

export const THIS_RUN: DiffSource = { kind: "run" };

/** The picker's value for a source: one string per choice. */
export function sourceValue(source: DiffSource): string {
  return source.kind === "commit" ? `commit:${source.sha}` : source.kind;
}

/** A picked value back to its source; a commit needs its subject, from the list it was picked in. */
export function sourceFromValue(value: string, commits: BranchCommit[]): DiffSource | null {
  if (value === "run" || value === "uncommitted" || value === "branch") return { kind: value };
  const commit = value.startsWith("commit:") ? commits.find((entry) => entry.sha === value.slice("commit:".length)) : undefined;
  return commit ? { kind: "commit", sha: commit.sha, subject: commit.subject } : null;
}

/** What the picker's button says. */
export function sourceLabel(source: DiffSource, base: string | null): string {
  if (source.kind === "run") return "This run";
  if (source.kind === "uncommitted") return "Uncommitted";
  if (source.kind === "branch") return base ? `Changes since ${base}` : "This branch";
  return source.subject || `Commit ${source.sha.slice(0, 7)}`;
}

/** Files read from git, as the panel's patches; ids carry the source so a switch redraws them. */
export function toPatches(source: DiffSource, files: { path: string; patch: string; additions?: number; deletions?: number }[]): Patch[] {
  const key = sourceValue(source);
  return files.map((file) => ({ id: `${key}:${file.path}`, ...file }));
}

/** Why a source shows nothing, in the panel's words. */
export function emptyText(source: DiffSource, base: string | null): string {
  if (source.kind === "run") return "No changes yet. They show here as the mate makes them.";
  if (source.kind === "uncommitted") return "Nothing uncommitted. Every change here is in a commit.";
  if (source.kind === "branch") return base ? `No changes since ${base}.` : "No changes on this branch.";
  return "This commit changes no files.";
}

/** How long ago a commit was, short, for the commit list. */
export function commitAge(committedAt: string, now = Date.now()): string {
  const minutes = Math.max(0, Math.round((now - Date.parse(committedAt)) / 60_000));
  if (!Number.isFinite(minutes)) return "";
  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 60 * 24) return `${Math.round(minutes / 60)}h`;
  if (minutes < 60 * 24 * 30) return `${Math.round(minutes / (60 * 24))}d`;
  return new Date(committedAt).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}
