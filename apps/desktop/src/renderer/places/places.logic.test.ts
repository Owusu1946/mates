import assert from "node:assert/strict";
import { test } from "node:test";
import { checkInvite, groupActivity, nextRun } from "./places.logic.ts";

const now = new Date(2026, 10, 24, 10, 0).getTime();
const minutesAgo = (minutes: number) => now - minutes * 60_000;

test("activity sits under its day, newest first, and filters", () => {
  const items = [
    { id: "a", at: minutesAgo(30), status: "done" as const },
    { id: "b", at: minutesAgo(5), status: "needsYou" as const },
    { id: "c", at: minutesAgo(60 * 15), status: "done" as const },
  ];
  assert.deepEqual(groupActivity(items, "all", now).map((group) => [group.day, group.items.map((item) => item.id)]), [["Today", ["b", "a"]], ["Yesterday", ["c"]]]);
  assert.deepEqual(groupActivity(items, "needsYou", now).flatMap((group) => group.items.map((item) => item.id)), ["b"]);
  assert.deepEqual(groupActivity(items, "done", now).flatMap((group) => group.items.map((item) => item.id)), ["a", "c"]);
});

test("the next run is the next matching day and time, and none when off", () => {
  assert.equal(nextRun([2], "11:00", true, now), new Date(2026, 10, 24, 11, 0).getTime(), "later today");
  assert.equal(nextRun([2], "9:00", true, now), new Date(2026, 11, 1, 9, 0).getTime(), "next Tuesday");
  assert.equal(nextRun([6], "18:00", true, now), new Date(2026, 10, 28, 18, 0).getTime(), "Saturday");
  assert.equal(nextRun([2], "11:00", false, now), null);
});

test("an invite is checked here only for what the API needn't be asked", () => {
  assert.equal(checkInvite("nope", "ama@mates.app"), "invalid");
  assert.equal(checkInvite("AMA@mates.app", "ama@mates.app"), "yourself");
  assert.equal(checkInvite(" someone@new.com ", "ama@mates.app"), null);
  assert.equal(checkInvite("someone@new.com", ""), null);
});
