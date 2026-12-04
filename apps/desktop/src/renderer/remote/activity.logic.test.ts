import assert from "node:assert/strict";
import { test } from "node:test";
import { activityStatus, mateForChat, mateIdOfChat, toActivity, type ApiFinding } from "./activity.logic.ts";

test("a run's status reads as the page's", () => {
  assert.equal(activityStatus("queued"), "working");
  assert.equal(activityStatus("running"), "working");
  assert.equal(activityStatus("waiting"), "needsYou");
  assert.equal(activityStatus("needs_input"), "needsYou");
  assert.equal(activityStatus("failed"), "failed");
  assert.equal(activityStatus("cancelled"), "failed");
  assert.equal(activityStatus("done"), "done");
});

test("the mate behind a chat: the sidebar's lead, else the chat id's mate, else your lead", () => {
  const chats = [{ id: "group_1", leadId: "m2" }];
  assert.equal(mateIdOfChat("mate_m3"), "m3");
  assert.equal(mateIdOfChat("chat_9"), null);
  assert.equal(mateForChat("group_1", chats, "lead"), "m2");
  assert.equal(mateForChat("mate_m3", chats, "lead"), "m3");
  assert.equal(mateForChat("chat_9", chats, "lead"), "lead");
  assert.equal(mateForChat(null, chats, null), null);
});

test("a finding becomes a row with its result, time and whether it's been read", () => {
  const finding: ApiFinding = { id: "d1", title: "Found 3 hostels", summary: "  ", readAt: null, createdAt: "2026-11-24T10:00:00.000Z", status: "waiting", chatId: "mate_m1" };
  const item = toActivity(finding, (chatId) => mateIdOfChat(chatId));
  assert.deepEqual(item, { id: "d1", mateId: "m1", chatId: "mate_m1", title: "Found 3 hostels", status: "needsYou", at: Date.parse("2026-11-24T10:00:00.000Z"), result: undefined, unread: true });
  assert.equal(toActivity({ ...finding, summary: "Bomso Heights", readAt: "2026-11-24T11:00:00.000Z" }, () => null).result, "Bomso Heights");
  assert.equal(toActivity({ ...finding, readAt: "2026-11-24T11:00:00.000Z" }, () => null).unread, false);
});
