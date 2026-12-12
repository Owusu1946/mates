import assert from "node:assert/strict";
import { test } from "node:test";
import { sourceFromValue, sourceValue, toPatches, type DiffSource } from "./diffSource.logic.ts";

const commits = [{ sha: "a".repeat(40), subject: "Fix the header", committedAt: "2026-12-10T09:00:00Z" }];

test("each source is one picker value, and comes back from it", () => {
  const sources: DiffSource[] = [{ kind: "run" }, { kind: "uncommitted" }, { kind: "branch" }, { kind: "commit", sha: "a".repeat(40), subject: "Fix the header" }];
  for (const source of sources) assert.deepEqual(sourceFromValue(sourceValue(source), commits), source);
  assert.equal(sourceFromValue(`commit:${"b".repeat(40)}`, commits), null);
  assert.equal(sourceFromValue("everything", commits), null);
});

test("a file keeps one id per source, so switching sources redraws it", () => {
  const files = [{ path: "src/a.ts", patch: "diff --git a/src/a.ts b/src/a.ts" }];
  assert.equal(toPatches({ kind: "uncommitted" }, files)[0]!.id, "uncommitted:src/a.ts");
  assert.notEqual(toPatches({ kind: "branch" }, files)[0]!.id, toPatches({ kind: "uncommitted" }, files)[0]!.id);
});
