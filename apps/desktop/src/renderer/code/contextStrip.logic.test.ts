import assert from "node:assert/strict";
import { test } from "node:test";
import { folderLabel, offersWorkspaceModes, permissionModeOf, shouldShowContextStrip, stripLabelsCompact } from "./contextStrip.logic.ts";

test("new work always shows the strip; a run shows it only with a branch or a place to name", () => {
  assert.equal(shouldShowContextStrip({ isNewRun: true, isGitRepo: false, place: "this PC" }), true);
  assert.equal(shouldShowContextStrip({ isNewRun: false, isGitRepo: false, place: "this PC" }), false);
  assert.equal(shouldShowContextStrip({ isNewRun: false, isGitRepo: true, place: "this PC" }), true);
  assert.equal(shouldShowContextStrip({ isNewRun: false, isGitRepo: false, place: "cloud" }), true);
});

test("workspace modes are offered only in a Git project that isn't scratch", () => {
  assert.equal(offersWorkspaceModes({ isScratchProject: false, isGitRepo: true }), true);
  assert.equal(offersWorkspaceModes({ isScratchProject: true, isGitRepo: true }), false);
  assert.equal(offersWorkspaceModes({ isScratchProject: false, isGitRepo: false }), false);
});

test("labels compact when they don't fit, and come back only with 16 px to spare", () => {
  assert.equal(stripLabelsCompact({ compact: false, neededWidth: 300, availableWidth: 299 }), true);
  assert.equal(stripLabelsCompact({ compact: true, neededWidth: 300, availableWidth: 310 }), true);
  assert.equal(stripLabelsCompact({ compact: true, neededWidth: 300, availableWidth: 316 }), false);
});

test("a permission mode is one of T3 Code's three, else full access; a folder shows its own name", () => {
  assert.equal(permissionModeOf("supervised"), "supervised");
  assert.equal(permissionModeOf("auto"), "full-access");
  assert.equal(folderLabel("C:\\Users\\HP\\Desktop\\asaselink\\"), "asaselink");
  assert.equal(folderLabel("/home/ama/bakery"), "bakery");
});
