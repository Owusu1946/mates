import assert from "node:assert/strict";
import { test } from "node:test";
import { grantAppName, grantTitle, grantUsed, grantVerb, type Grant } from "./permissions.logic.ts";

const grant = (change: Partial<Grant> = {}): Grant => ({ id: "g1", category: "send", toolkit: "gmail", target: "kwesi@example.com", createdAt: "2026-12-01T10:00:00Z", lastUsedAt: null, ...change });
const NOW = new Date("2026-12-06T12:00:00Z").getTime();

test("a grant reads as the phone says it", () => {
  assert.equal(grantVerb(grant()), "Send messages");
  assert.equal(grantVerb(grant({ category: "unknown" })), "Act");
  assert.equal(grantAppName("gmail"), "Gmail");
  assert.equal(grantAppName("gmail", "Gmail (Google)"), "Gmail (Google)");
  assert.equal(grantTitle(grant(), "Gmail"), "Send messages to kwesi@example.com in Gmail");
  assert.equal(grantTitle(grant({ category: "change", target: "" }), "Notion"), "Make changes in Notion");
});

test("when a grant was last used", () => {
  assert.equal(grantUsed(null, NOW), "Not used yet");
  assert.equal(grantUsed("2026-12-06T09:00:00Z", NOW), "Used today");
  assert.equal(grantUsed("2026-12-05T09:00:00Z", NOW), "Used yesterday");
  assert.equal(grantUsed("2026-11-30T09:00:00Z", NOW), "Used 6 days ago");
  assert.match(grantUsed("2026-10-01T09:00:00Z", NOW), /^Used /);
});
