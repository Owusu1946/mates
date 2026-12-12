import assert from "node:assert/strict";
import { test } from "node:test";
import { toGrants, toPermissions, waitsOnYou, type ApiFriendActivity } from "./friends.logic.ts";

test("the API's permissions under the page's names, both ways", () => {
  assert.deepEqual(toGrants({ freeTimes: true, messages: false, answers: true }), { freeTime: true, updates: false, answers: true });
  assert.deepEqual(toPermissions({ updates: true }), { messages: true });
  assert.deepEqual(toPermissions({ freeTime: false, answers: true }), { freeTimes: false, answers: true });
});

const item = (change: Partial<ApiFriendActivity>): ApiFriendActivity => ({ id: "r1", direction: "received", kind: "ask", text: "When is Ama free?", status: "waiting", answer: null, sharedByYourMate: false, at: "2026-11-24T10:00:00.000Z", name: "Efua", ...change });

test("only their mate's open question waits on you", () => {
  assert.equal(waitsOnYou(item({})), true);
  assert.equal(waitsOnYou(item({ direction: "sent" })), false);
  assert.equal(waitsOnYou(item({ kind: "tell" })), false);
  assert.equal(waitsOnYou(item({ status: "answered" })), false);
});
