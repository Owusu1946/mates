import assert from "node:assert/strict";
import { test } from "node:test";
import { isValidName } from "./LeaderSetup.logic.ts";

test("a name must have something in it and pass the rule", () => {
  assert.equal(isValidName("  "), false);
  assert.equal(isValidName("Kwame"), true);
  assert.equal(isValidName("Ama-Serwaa"), true);
  assert.equal(isValidName("<script>"), false);
});
