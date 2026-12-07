import assert from "node:assert/strict";
import { test } from "node:test";
import { NO_QUIET, quarterHours, quietOn, quietText, summarize, type MateNotificationSettings } from "./notifications.logic.ts";

const mate = (mateId: string, change: Partial<MateNotificationSettings> = {}): MateNotificationSettings => ({ mateId, mode: "normal", quietStart: "22:00", quietEnd: "07:00", timezone: "Africa/Accra", ...change });

test("times come every 15 minutes, and a saved time off the grid stays pickable", () => {
  const times = quarterHours().map((option) => option.value);
  assert.equal(times.length, 96);
  assert.deepEqual(times.slice(0, 3), ["00:00", "00:15", "00:30"]);
  assert.equal(times.at(-1), "23:45");
  const withOdd = quarterHours("22:10").map((option) => option.value);
  assert.equal(withOdd.length, 97);
  assert.equal(withOdd[withOdd.indexOf("22:00") + 1], "22:10");
  assert.equal(quarterHours("25:00").length, 96, "not a time: left out");
  assert.equal(quarterHours("07:00").length, 96);
});

test("all mates read as one set: the first mate's, and whether any differ", () => {
  assert.equal(summarize([]), null);
  assert.deepEqual(summarize([mate("a"), mate("b")]), { mode: "normal", quietStart: "22:00", quietEnd: "07:00", timezone: "Africa/Accra", differ: false });
  assert.equal(summarize([mate("a"), mate("b", { mode: "urgent_only" })])?.differ, true);
  assert.equal(summarize([mate("a"), mate("b", { quietEnd: "08:00" })])?.differ, true);
  assert.equal(summarize([mate("a"), mate("b", { timezone: "Europe/London" })])?.differ, false, "the timezone is the account's, not a mate's");
});

test("the same start and end means no quiet hours", () => {
  assert.equal(quietOn(NO_QUIET), false);
  assert.equal(quietOn({ quietStart: "22:00", quietEnd: "07:00" }), true);
  assert.equal(quietText(NO_QUIET), "Your mates can reach you at any hour.");
  assert.match(quietText({ quietStart: "22:00", quietEnd: "07:00" }), /From 22:00 to 07:00/);
});
