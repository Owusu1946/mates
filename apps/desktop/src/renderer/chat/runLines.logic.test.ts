import assert from "node:assert/strict";
import { test } from "node:test";
import { latestRunMessages } from "./runLines.logic.ts";

const run = (runId: string) => ({ type: "run" as const, runId, title: "t", project: "portfolio" });

test("a run's line belongs to the latest message about it", () => {
  const latest = latestRunMessages([
    { id: "m1", card: run("r1") },
    { id: "m2", cards: [{ type: "memory", text: "x", action: "saved" }] },
    { id: "m3", cards: [run("r2"), run("r1")] },
  ]);
  assert.deepEqual([...latest], [["r1", "m3"], ["r2", "m3"]]);
});
