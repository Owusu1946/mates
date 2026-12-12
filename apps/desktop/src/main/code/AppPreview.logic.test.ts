import assert from "node:assert/strict";
import { test } from "node:test";
import { mustFloat } from "./AppPreview.logic.ts";

test("the page floats before the mate acts when it isn't on screen", () => {
  assert.equal(mustFloat("pip", null), false);
  assert.equal(mustFloat("hidden", { visible: true, minimized: false }), true);
  assert.equal(mustFloat("panel", { visible: true, minimized: false }), false);
  assert.equal(mustFloat("panel", { visible: true, minimized: true }), true);
  assert.equal(mustFloat("panel", { visible: false, minimized: false }), true);
  assert.equal(mustFloat("panel", null), true);
});
