import assert from "node:assert/strict";
import { test } from "node:test";
import { baseCandidates, COMMIT_LIMIT, FILE_PATCH_LIMIT, parseCommits, parseDiffSource, splitDiff } from "./CodeDiff.logic.ts";

const SHA = "a".repeat(40);

test("only real sources reach git: a run id, a full sha, or a named scope", () => {
  assert.deepEqual(parseDiffSource({ kind: "uncommitted" }), { kind: "uncommitted" });
  assert.deepEqual(parseDiffSource({ kind: "branch" }), { kind: "branch" });
  assert.deepEqual(parseDiffSource({ kind: "run", runId: "0b6c1a52-8a0e-4f43-9d0f-3c1f5b9a7e21" }), { kind: "run", runId: "0b6c1a52-8a0e-4f43-9d0f-3c1f5b9a7e21" });
  assert.deepEqual(parseDiffSource({ kind: "commit", sha: SHA.toUpperCase() }), { kind: "commit", sha: SHA });
  assert.equal(parseDiffSource({ kind: "commit", sha: "--output=x" }), null);
  assert.equal(parseDiffSource({ kind: "commit", sha: "HEAD~1" }), null);
  assert.equal(parseDiffSource({ kind: "run", runId: "../x" }), null);
  assert.equal(parseDiffSource(null), null);
});

test("a branch is compared with the remote's default branch first, and never with itself", () => {
  assert.deepEqual(baseCandidates("refs/remotes/origin/develop", "feat/x"), ["origin/develop", "origin/main", "origin/master", "main", "master"]);
  assert.deepEqual(baseCandidates(null, "main"), ["origin/master", "master"]);
  assert.deepEqual(baseCandidates("refs/remotes/origin/main\n", "main"), ["origin/master", "master"]);
});

test("a diff splits into one patch per file, named by its new path or, deleted, its old one", () => {
  const diff = [
    "diff --git a/src/app.ts b/src/app.ts",
    "index 1..2 100644",
    "--- a/src/app.ts",
    "+++ b/src/app.ts",
    "@@ -1 +1 @@",
    "-a",
    "+b",
    "diff --git a/old.txt b/old.txt",
    "deleted file mode 100644",
    "--- a/old.txt",
    "+++ /dev/null",
    "@@ -1 +0,0 @@",
    "-gone",
    "diff --git a/my logo.png b/my logo.png",
    "new file mode 100644",
    "Binary files /dev/null and b/my logo.png differ",
    "",
  ].join("\n");
  const { files, truncated } = splitDiff(diff);
  assert.equal(truncated, false);
  assert.deepEqual(files.map((file) => file.path), ["src/app.ts", "old.txt", "my logo.png"]);
  assert.ok(files[0]!.patch.startsWith("diff --git a/src/app.ts") && files[0]!.patch.endsWith("+b"));
  assert.equal(splitDiff("").files.length, 0);
});

test("a file's diff past the limit is cut, as the panel marks a cut diff", () => {
  const long = `diff --git a/big.txt b/big.txt\n--- a/big.txt\n+++ b/big.txt\n@@ -1 +1 @@\n${"+x\n".repeat(FILE_PATCH_LIMIT)}`;
  const [file] = splitDiff(long).files;
  assert.equal(file!.path, "big.txt");
  assert.ok(file!.patch.startsWith("…"));
  assert.equal(file!.additions, FILE_PATCH_LIMIT);
  assert.equal(file!.deletions, 0);
});

test("commits read from git log's null-separated fields, a page at a time", () => {
  const one = (n: number) => `${n.toString(16).padStart(40, "0")}\0Commit ${n}\0 2026-12-10T09:00:00Z\0`;
  const { commits, truncated } = parseCommits(one(1) + one(2));
  assert.deepEqual(commits.map((commit) => commit.subject), ["Commit 1", "Commit 2"]);
  assert.equal(truncated, false);
  const many = parseCommits(Array.from({ length: COMMIT_LIMIT + 1 }, (_, n) => one(n + 1)).join(""));
  assert.equal(many.commits.length, COMMIT_LIMIT);
  assert.equal(many.truncated, true);
  assert.deepEqual(parseCommits("").commits, []);
});
