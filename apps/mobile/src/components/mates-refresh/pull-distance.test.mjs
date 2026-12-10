import assert from "node:assert/strict";
import test from "node:test";
import { pullDistanceFromScroll } from "./pull-distance.ts";

test("pullDistanceFromScroll ignores resting offset under automatic inset", () => {
  const insetTop = 96;
  const restY = -insetTop;
  assert.equal(pullDistanceFromScroll(restY, insetTop), 0);
});

test("pullDistanceFromScroll grows when user overscrolls past rest", () => {
  const insetTop = 96;
  assert.equal(pullDistanceFromScroll(-insetTop - 40, insetTop), 40);
});

test("pullDistanceFromScroll is zero when scrolled down the list", () => {
  assert.equal(pullDistanceFromScroll(120, 96), 0);
});