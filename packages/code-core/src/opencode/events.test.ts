import assert from "node:assert/strict";
import { test } from "vitest";
import { OpencodeItemMapper } from "./events.js";

const SESSION = "ses_1";
const ev = (type, properties) => ({ id: `evt_${type}_${Math.random()}`, type, properties });
const tool = (id, name, state) => ev("message.part.updated", { sessionID: SESSION, time: 0, part: { id, sessionID: SESSION, messageID: "msg_a", type: "tool", callID: "c1", tool: name, state } });

function mapper() {
  const m = new OpencodeItemMapper(SESSION);
  m.beginTurn();
  return m;
}

test("the user's own words are not a reply; the coder's are, and they grow with deltas", () => {
  const m = mapper();
  m.map(ev("message.updated", { sessionID: SESSION, info: { id: "msg_u", sessionID: SESSION, role: "user", time: { created: 1 } } }));
  const user = m.map(ev("message.part.updated", { sessionID: SESSION, time: 0, part: { id: "p0", sessionID: SESSION, messageID: "msg_u", type: "text", text: "add dark mode" } }));
  assert.deepEqual(user.items, []);

  m.map(ev("message.updated", { sessionID: SESSION, info: { id: "msg_a", sessionID: SESSION, role: "assistant", time: { created: 2 } } }));
  const first = m.map(ev("message.part.updated", { sessionID: SESSION, time: 0, part: { id: "p1", sessionID: SESSION, messageID: "msg_a", type: "text", text: "On it", time: { start: 1000 } } }));
  assert.equal(first.items[0].type, "assistant_message");
  assert.equal(first.items[0].status, "running");
  const more = m.map(ev("message.part.delta", { sessionID: SESSION, messageID: "msg_a", partID: "p1", field: "text", delta: ", adding a toggle." }));
  assert.equal(more.items[0].text, "On it, adding a toggle.");
  assert.equal(more.items[0].turn, 1);
});

test("a command that exits non-zero failed, even though opencode calls it completed", () => {
  const m = mapper();
  const { items } = m.map(tool("t1", "bash", { status: "completed", input: { command: "pnpm test" }, output: "1 failing", title: "Run tests", metadata: { exit: 1 }, time: { start: 1, end: 2 } }));
  assert.equal(items[0].type, "command_execution");
  assert.equal(items[0].status, "failed");
  assert.equal(items[0].input, "pnpm test");
  assert.equal(items[0].exitCode, 1);
});

test("a running command shows what it has printed so far", () => {
  const m = mapper();
  const started = m.map(tool("t9", "bash", { status: "running", input: { command: "npm install" }, metadata: { output: "" }, time: { start: 1 } }));
  assert.equal(started.items[0].output, "");
  const going = m.map(tool("t9", "bash", { status: "running", input: { command: "npm install" }, metadata: { output: "added 120 packages\n" }, time: { start: 1 } }));
  assert.equal(going.items[0].status, "running");
  assert.equal(going.items[0].output, "added 120 packages\n");
  // No exit code until it's done.
  assert.equal(going.items[0].exitCode, undefined);
});

test("an edit carries its diff and line counts", () => {
  const m = mapper();
  const diff = "--- a/x.ts\n+++ b/x.ts\n-old\n+new\n+more";
  const { items } = m.map(tool("t2", "edit", { status: "completed", input: { filePath: "src/x.ts" }, output: "", title: "src/x.ts", metadata: { diff }, time: { start: 1, end: 2 } }));
  assert.equal(items[0].type, "file_change");
  assert.equal(items[0].fileName, "src/x.ts");
  assert.equal(items[0].additions, 2);
  assert.equal(items[0].deletions, 1);
});

test("a new file counts every line as added; a pending command shows no input yet", () => {
  const m = mapper();
  const written = m.map(tool("t5", "write", { status: "completed", input: { filePath: "hello.txt", content: "hi\nthere\n" }, output: "", title: "hello.txt", metadata: {}, time: { start: 1, end: 2 } }));
  assert.equal(written.items[0].additions, 2);
  assert.equal(written.items[0].deletions, 0);
  // The new file is its own diff, so the diff view can show it.
  assert.equal(written.items[0].diff, "--- /dev/null\n+++ b/hello.txt\n@@ -0,0 +1,2 @@\n+hi\n+there\n");
  const pending = m.map(tool("t6", "bash", { status: "pending", input: {}, raw: "" }));
  assert.equal(pending.items[0].input, "");
});

test("a stopped tool reads as interrupted, not failed", () => {
  const m = mapper();
  const { items } = m.map(tool("t3", "bash", { status: "error", input: { command: "sleep 99" }, error: "Tool execution aborted", time: { start: 1, end: 2 } }));
  assert.equal(items[0].status, "interrupted");
});

test("an approval waits, and says what it's about", () => {
  const m = mapper();
  const { items } = m.map(ev("permission.asked", { id: "per_1", sessionID: SESSION, permission: "bash", patterns: ["rm -rf dist"], metadata: {}, always: [] }));
  assert.equal(items[0].type, "approval");
  assert.equal(items[0].status, "waiting");
  assert.equal(items[0].kind, "command");
  assert.deepEqual(items[0].patterns, ["rm -rf dist"]);
  const answered = m.map(ev("permission.replied", { sessionID: SESSION, requestID: "per_1", reply: "reject" }));
  assert.equal(answered.items[0].status, "completed");
  assert.equal(answered.items[0].decision, "decline");
});

