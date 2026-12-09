import assert from "node:assert/strict";
import { test } from "node:test";
import { fitPip, mustFloat, PIP, slotBounds } from "./AppPreview.logic.ts";

test("picture-in-picture keeps the page's shape at about the same area, and never gets too small", () => {
  const [width, height] = fitPip([PIP.width, PIP.height], 16 / 9);
  assert.ok(Math.abs(width / height - 16 / 9) < 0.01);
  assert.ok(Math.abs(width * height - PIP.width * PIP.height) / (PIP.width * PIP.height) < 0.01);
  const [smallWidth, smallHeight] = fitPip([100, 60], 3 / 2);
  assert.ok(smallWidth >= PIP.minWidth && smallHeight >= PIP.minHeight);
});

test("the page floats before the mate acts when it isn't on screen", () => {
  assert.equal(mustFloat("pip", null), false);
  assert.equal(mustFloat("hidden", { visible: true, minimized: false }), true);
  assert.equal(mustFloat("panel", { visible: true, minimized: false }), false);
  assert.equal(mustFloat("panel", { visible: true, minimized: true }), true);
  assert.equal(mustFloat("panel", { visible: false, minimized: false }), true);
  assert.equal(mustFloat("panel", null), true);
});

test("a panel slot from the page is whole pixels inside limits", () => {
  assert.deepEqual(slotBounds({ x: 10.4, y: -3, width: 400.6, height: "300" }), { x: 10, y: 0, width: 401, height: 300 });
  assert.deepEqual(slotBounds(null), { x: 0, y: 0, width: 0, height: 0 });
  assert.equal(slotBounds({ width: 1e9 }).width, 100_000);
});
