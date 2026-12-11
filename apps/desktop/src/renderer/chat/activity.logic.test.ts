import assert from "node:assert/strict";
import { test } from "node:test";
import { activityIcon, activitySummary, workedFor } from "./activity.logic.ts";

test("activity semantics come from structured operations, independently of the label", () => {
  assert.equal(activityIcon({ operation: { kind: "search", query: "kumasi hostels" } }), "search");
  assert.equal(activityIcon({ operation: { kind: "read", sourceCount: 4 } }), "eye");
  assert.equal(activityIcon({}), "wrench");
});

test("the summary counts structured search and read operations; legacy labels stay display-only", () => {
  assert.equal(activitySummary([
    { label: "Find hotels", state: "observed", operation: { kind: "search", query: "a" } },
    { label: "Review results", state: "observed", operation: { kind: "read", sourceCount: 4 } },
    { label: "Another query", state: "observed", operation: { kind: "search", query: "b" } },
    { label: "Review more", state: "done", operation: { kind: "read", sourceCount: 2 } },
  ]), "searched 2 times · read 6 sources");
  assert.equal(activitySummary([{ label: "Reading 99 sources", state: "done" }]), "");
});

test("how long it took, at least a second, and nothing without both times", () => {
  assert.equal(workedFor("2026-11-26T10:00:00Z", "2026-11-26T10:00:12Z"), "12s");
  assert.equal(workedFor("2026-11-26T10:00:00Z", "2026-11-26T10:00:00.200Z"), "1s");
  assert.equal(workedFor("2026-11-26T10:00:00Z", undefined), null);
});
