import assert from "node:assert/strict";
import { test } from "node:test";
import type { CodeItem } from "@muse-clone/code-core";
import { liveRun, runStatusOf } from "./liveRun.logic.ts";

const at = (second: number) => `2026-12-09T10:00:${String(second).padStart(2, "0")}Z`;
const base = (id: string, turn: number, second: number, status: CodeItem["status"] = "completed") => ({ id, turn, status, title: null, startedAt: at(second), completedAt: status === "completed" || status === "failed" ? at(second + 1) : null });

const finished: CodeItem[] = [
  { ...base("u1", 1, 0), type: "user_message", text: "Add a hello file" },
  { ...base("r1", 1, 1), type: "reasoning", text: "I'll add it at the root." },
  { ...base("c1", 1, 2), type: "command_execution", input: "ls", output: "README.md\n", exitCode: 0 },
  { ...base("f1", 1, 4), type: "file_change", fileName: "hello.txt", diff: "--- /dev/null\n+++ b/hello.txt\n@@ -0,0 +1 @@\n+hi\n", additions: 1, deletions: 0 },
  { ...base("a1", 1, 6), type: "assistant_message", text: "Added hello.txt." },
  { ...base("u2", 2, 10), type: "user_message", text: "Now say bye" },
  { ...base("f2", 2, 11), type: "file_change", fileName: "hello.txt", additions: 1, deletions: 1 },
  { ...base("a2", 2, 13), type: "assistant_message", text: "Done." },
];

test("work between messages folds into one group, and each turn's changed files follow it", () => {
  const run = liveRun(finished, "done");
  assert.deepEqual(
    run.items.map((item) => item.type),
    ["message", "work", "message", "changes", "message", "work", "message", "changes"],
  );
  const work = run.items[1] as Extract<(typeof run.items)[number], { type: "work" }>;
  assert.deepEqual(work.steps.map((step) => [step.kind, step.label, step.target]), [["think", "Thought", undefined], ["command", "Ran", "ls"], ["edit", "Edited", "hello.txt"]]);
  assert.equal(work.steps[1]!.output, "README.md\n");
  assert.equal(work.durationMs, 4_000);
  assert.equal(run.live, null);
  // The diff panel keeps the latest change per file.
  assert.deepEqual(run.patches.map((patch) => [patch.path, patch.id]), [["hello.txt", "f2"]]);
});

test("while it works, the latest work is live with the step under way, and the turn isn't summed up yet", () => {
  const working: CodeItem[] = [...finished.slice(0, 3), { ...base("c2", 1, 5, "running"), type: "command_execution", input: "pnpm test" }];
  const run = liveRun(working, "coding");
  assert.deepEqual(run.items.map((item) => item.type), ["message"]);
  assert.deepEqual(run.live?.steps.map((step) => step.id), ["r1", "c1"]);
  assert.equal(run.live?.current?.id, "c2");
  assert.equal(run.live?.current?.label, "Running");
});

test("an approval waits on you only while the run is going, and shows how you answered", () => {
  const asking: CodeItem[] = [finished[0]!, { ...base("p1", 1, 2, "waiting"), type: "approval", kind: "command", patterns: ["git push"] }];
  const open = liveRun(asking, "coding");
  assert.equal(open.waitingOn, "p1");
  assert.deepEqual(open.items[1], { type: "approval", id: "p1", verb: "run", command: "git push", reason: "It needs your OK to run this command.", state: "open" });
  assert.equal(liveRun(asking, "failed").waitingOn, null);
  const answered: CodeItem[] = [{ ...base("p2", 1, 2), type: "approval", kind: "file-change", patterns: ["src/**"], decision: "decline" }];
  assert.equal((liveRun(answered, "done").items[0] as { state: string }).state, "denied");
});

test("a failed command, an error and an empty thought", () => {
  const run = liveRun(
    [
      { ...base("c1", 1, 0), type: "command_execution", input: "pnpm test", exitCode: 1 },
      { ...base("r1", 1, 1), type: "reasoning", text: "  " },
      { ...base("e1", 1, 2, "failed"), type: "error", message: "The coder stopped." },
    ],
    "failed",
  );
  const steps = (run.items[0] as { steps: { failed?: boolean; label: string }[] }).steps;
  assert.deepEqual(steps.map((step) => [step.label, step.failed]), [["Ran", true], ["The coder stopped.", true]]);
});

test("a run's dot: working, waiting on you, done, failed, or stopped", () => {
  assert.equal(runStatusOf("coding"), "working");
  assert.equal(runStatusOf("coding", true), "waiting");
  assert.equal(runStatusOf("done"), "done");
  assert.equal(runStatusOf("failed"), "failed");
  assert.equal(runStatusOf("cancelled"), "ready");
});
