import assert from "node:assert/strict";
import { test } from "node:test";
import { nextMode } from "./notch.logic.ts";

test("hovering peeks, clicking or the shortcut opens, and it closes only when asked", () => {
  assert.equal(nextMode("rest", "hoverIn"), "peek");
  assert.equal(nextMode("peek", "hoverOut"), "rest");
  assert.equal(nextMode("rest", "click"), "open");
  assert.equal(nextMode("peek", "toggle"), "open");
  assert.equal(nextMode("open", "hoverOut"), "open", "moving the pointer away doesn't close it");
  assert.equal(nextMode("open", "click"), "open");
  assert.equal(nextMode("open", "toggle"), "rest");
  assert.equal(nextMode("open", "close"), "rest");
});
