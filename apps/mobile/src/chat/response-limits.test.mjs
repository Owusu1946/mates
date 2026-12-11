import assert from "node:assert/strict";
import test from "node:test";
import { MAX_FOLLOW_UPS, MAX_PREVIEW_ITEMS } from "./response-limits.ts";

test("response peek and follow-up caps stay small", () => {
  assert.equal(MAX_PREVIEW_ITEMS, 2);
  assert.equal(MAX_FOLLOW_UPS, 2);
});