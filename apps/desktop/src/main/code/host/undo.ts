import { execFile } from "node:child_process";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { changedPaths, planUndo, undoResult, type UndoFile, type UndoResult } from "@muse-clone/code-core";
import { git } from "./git.ts";

/**
 * Undoes a finished run in a folder you added (docs/desktop/coding.md, PR 5c), from the checkpoints
 * the run took before and after itself (run.ts `runInFolder`). Files are written directly: your
 * index, branches and commits are never touched, and a file you've changed since is kept
 * (code-core `planUndo`).
 */

const checkpoint = (runId: string, which: "0" | "after") => `refs/mates/checkpoints/${runId}/${which}`;

/** A file's bytes at a revision, as your working copy would have them (line endings and all). */
function fileAt(folder: string, spec: string) {
  return new Promise<Buffer>((resolve, reject) =>
    execFile("git", ["cat-file", "--filters", spec], { cwd: folder, encoding: "buffer", maxBuffer: 64 * 1024 * 1024, windowsHide: true }, (error, stdout) => (error ? reject(error) : resolve(stdout))),
  );
}

const blobAt = (folder: string, ref: string, path: string) => git(folder, ["rev-parse", "--verify", "--quiet", `${ref}:${path}`]).catch(() => null);

export async function undoFolderRun(folder: string, runId: string): Promise<UndoResult> {
  const before = checkpoint(runId, "0");
  const after = checkpoint(runId, "after");
  // Only a run in a Git folder took checkpoints; without them there's nothing to go back to.
  const known = await Promise.all([before, after].map((ref) => git(folder, ["rev-parse", "--verify", "--quiet", ref]).then(Boolean, () => false)));
  if (!known.every(Boolean)) throw new Error("NOT_UNDOABLE");

  const paths = changedPaths(await git(folder, ["diff", "--name-only", "-z", "--no-renames", before, after]));
  const files: UndoFile[] = await Promise.all(
    paths.map(async (path) => ({
      path,
      before: await blobAt(folder, before, path),
      after: await blobAt(folder, after, path),
      current: existsSync(join(folder, path)) ? await git(folder, ["hash-object", "--", path]).catch(() => "unreadable") : null,
    })),
  );
  const steps = planUndo(files);
  for (const step of steps) {
    const target = join(folder, step.path);
    if (step.action === "delete") rmSync(target, { force: true });
    else if (step.action === "restore") {
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, await fileAt(folder, `${before}:${step.path}`));
    }
  }
  return undoResult(steps);
}
