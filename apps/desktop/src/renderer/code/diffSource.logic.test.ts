import assert from "node:assert/strict";
import { test } from "node:test";
import { commitAge, emptyText, sourceFromValue, sourceLabel, sourceValue, toPatches, type DiffSource } from "./diffSource.logic.ts";

const commits = [{ sha: "a".repeat(40), subject: "Fix the header", committedAt: "2026-12-10T09:00:00Z" }];

test("each source is one picker value, and comes back from it", () => {
  const sources: DiffSource[] = [{ kind: "run" }, { kind: "uncommitted" }, { kind: "branch" }, { kind: "commit", sha: "a".repeat(40), subject: "Fix the header" }];
  for (const source of sources) assert.deepEqual(sourceFromValue(sourceValue(source), commits), source);
  assert.equal(sourceFromValue(`commit:${"b".repeat(40)}`, commits), null);
  assert.equal(sourceFromValue("everything", commits), null);
});

test("the picker names the branch a branch's changes are against", () => {
  assert.equal(sourceLabel({ kind: "branch" }, "main"), "Changes since main");
  assert.equal(sourceLabel({ kind: "branch" }, null), "This branch");
  assert.equal(sourceLabel({ kind: "commit", sha: "abcdef1234", subject: "" }, null), "Commit abcdef1");
  assert.equal(emptyText({ kind: "branch" }, "main"), "No changes since main.");
});

test("a file keeps one id per source, so switching sources redraws it", () => {
  const files = [{ path: "src/a.ts", patch: "diff --git a/src/a.ts b/src/a.ts" }];
  assert.equal(toPatches({ kind: "uncommitted" }, files)[0]!.id, "uncommitted:src/a.ts");
  assert.notEqual(toPatches({ kind: "branch" }, files)[0]!.id, toPatches({ kind: "uncommitted" }, files)[0]!.id);
});

test("a commit's age reads short", () => {
  const now = Date.parse("2026-12-10T12:00:00Z");
  assert.equal(commitAge("2026-12-10T11:59:50Z", now), "now");
  assert.equal(commitAge("2026-12-10T11:15:00Z", now), "45m");
  assert.equal(commitAge("2026-12-10T07:00:00Z", now), "5h");
  assert.equal(commitAge("2026-12-07T12:00:00Z", now), "3d");
  assert.equal(commitAge("not a date", now), "");
});