test("idle ends the turn, Stop reads as interrupted, and a real error says why", () => {
  assert.deepEqual(mapper().map(ev("session.idle", { sessionID: SESSION })).settled, { status: "completed" });
  assert.deepEqual(mapper().map(ev("session.error", { sessionID: SESSION, error: { name: "MessageAbortedError", data: { message: "aborted" } } })).settled, { status: "interrupted" });
  const failed = mapper().map(ev("session.error", { sessionID: SESSION, error: { name: "APIError", data: { message: "Insufficient credits", isRetryable: false } } }));
  assert.equal(failed.settled.status, "failed");
  assert.equal(failed.settled.error, "Insufficient credits");
  assert.equal(failed.items[0].type, "error");
});

test("a Stop settles whatever the turn left running", () => {
  const m = mapper();
  m.map(tool("t7", "bash", { status: "running", input: { command: "sleep 30" }, title: "sleep", time: { start: 1 } }));
  const stopped = m.map(ev("session.error", { sessionID: SESSION, error: { name: "MessageAbortedError", data: { message: "aborted" } } }));
  assert.equal(stopped.settled.status, "interrupted");
  assert.deepEqual(stopped.items.map((item) => [item.id, item.status]), [["t7", "interrupted"]]);
  // Nothing is settled twice.
  assert.deepEqual(m.map(ev("session.idle", { sessionID: SESSION })).items, []);
});

test("other sessions' events are left out", () => {
  const m = mapper();
  assert.deepEqual(m.map(ev("session.idle", { sessionID: "ses_child" })), { items: [] });
  const child = ev("message.part.updated", { sessionID: "ses_child", time: 0, part: { id: "x", sessionID: "ses_child", messageID: "m", type: "tool", callID: "c", tool: "bash", state: { status: "pending", input: {}, raw: "" } } });
  assert.deepEqual(m.map(child).items, []);
});

test("retries are reported so the run can decide when to give up", () => {
  const { retry } = mapper().map(ev("session.status", { sessionID: SESSION, status: { type: "retry", attempt: 3, message: "Rate limited", next: 0 } }));
  assert.deepEqual(retry, { attempt: 3, message: "Rate limited" });
});

test("the card's line reads paths from the run's folder, in the cloud or on a Windows computer", async () => {
  const { activityFor } = await import("../activity.js");
  const base = { id: "t", turn: 1, title: null, startedAt: null, completedAt: null, status: "running" };
  assert.equal(activityFor({ ...base, type: "file_change", fileName: "/work/repo/src/a.ts" }), "Editing src/a.ts");
  assert.equal(activityFor({ ...base, type: "file_change", fileName: String.raw`C:\Users\Ama\worktrees\run1\src\a.ts` }, String.raw`C:\Users\Ama\worktrees\run1`), "Editing src/a.ts");
});

test("changed files are named within the run's folder, however Windows spells it", () => {
  const m = new OpencodeItemMapper(SESSION, ["C:\\Users\\HP\\Desktop\\portfolio"]);
  m.beginTurn();
  const inside = m.map(tool("t7", "write", { status: "completed", input: { filePath: "c:\\users\\hp\\desktop\\portfolio\\src\\hi.txt", content: "hi" }, output: "", title: "hi.txt", metadata: {}, time: { start: 1, end: 2 } }));
  assert.equal(inside.items[0].fileName, "src/hi.txt");
  const outside = m.map(tool("t8", "write", { status: "completed", input: { filePath: "D:\\elsewhere\\x.txt", content: "x" }, output: "", title: "x.txt", metadata: {}, time: { start: 1, end: 2 } }));
  assert.equal(outside.items[0].fileName, "D:\\elsewhere\\x.txt");
  const unix = new OpencodeItemMapper(SESSION, ["/work/project/"]);
  unix.beginTurn();
  assert.equal(unix.map(tool("t9", "edit", { status: "completed", input: { filePath: "/work/project/a/b.ts" }, output: "", title: "b.ts", metadata: {}, time: { start: 1, end: 2 } })).items[0].fileName, "a/b.ts");
});

test("a folder behind a mount is known by its real path too, as a cloud volume reports it", () => {
  const m = new OpencodeItemMapper(SESSION, ["/work/projects/hello-world", "/__modal/volumes/vo-2hnB/hello-world"]);
  m.beginTurn();
  const real = m.map(tool("t10", "edit", { status: "completed", input: { filePath: "/__modal/volumes/vo-2hnB/hello-world/src/App.tsx" }, output: "", title: "App.tsx", metadata: {}, time: { start: 1, end: 2 } }));
  assert.equal(real.items[0].fileName, "src/App.tsx");
  const mounted = m.map(tool("t11", "edit", { status: "completed", input: { filePath: "/work/projects/hello-world/index.html" }, output: "", title: "index.html", metadata: {}, time: { start: 1, end: 2 } }));
  assert.equal(mounted.items[0].fileName, "index.html");
});

