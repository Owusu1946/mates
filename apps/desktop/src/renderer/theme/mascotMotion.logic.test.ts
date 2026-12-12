import assert from "node:assert/strict";
import { test } from "node:test";
import { shouldAnimate } from "./mascotMotion.logic.ts";

const base = { state: "idle", size: 32, onScreen: true, pageVisible: true, reducedMotion: false, beat: false };

test("a face moves only on screen, in a visible window, with motion allowed", () => {
  assert.equal(shouldAnimate({ ...base, state: "thinking" }), true);
  assert.equal(shouldAnimate({ ...base, state: "thinking", onScreen: false }), false);
  assert.equal(shouldAnimate({ ...base, state: "thinking", pageVisible: false }), false);
  assert.equal(shouldAnimate({ ...base, state: "thinking", reducedMotion: true }), false);
  assert.equal(shouldAnimate({ ...base, state: "thinking", still: true }), false);
});
