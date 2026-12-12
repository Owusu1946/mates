import { mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { exec } from "./proc.ts";

/** A git command in `cwd`; throws with git's own words when it fails. */
export async function git(cwd: string, args: string[], env?: Record<string, string>, timeoutMs = 120_000) {
  const result = await exec("git", args, { cwd, env, timeoutMs });
  if (result.code !== 0) throw new Error(result.output.trim().split("\n").at(-1)?.slice(0, 300) || `git ${args[0]} failed`);
  return result.stdout.trim();
}

/** Whether a branch exists on the remote. */
export async function remoteHasBranch(repo: string, branch: string, env: Record<string, string>) {
  const out = await git(repo, ["ls-remote", "--heads", "origin", branch], env);
  return out.split("\n").some((line) => line.endsWith(`refs/heads/${branch}`));
}

/**
 * A worktree for one run, on the run's branch: continued from the remote when it exists there,
 * else new from the base. Your own checkout, its branch and its changes are never touched.
 */
export async function addWorktree(repo: string, folder: string, branch: string, base: string, env: Record<string, string>) {
  const onBranch = await remoteHasBranch(repo, branch, env);
  const from = onBranch ? branch : base;
  await git(repo, ["fetch", "--no-tags", "origin", `+refs/heads/${from}:refs/remotes/origin/${from}`, ...(onBranch ? [`+refs/heads/${base}:refs/remotes/origin/${base}`] : [])], env, 300_000);
  await git(repo, ["worktree", "add", "--force", "-B", branch, folder, `origin/${from}`]);
  return { onBranch, start: await git(folder, ["rev-parse", "HEAD"]) };
}

/**
 * Removes a run's worktree, and the run's local branch from your repo: the branch is pushed, so
 * nothing of the run is left in your checkout but its checkpoint refs.
 */
export async function removeWorktree(repo: string, folder: string, branch: string) {
  await git(repo, ["worktree", "remove", "--force", folder]).catch(() => undefined);
  // Git can deregister a worktree yet leave files a program held open (Windows); remove the rest.
  rmSync(folder, { recursive: true, force: true, maxRetries: 3 });
  await git(repo, ["worktree", "prune"]).catch(() => undefined);
  await git(repo, ["branch", "-D", branch]).catch(() => undefined);
}

/**
 * Saves the worktree as it is, untracked files included, as a hidden ref, without touching its
 * index or adding a commit to its branch (T3 Code's checkpoints: "hidden Git refs so workspace
 * snapshots never add commits to the user's branch"). A temporary index holds the snapshot.
 */
export async function checkpoint(folder: string, ref: string, author: { name: string; email: string }) {
  const scratch = mkdtempSync(join(tmpdir(), "mates-checkpoint-"));
  const env = {
    GIT_INDEX_FILE: join(scratch, "index"),
    GIT_AUTHOR_NAME: author.name,
    GIT_AUTHOR_EMAIL: author.email,
    GIT_COMMITTER_NAME: author.name,
    GIT_COMMITTER_EMAIL: author.email,
  };
  try {
    await git(folder, ["read-tree", "HEAD"], env);
    await git(folder, ["add", "-A"], env);
    const tree = await git(folder, ["write-tree"], env);
    const commit = await git(folder, ["commit-tree", tree, "-p", "HEAD", "-m", `Mates checkpoint ${ref}`], env);
    await git(folder, ["update-ref", ref, commit]);
    return commit;
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

/** The whole change since `start`, staged, as the diff guard reads it: each file's size and the patch. */
export async function stagedChange(folder: string, start: string, maxBytes = 2_000_000) {
  await git(folder, ["add", "-A"]);
  const names = (await git(folder, ["diff", "--cached", "--name-only", start])).split("\n").filter(Boolean);
  const files = names.map((path) => {
    try {
      return { path, bytes: statSync(join(folder, path)).size };
    } catch {
      return { path, bytes: 0 };
    }
  });
  const patch = (await git(folder, ["diff", "--cached", "--no-color", start])).slice(0, maxBytes);
  return { files, patch };
}
