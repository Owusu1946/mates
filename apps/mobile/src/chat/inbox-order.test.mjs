import assert from "node:assert/strict";
import { test } from "node:test";
import { sortInboxChats } from "./inbox-order.ts";

function chat(id, kind, overrides = {}) {
  return {
    id,
    title: id,
    kind,
    updatedAt: "2026-12-01T12:00:00.000Z",
    pinnedAt: null,
    mate: null,
    members: [],
    leaderMateId: null,
    preview: null,
    ...overrides,
  };
}

test("pinned mate chats stay above recent conversations in pin order", () => {
  const input = [
    chat("recent", "mate", { updatedAt: "2026-12-02T12:00:00.000Z" }),
    chat("pin-old", "mate", { pinnedAt: "2026-12-01T10:00:00.000Z" }),
    chat("group", "group", { preview: { from: "Kai", text: "Hi", at: "2026-12-02T11:00:00.000Z" } }),
    chat("pin-new", "mate", { pinnedAt: "2026-12-01T11:00:00.000Z" }),
  ];

  assert.deepEqual(sortInboxChats(input).map((item) => item.id), ["pin-old", "pin-new", "recent", "group"]);
  assert.deepEqual(input.map((item) => item.id), ["recent", "pin-old", "group", "pin-new"]);
});

test("groups with no message do not jump above chats with activity", () => {
  const input = [
    chat("empty-group", "group", { updatedAt: "2026-12-02T12:00:00.000Z" }),
    chat("active-mate", "mate", { preview: { from: "Mate", text: "Hi", at: "2026-12-01T12:00:00.000Z" } }),
  ];

  assert.deepEqual(sortInboxChats(input).map((item) => item.id), ["active-mate", "empty-group"]);
});
