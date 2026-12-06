import assert from "node:assert/strict";
import { test } from "node:test";
import { findOpenLink, openLink, parseOpenLink } from "./DesktopOpenLink.logic.ts";

const RUN = "11111111-2222-4333-8444-555555555555";
const GOAL = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";

test("a notice's link goes where clicking the notice does", () => {
  const data = { chatId: "mate_esi", chatKind: "mate", messageId: `computer_${GOAL}`, computerGoalId: GOAL, delegationId: RUN };
  const link = openLink(data);
  assert.match(link, /^mates:\/\/open\?/);
  assert.ok(!link.includes("chatKind"));
  assert.deepEqual(parseOpenLink(link), { kind: "chat", chatId: "mate_esi", messageId: `computer_${GOAL}`, delegationId: RUN, computerGoalId: GOAL });
});

test("briefs, screens, return trips and web links survive the trip", () => {
  assert.deepEqual(parseOpenLink(openLink({ chatId: "mate_esi", morningBriefId: RUN })), { kind: "morningBrief", id: RUN, chatId: "mate_esi" });
  assert.deepEqual(parseOpenLink(openLink({ url: "/friends" })), { kind: "appPath", path: "/friends" });
  assert.deepEqual(parseOpenLink(openLink({ url: "/return-trips", returnTripIds: [RUN, GOAL] })), { kind: "returnTrips", ids: [RUN, GOAL] });
  assert.deepEqual(parseOpenLink(openLink({ reminderId: "r", url: "https://example.com/a?b=c&d=e" })), { kind: "reminder", url: "https://example.com/a?b=c&d=e" });
  assert.equal(openLink({}), "mates://open");
  assert.deepEqual(parseOpenLink("mates://open"), { kind: "none" });
});

test("only mates://open is ours: pages, Clerk's return and other schemes aren't", () => {
  assert.equal(parseOpenLink("mates://app/"), null);
  assert.equal(parseOpenLink("mates://app/?__clerk_oauth_attempt=x"), null);
  assert.equal(parseOpenLink("mates://open/elsewhere?chat=mate_esi"), null);
  assert.equal(parseOpenLink("https://open?chat=mate_esi"), null);
  assert.equal(parseOpenLink("not a url"), null);
  // A link someone else wrote is checked like any notice.
  assert.deepEqual(parseOpenLink("mates://open?chat=../../x&url=javascript:alert(1)"), { kind: "none" });
});

test("the link is found among the arguments Mates was started with", () => {
  assert.equal(findOpenLink(["C:\\Mates\\Mates.exe", "--hidden"]), null);
  assert.equal(findOpenLink(["Mates.exe", "mates://app/?__clerk_oauth_attempt=1"]), null);
  assert.equal(findOpenLink(["electron.exe", "C:\\app", "mates://open?chat=mate_esi"]), "mates://open?chat=mate_esi");
});
