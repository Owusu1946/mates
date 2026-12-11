/**
 * Where a folder project's diff comes from (T3 Code's diff scopes, apps/web DiffPanel.tsx): one
 * run, what isn't committed, the whole branch against its base, or one commit.
 */
export type DiffSource = { kind: "run"; runId: string } | { kind: "uncommitted" } | { kind: "branch" } | { kind: "commit"; sha: string };

/** Counts come with a cut patch, since what is left of it can't give them. */
export type FilePatch = { path: string; patch: string; additions?: number; deletions?: number };

export type BranchCommit = { sha: string; subject: string; committedAt: string };

/** Commits listed for a branch; T3 Code lists a page and says when there are more. */
export const COMMIT_LIMIT = 50;
/** A file's diff longer than this shows as its counts (the panel's cut marker, `…`). */
export const FILE_PATCH_LIMIT = 400_000;
/** Files shown per diff; past this the diff says it was cut. */
export const FILE_LIMIT = 1_000;

const SHA = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i;
const RUN_ID = /^[0-9a-f-]{36}$/i;

/** A source as the page asked for it, or null when it isn't one: refs and ids go to git as given. */
export function parseDiffSource(value: unknown): DiffSource | null {
  const source = (value ?? {}) as Record<string, unknown>;
  if (source.kind === "uncommitted" || source.kind === "branch") return { kind: source.kind };
  if (source.kind === "run" && typeof source.runId === "string" && RUN_ID.test(source.runId)) return { kind: "run", runId: source.runId };
  if (source.kind === "commit" && typeof source.sha === "string" && SHA.test(source.sha)) return { kind: "commit", sha: source.sha.toLowerCase() };
  return null;
}

/** The base a branch is compared with, best first: the remote's default branch, then the usual names. */
export function baseCandidates(remoteHead: string | null, branch: string | null): string[] {
  const named = remoteHead?.trim().replace(/^refs\/remotes\//, "") || null;
  const candidates = [named, "origin/main", "origin/master", "main", "master"].filter((ref): ref is string => Boolean(ref));
  // A branch isn't its own base: on main, the branch's changes are what isn't committed.
  return [...new Set(candidates)].filter((ref) => ref !== branch && ref !== `origin/${branch}`);
}

/** The path a file's diff is about: its new path, or its old one when it was deleted. */
function patchPath(lines: string[]) {
  const next = lines.find((line) => line.startsWith("+++ "));
  if (next && next !== "+++ /dev/null") return next.slice(4).replace(/^b\//, "");
  const previous = lines.find((line) => line.startsWith("--- "));
  if (previous && previous !== "--- /dev/null") return previous.slice(4).replace(/^a\//, "");
  // No content lines (binary, or only its mode changed): the header names it twice, as a/ and b/.
  const header = lines[0]?.slice("diff --git a/".length) ?? "";
  return header.slice(0, Math.max(0, (header.length - 3) / 2)) || header;
}

function lineCounts(patch: string) {
  let additions = 0;
  let deletions = 0;
  for (const line of patch.split("\n")) {
    if (line.startsWith("+") && !line.startsWith("+++ ")) additions++;
    else if (line.startsWith("-") && !line.startsWith("--- ")) deletions++;
  }
  return { additions, deletions };
}

/** `git diff` output, one patch per file, in git's order. Longer than the limit, a patch is cut. */
export function splitDiff(text: string): { files: FilePatch[]; truncated: boolean } {
  const files: FilePatch[] = [];
  const chunks = text.split(/^(?=diff --git )/m).filter((chunk) => chunk.startsWith("diff --git "));
  for (const chunk of chunks.slice(0, FILE_LIMIT)) {
    const patch = chunk.replace(/\n$/, "");
    const path = patchPath(patch.split("\n", 6));
    files.push(patch.length > FILE_PATCH_LIMIT ? { path, patch: `…${patch.slice(-FILE_PATCH_LIMIT)}`, ...lineCounts(patch) } : { path, patch });
  }
  return { files, truncated: chunks.length > FILE_LIMIT };
}

/** `git log -z --format=%H%x00%s%x00%cI`: sha, subject and date for each commit. */
export function parseCommits(stdout: string): { commits: BranchCommit[]; truncated: boolean } {
  const fields = stdout.replace(/^\n/, "").split("\0");
  const commits: BranchCommit[] = [];
  for (let index = 0; index + 2 < fields.length; index += 3) {
    const sha = fields[index]!.trim();
    if (!SHA.test(sha)) break;
    commits.push({ sha, subject: fields[index + 1]!.slice(0, 200), committedAt: fields[index + 2]! });
  }
  return { commits: commits.slice(0, COMMIT_LIMIT), truncated: commits.length > COMMIT_LIMIT };
}
