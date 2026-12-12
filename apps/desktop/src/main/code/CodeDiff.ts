import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { baseCandidates, COMMIT_LIMIT, parseCommits, splitDiff, type DiffSource } from "./CodeDiff.logic.ts";
import { git } from "./host/git.ts";

/**
 * A folder project's diff, read from its Git checkout (T3 Code's review diffs,
 * apps/server/src/vcs/GitVcsDriverCore.ts `getReviewDiffPreview`): your index, branches and files
 * are only read, never changed.
 */

/** Git's empty tree: the "before" of a repo with no commits, or of its first commit. */
const EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";

const hasRef = (folder: string, ref: string) => git(folder, ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`]).then(Boolean, () => false);

/**
 * The working tree as it is, new files included, as a tree: a scratch index holds it, so the
 * folder's own index stays as you left it (as run checkpoints do, host/git.ts `checkpoint`).
 */
async function workingTree(folder: string, head: boolean) {
  const scratch = mkdtempSync(join(tmpdir(), "mates-diff-"));
  const env = { GIT_INDEX_FILE: join(scratch, "index") };
  try {
    await git(folder, head ? ["read-tree", "HEAD"] : ["read-tree", "--empty"], env);
    await git(folder, ["add", "-A"], env);
    return await git(folder, ["write-tree"], env);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

/** The commit a branch left its base at, and that base's name; none when nothing fits. */
async function branchBase(folder: string) {
  const branch = await git(folder, ["symbolic-ref", "--quiet", "--short", "HEAD"]).catch(() => null);
  const remoteHead = await git(folder, ["symbolic-ref", "--quiet", "refs/remotes/origin/HEAD"]).catch(() => null);
  for (const ref of baseCandidates(remoteHead, branch)) {
    if (!(await hasRef(folder, ref))) continue;
    const mergeBase = await git(folder, ["merge-base", ref, "HEAD"]).catch(() => null);
    if (mergeBase) return { name: ref.replace(/^origin\//, ""), commit: mergeBase };
  }
  return null;
}

/** The two sides of a source: what it changed from, and what it changed to. */
async function sides(folder: string, source: DiffSource) {
  if (source.kind === "run") {
    const before = `refs/mates/checkpoints/${source.runId}/0`;
    const after = `refs/mates/checkpoints/${source.runId}/after`;
    // Only a finished run in a Git folder has both; the page shows what the coder reported instead.
    if (!(await hasRef(folder, before)) || !(await hasRef(folder, after))) throw new Error("NO_CHECKPOINTS");
    return { from: before, to: after, base: null };
  }
  if (source.kind === "commit") {
    if (!(await hasRef(folder, source.sha))) throw new Error("NO_COMMIT");
    const parent = (await hasRef(folder, `${source.sha}^`)) ? `${source.sha}^` : EMPTY_TREE;
    return { from: parent, to: source.sha, base: null };
  }
  const head = await hasRef(folder, "HEAD");
  const to = await workingTree(folder, head);
  if (!head) return { from: EMPTY_TREE, to, base: null };
  const base = source.kind === "branch" ? await branchBase(folder) : null;
  return { from: base?.commit ?? "HEAD", to, base: base?.name ?? null };
}

/** What changed for a source, file by file; `base` names the branch a branch's changes are against. */
export async function readDiff(folder: string, source: DiffSource) {
  const { from, to, base } = await sides(folder, source);
  const text = await git(folder, ["-c", "core.quotePath=false", "diff", "--no-color", "--no-ext-diff", "--no-renames", from, to]);
  return { ...splitDiff(text), base };
}

/** The commits on this branch since it left its base, newest first (a repo's last ones without one). */
export async function readCommits(folder: string) {
  if (!(await hasRef(folder, "HEAD"))) return { commits: [], truncated: false };
  const base = await branchBase(folder);
  const range = base ? [`${base.commit}..HEAD`] : ["HEAD"];
  const out = await git(folder, ["log", "-z", "--no-notes", "--no-show-signature", "--format=%H%x00%s%x00%cI", `--max-count=${COMMIT_LIMIT + 1}`, ...range]);
  return parseCommits(out);
}
