import assert from "node:assert/strict";
import { test } from "node:test";
import type { CodeItem } from "@muse-clone/code-core";
import { runLine, shortDuration } from "./runLine.logic.ts";

const at = (second: number) => `2026-12-09T10:00:${String(second).padStart(2, "0")}Z`;
const base = (id: string, second: number, status: CodeItem["status"] = "completed") => ({ id, turn: 1, status, title: null, startedAt: at(second), completedAt: status === "completed" || status === "failed" ? at(second + 2) : null });

const edit: CodeItem = { ...base("f1", 4), type: "file_change", fileName: "hello-world.txt", diff: "--- /dev/null\n+++ b/hello-world.txt\n@@ -0,0 +1 @@\n+hi\n" };

test("while it works, the line says the step under way, or the run's stage before any", () => {
  assert.deepEqual(runLine([], "cloning", "portfolio", null).text, "Opening portfolio");
  assert.equal(runLine([{ ...base("c1", 0, "running"), type: "command_execution", input: "pnpm test" }], "coding", "portfolio", null).text, "Running pnpm test");
  const editing = runLine([{ ...base("f1", 0, "running"), type: "file_change", fileName: "src/pages/home.tsx" }], "coding", "portfolio", null);
  assert.deepEqual([editing.tone, editing.text], ["working", "Editing home.tsx"]);
});

test("waiting on you, it names what it wants to do", () => {
  const line = runLine([{ ...base("p1", 0, "waiting"), type: "approval", kind: "command", patterns: ["git push"] }], "coding", "portfolio", null);
  assert.deepEqual([line.tone, line.text, line.approval?.id], ["waiting", "wants to run git push", "p1"]);
});

test("done, it says what changed and how long it took, from the run itself", () => {
  const line = runLine([{ ...base("u1", 0), type: "user_message", text: "hi" }, edit], "done", "portfolio", null);
  assert.deepEqual([line.tone, line.text, line.seconds], ["done", "Changed 1 file in portfolio", 6]);
  assert.deepEqual(line.files, [{ path: "hello-world.txt", additions: 1, deletions: 0 }]);
  assert.equal(runLine([edit], "done", "Owusu1946/mates", 12).text, "Opened pull request #12");
  assert.equal(runLine([], "done", "portfolio", null).text, "Finished in portfolio");
});

test("stopped, or failed with the coder's own reason", () => {
  assert.equal(runLine([], "cancelled", "portfolio", null).tone, "stopped");
  const failed = runLine([{ ...base("e1", 0, "failed"), type: "error", message: "The coder stopped." }], "failed", "portfolio", null);
  assert.deepEqual([failed.tone, failed.text], ["failed", "Couldn’t finish: The coder stopped."]);
});

test("durations read short", () => {
  assert.deepEqual([shortDuration(30), shortDuration(125), shortDuration(120)], ["30s", "2m 5s", "2m"]);
});
