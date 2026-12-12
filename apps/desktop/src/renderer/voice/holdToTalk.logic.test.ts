import assert from "node:assert/strict";
import { test } from "node:test";
import { heardSoFar, MIN_HOLD_MS, releaseOutcome } from "./holdToTalk.logic.ts";

test("a tap isn't a hold", () => {
  assert.equal(releaseOutcome(MIN_HOLD_MS - 1), "tooShort");
  assert.equal(releaseOutcome(MIN_HOLD_MS), "send");
});

test("words appear at speaking pace, a beat after you start", () => {
  const line = "find me hostels near KNUST under four thousand";
  assert.equal(heardSoFar(line, 200), "");
  assert.equal(heardSoFar(line, 450), "find");
  assert.equal(heardSoFar(line, 1500), "find me hostels");
  assert.equal(heardSoFar(line, 60_000), line);
});
