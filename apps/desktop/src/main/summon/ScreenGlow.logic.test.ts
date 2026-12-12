import assert from "node:assert/strict";
import { test } from "node:test";
import { parseGlow } from "./ScreenGlow.logic.ts";

test("the bar's glow request is checked; a bad tint falls back, a name keeps only plain letters", () => {
  assert.deepEqual(parseGlow({ state: "armed", tint: "#2F7D4F", name: "Ama" }), { state: "armed", tint: "#2F7D4F", name: "Ama" });
  assert.deepEqual(parseGlow({ state: "off", tint: "red;}body{display:none" }), { state: "off", tint: "#0a84ff", name: "" });
  assert.equal(parseGlow({ state: "party" }), null);
  assert.equal(parseGlow({ state: "watching", tint: "#2F7D4F", name: "Ama" })?.state, "watching");
  assert.equal(parseGlow("armed"), null);
  assert.equal(parseGlow({ state: "armed", name: "<script>x</script>" })?.name, "scriptxscript");
});
