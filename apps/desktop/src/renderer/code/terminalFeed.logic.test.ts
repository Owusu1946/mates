import assert from "node:assert/strict";
import { test } from "node:test";
import { commandText, feedWrites, outputDelta, SKIPPED } from "./terminalFeed.logic.ts";

test("output that grows writes only what's new", () => {
  assert.equal(outputDelta("", "added 1"), "added 1");
  assert.equal(outputDelta("added 1", "added 1\nadded 2"), "\nadded 2");
  assert.equal(outputDelta("same", "same"), "");
});

test("a rolling tail that dropped its start still writes only what's new", () => {
  // The tail kept "line 2…line 4" and added "line 5".
  assert.equal(outputDelta("line 1\nline 2\nline 3\nline 4\n", "line 2\nline 3\nline 4\nline 5\n"), "line 5\n");
});

test("a tail that jumped past everything we had says output was skipped", () => {
  assert.equal(outputDelta("old old old", "brand new"), `${SKIPPED}brand new`);
});

test("commands are written in order, and a running one grows in place", () => {
  const first = feedWrites(new Map(), [
    { id: "c1", text: commandText("ls", "README.md\n", true) },
    { id: "c2", text: commandText("npm install", "", false) },
  ]);
  assert.deepEqual(first.writes, ["\x1b[2m$ ls\x1b[0m\r\nREADME.md\r\n\r\n", "\x1b[2m$ npm install\x1b[0m\r\n"]);
  const later = feedWrites(first.next, [
    { id: "c1", text: commandText("ls", "README.md\n", true) },
    { id: "c2", text: commandText("npm install", "added 120 packages\n", true) },
  ]);
  assert.deepEqual(later.writes, ["added 120 packages\r\n\r\n"]);
});

test("a finished command ends its line once, however its output ends", () => {
  assert.equal(commandText("true", "", true), "\x1b[2m$ true\x1b[0m\r\n\r\n");
  assert.equal(commandText("echo hi", "hi", true), "\x1b[2m$ echo hi\x1b[0m\r\nhi\r\n\r\n");
});
