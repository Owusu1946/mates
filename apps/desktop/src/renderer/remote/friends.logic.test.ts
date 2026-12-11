import assert from "node:assert/strict";
import { test } from "node:test";
import { inviteCheck, toFriend, toGrants, toNote, toPermissions, waitsOnYou, type ApiFriendActivity } from "./friends.logic.ts";

test("the API's permissions under the page's names, both ways", () => {
  assert.deepEqual(toGrants({ freeTimes: true, messages: false, answers: true }), { freeTime: true, updates: false, answers: true });
  assert.deepEqual(toPermissions({ updates: true }), { messages: true });
  assert.deepEqual(toPermissions({ freeTime: false, answers: true }), { freeTimes: false, answers: true });
});

test("a friend keeps what you call them and their own name", () => {
  const friend = toFriend({ userId: "u1", name: "Uncle Kojo", ownName: "Kojo Asante", nickname: "Uncle Kojo", permissions: { freeTimes: false, messages: true, answers: false }, since: "2026-11-01T09:00:00.000Z" });
  assert.deepEqual(friend, { id: "u1", name: "Uncle Kojo", ownName: "Kojo Asante", nickname: "Uncle Kojo", since: Date.parse("2026-11-01T09:00:00.000Z"), grants: { freeTime: false, updates: true, answers: false } });
  assert.equal(toFriend({ userId: "u2", name: "Efua", ownName: "Efua", nickname: null, permissions: { freeTimes: true, messages: true, answers: true }, since: "2026-11-01T09:00:00.000Z" }).nickname, "");
});

const item = (change: Partial<ApiFriendActivity>): ApiFriendActivity => ({ id: "r1", direction: "received", kind: "ask", text: "When is Ama free?", status: "waiting", answer: null, sharedByYourMate: false, at: "2026-11-24T10:00:00.000Z", name: "Efua", ...change });

test("what passed between your mates, in the phone's words", () => {
  assert.deepEqual(toNote(item({})), { id: "r1", at: Date.parse("2026-11-24T10:00:00.000Z"), text: "Efua’s mate asked: When is Ama free?", detail: "Waiting for an answer", waiting: true });
  assert.equal(toNote(item({ status: "answered", answer: { text: "Thursday after 4pm", by: "mate" }, sharedByYourMate: true })).detail, "Your mate shared: Thursday after 4pm");
  assert.equal(toNote(item({ status: "answered", answer: { text: "Yes", by: "person" } })).detail, "You answered: Yes");
  assert.equal(toNote(item({ direction: "sent", status: "answered", answer: { text: "Sure", by: "mate" } })).text, "You asked: When is Ama free?");
  assert.equal(toNote(item({ direction: "sent", status: "answered", answer: { text: "Sure", by: "mate" } })).detail, "Efua’s mate said: Sure");
  assert.equal(toNote(item({ direction: "sent", kind: "tell", text: "Running late", status: "answered" })).text, "You told Efua: Running late");
  assert.equal(toNote(item({ direction: "sent", kind: "tell", status: "answered" })).detail, null);
  assert.equal(toNote(item({ kind: "find_time", status: "answered" })).detail, "Booked");
  assert.equal(toNote(item({ status: "expired" })).detail, "No answer");
});

test("only their mate's open question waits on you", () => {
  assert.equal(waitsOnYou(item({})), true);
  assert.equal(waitsOnYou(item({ direction: "sent" })), false);
  assert.equal(waitsOnYou(item({ kind: "tell" })), false);
  assert.equal(waitsOnYou(item({ status: "answered" })), false);
});

test("the API's answer to an email invite, as the page's message", () => {
  assert.equal(inviteCheck("sent"), "ok");
  assert.equal(inviteCheck("not_found"), "notOnMates");
  assert.equal(inviteCheck("already_friends"), "friends");
  assert.equal(inviteCheck("already_sent"), "asked");
  assert.equal(inviteCheck("self"), "yourself");
});
