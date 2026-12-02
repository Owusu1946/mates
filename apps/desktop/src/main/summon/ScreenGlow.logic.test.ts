import assert from "node:assert/strict";
import { test } from "node:test";
import { glowPage, parseGlow } from "./ScreenGlow.logic.ts";

test("the bar's glow request is checked; a bad tint falls back, a name keeps only plain letters", () => {
  assert.deepEqual(parseGlow({ state: "armed", tint: "#2F7D4F", name: "Ama" }), { state: "armed", tint: "#2F7D4F", name: "Ama" });
  assert.deepEqual(parseGlow({ state: "off", tint: "red;}body{display:none" }), { state: "off", tint: "#0a84ff", name: "" });
  assert.equal(parseGlow({ state: "party" }), null);
  assert.equal(parseGlow({ state: "watching", tint: "#2F7D4F", name: "Ama" })?.state, "watching");
  assert.equal(parseGlow("armed"), null);
  assert.equal(parseGlow({ state: "armed", name: "<script>x</script>" })?.name, "scriptxscript");
});

test("the glow page carries the tint and says whose eyes are on", () => {
  const page = glowPage("#2f7d4f", "Kofi", 10);
  assert.match(page, /--tint:#2f7d4f/);
  assert.match(page, /Kofi can see your screen/);
  assert.match(page, /prefers-reduced-motion/);
  assert.match(glowPage("#000000", "", 0), /Your mate can see your screen/);
});
