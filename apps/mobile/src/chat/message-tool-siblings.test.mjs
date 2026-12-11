import assert from "node:assert/strict";
import test from "node:test";
import { appPageThreadMode, messageHasLookupItems } from "./message-tool-siblings.ts";

const results = (items, toolCallId = "a") => ({
  type: "tool-call",
  toolCallId,
  result: { kind: "results", items, lookupScopes: [{ outcome: "returned" }] },
});

const page = (toolCallId = "b") => ({
  type: "tool-call",
  toolCallId,
  result: { kind: "page", page: { format: "app", pageId: "p1", title: "Related Drive documents", status: "ready" } },
});

test("detects lookup items from a sibling tool call", () => {
  const parts = [results([{ sourceId: "1", title: "Hello" }]), page()];
  assert.equal(messageHasLookupItems(parts), true);
  assert.equal(messageHasLookupItems(parts, "b"), true);
  assert.equal(messageHasLookupItems(parts, "a"), false);
});

test("app page becomes a teaser when results already show rows", () => {
  const parts = [results([{ sourceId: "1", title: "Mail" }], "r"), page("p")];
  assert.equal(appPageThreadMode(parts, "p", parts[1].result), "teaser");
});

test("app page stays compact without sibling lookup rows", () => {
  const parts = [page()];
  assert.equal(appPageThreadMode(parts, "b", parts[0].result), "compact");
});