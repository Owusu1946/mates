import assert from "node:assert/strict";
import { test } from "node:test";
import { compactCount, displayPatch, fileTree, patchFileStat, patchStat, totalStat } from "./diffStat.logic.ts";

test("a patch counts its added and removed lines, not its file headers", () => {
  const patch = "--- a/x.ts\n+++ b/x.ts\n@@ -1,2 +1,3 @@\n-old\n+new\n+more\n same\n";
  assert.deepEqual(patchStat("x.ts", patch), { path: "x.ts", additions: 2, deletions: 1 });
  assert.deepEqual(totalStat([{ path: "a", additions: 2, deletions: 1 }, { path: "b", additions: 3, deletions: 0 }]), { additions: 5, deletions: 1 });
});

test("counts shorten past a thousand", () => {
  assert.equal(compactCount(999), "999");
  assert.equal(compactCount(1200), "1.2k");
  assert.equal(compactCount(12_000), "12k");
  assert.equal(compactCount(1_500_000), "1.5m");
});

test("changed files become folders, with single-folder chains joined", () => {
  const tree = fileTree([
    { path: "apps/mobile/app/sign-in.tsx", additions: 4, deletions: 1 },
    { path: "apps/mobile/app/_layout.tsx", additions: 4, deletions: 0 },
    { path: "README.md", additions: 1, deletions: 0 },
  ]);
  assert.equal(tree.length, 2);
  const dir = tree[0]!;
  assert.equal(dir.kind, "dir");
  assert.equal(dir.name, "apps/mobile/app");
  assert.equal(dir.additions, 8);
  assert.deepEqual(dir.kind === "dir" && dir.children.map((child) => child.name), ["_layout.tsx", "sign-in.tsx"]);
  assert.equal(tree[1]!.name, "README.md");
});

test("a diff is drawn only when it's whole: not empty, not cut, with a hunk; bare hunks get their headers", () => {
  const whole = "--- a/x.ts\n+++ b/x.ts\n@@ -1 +1 @@\n-a\n+b\n";
  assert.equal(displayPatch("x.ts", whole), whole);
  assert.equal(displayPatch("x.ts", "@@ -1 +1 @@\n-a\n+b\n"), "--- a/x.ts\n+++ b/x.ts\n@@ -1 +1 @@\n-a\n+b\n");
  assert.equal(displayPatch("x.ts", ""), null);
  assert.equal(displayPatch("x.ts", "…\n+b\n@@ -9 +9 @@\n+c\n"), null);
  assert.equal(displayPatch("x.ts", "hello.txt was written"), null);
});

test("a cut diff counts by the coder's own numbers, not its partial lines", () => {
  assert.deepEqual(patchFileStat({ path: "x.ts", patch: "…\n+b\n", additions: 40, deletions: 2 }), { path: "x.ts", additions: 40, deletions: 2 });
  assert.deepEqual(patchFileStat({ path: "x.ts", patch: "", additions: 1 }), { path: "x.ts", additions: 1, deletions: 0 });
});
