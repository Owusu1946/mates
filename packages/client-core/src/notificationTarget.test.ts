import assert from "node:assert/strict";
import { test } from "node:test";
import { notificationTarget } from "./notificationTarget.ts";

const RUN = "11111111-2222-4333-8444-555555555555";
const GOAL = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";

test("a morning brief comes first, with its chat", () => {
  assert.deepEqual(notificationTarget({ chatId: "mate_esi", chatKind: "mate", morningBriefId: RUN }), { kind: "morningBrief", id: RUN, chatId: "mate_esi" });
  // Not a uuid: it's an ordinary chat notice.
  assert.deepEqual(notificationTarget({ chatId: "mate_esi", morningBriefId: "x" }), { kind: "chat", chatId: "mate_esi" });
});

test("a reminder opens its https link, else its chat, else the app", () => {
  assert.deepEqual(notificationTarget({ reminderId: "r1", url: "https://example.com/a", chatId: "mate_esi" }), { kind: "reminder", url: "https://example.com/a" });
  assert.deepEqual(notificationTarget({ reminderId: "r1", url: "http://example.com", chatId: "mate_esi" }), { kind: "reminder", chatId: "mate_esi" });
  assert.deepEqual(notificationTarget({ reminderId: "r1" }), { kind: "reminder" });
});

test("a code run opens its chat with what to point at, else its link", () => {
  assert.deepEqual(notificationTarget({ codeRunId: "c", chatId: "mate_kofi", messageId: `code_${RUN}`, delegationId: RUN }), { kind: "codeRun", chatId: "mate_kofi", messageId: `code_${RUN}`, delegationId: RUN });
  assert.deepEqual(notificationTarget({ codeRunId: "c", url: "https://github.com/x/y/pull/1" }), { kind: "codeRun", url: "https://github.com/x/y/pull/1" });
  assert.deepEqual(notificationTarget({ codeRunId: "c" }), { kind: "codeRun" });
});

test("return trips keep only uuids, at most 20, and nothing when none are left", () => {
  assert.deepEqual(notificationTarget({ url: "/return-trips", returnTripIds: [RUN, "bad", 3, GOAL] }), { kind: "returnTrips", ids: [RUN, GOAL] });
  assert.equal((notificationTarget({ url: "/return-trips", returnTripIds: Array(30).fill(RUN) }) as { ids: string[] }).ids.length, 20);
  assert.deepEqual(notificationTarget({ url: "/return-trips", returnTripIds: ["bad"] }), { kind: "none" });
});

test("a screen of the app opens when there's no chat", () => {
  assert.deepEqual(notificationTarget({ url: "/friends" }), { kind: "appPath", path: "/friends" });
  assert.deepEqual(notificationTarget({ url: "/computer" }), { kind: "appPath", path: "/computer" });
  assert.deepEqual(notificationTarget({ url: `/page/${RUN}` }), { kind: "appPath", path: `/page/${RUN}` });
  assert.deepEqual(notificationTarget({ url: "/../etc" }), { kind: "none" });
  assert.deepEqual(notificationTarget({ url: "/friends", chatId: "mate_esi" }), { kind: "chat", chatId: "mate_esi" });
});

test("a chat keeps only well-formed message, run, goal and deck ids", () => {
  assert.deepEqual(notificationTarget({ chatId: "mate_esi", messageId: `computer_${GOAL}`, computerGoalId: GOAL, deckId: RUN }), { kind: "chat", chatId: "mate_esi", messageId: `computer_${GOAL}`, computerGoalId: GOAL, deckId: RUN });
  assert.deepEqual(notificationTarget({ chatId: "mate_esi", messageId: "<script>", computerGoalId: "x", deckId: 4 }), { kind: "chat", chatId: "mate_esi" });
  assert.deepEqual(notificationTarget({ chatId: "mate esi/../" }), { kind: "none" });
});

test("a run without a chat opens the feed; a bare https link opens the browser", () => {
  assert.deepEqual(notificationTarget({ delegationId: RUN, url: `mates://feed?runId=${RUN}` }), { kind: "feed", delegationId: RUN });
  assert.deepEqual(notificationTarget({ url: "https://example.com/x" }), { kind: "external", url: "https://example.com/x" });
  assert.deepEqual(notificationTarget({ url: "https://user:pw@example.com" }), { kind: "none" });
  assert.deepEqual(notificationTarget({ url: "javascript:alert(1)" }), { kind: "none" });
});

test("anything that isn't data goes nowhere", () => {
  for (const value of [null, undefined, "x", 3, [], {}]) assert.deepEqual(notificationTarget(value), { kind: "none" });
});
