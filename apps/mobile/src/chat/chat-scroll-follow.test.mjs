import assert from "node:assert/strict";
import test from "node:test";
import { AWAY_FROM_BOTTOM, shouldShowScrollToLatest } from "./chat-scroll-follow.ts";

test("scroll-to-latest button uses bottom distance only", () => {
  assert.equal(shouldShowScrollToLatest(AWAY_FROM_BOTTOM + 1), true);
  assert.equal(shouldShowScrollToLatest(AWAY_FROM_BOTTOM), false);
});
