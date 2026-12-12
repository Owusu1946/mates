import assert from "node:assert/strict";
import { test } from "node:test";
import { parseBadgeCount } from "./DesktopBadge.logic.ts";

test("only whole, non-negative counts are taken from the page", () => {
  assert.equal(parseBadgeCount(3), 3);
  assert.equal(parseBadgeCount(0), 0);
  for (const value of [-1, 1.5, "3", null, Number.NaN, 1e9]) assert.equal(parseBadgeCount(value), null);
});
