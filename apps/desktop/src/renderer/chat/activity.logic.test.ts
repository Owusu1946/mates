import assert from "node:assert/strict";
import { test } from "node:test";
import { workedFor } from "./activity.logic.ts";

test("how long it took, at least a second, and nothing without both times", () => {
  assert.equal(workedFor("2026-11-26T10:00:00Z", "2026-11-26T10:00:12Z"), "12s");
  assert.equal(workedFor("2026-11-26T10:00:00Z", "2026-11-26T10:00:00.200Z"), "1s");
  assert.equal(workedFor("2026-11-26T10:00:00Z", undefined), null);
});
