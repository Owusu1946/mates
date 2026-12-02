import assert from "node:assert/strict";
import { test } from "node:test";
import { isBusy, needsYou, pollEvery, statusLine, youHaveTheMouse, type ComputerGoalView, type ComputerView } from "./computer.logic.ts";

const goal = (over: Partial<ComputerGoalView> = {}): ComputerGoalView => ({ id: "g1", goal: "Find flights", status: "running", waitingFor: null, question: null, mateId: "kofi", step: "Opening the site", chatId: "c1", ...over });
const view = (over: Partial<ComputerView> = {}): ComputerView => ({ state: "on", controller: "mate", liveUrl: "https://6080-sbx.e2b.app/vnc.html", error: null, since: "2026-12-02T10:00:00Z", setup: false, goal: null, ...over });

test("polls quickly while it changes or someone watches, slowly when off", () => {
  assert.equal(pollEvery(undefined, false), 300_000);
  assert.equal(pollEvery({ available: false }, true), 300_000);
  assert.equal(pollEvery({ available: true, ...view({ state: "starting" }) }, false), 2_000);
  assert.equal(pollEvery({ available: true, ...view({ goal: goal() }) }, false), 3_000);
  assert.equal(pollEvery({ available: true, ...view() }, true), 3_000);
  assert.equal(pollEvery({ available: true, ...view() }, false), 10_000);
  assert.equal(pollEvery({ available: true, ...view({ state: "off", liveUrl: null }) }, false), 30_000);
});

test("busy only while a task is running on it; it needs you only for an OK, a sign-in or an answer", () => {
  assert.equal(isBusy(view({ goal: goal() })), true);
  assert.equal(isBusy(view({ goal: goal({ status: "waiting", waitingFor: "approval" }) })), false);
  assert.equal(isBusy(null), false);
  assert.equal(needsYou(goal({ status: "waiting", waitingFor: "login" })), true);
  assert.equal(needsYou(goal({ status: "waiting", waitingFor: "user_control" })), false);
  assert.equal(youHaveTheMouse(view({ controller: "user" })), true);
  assert.equal(youHaveTheMouse(view({ state: "off", controller: "user" })), false);
});

test("the status line says who's using it, or what it needs", () => {
  assert.deepEqual(statusLine(null, null), { text: "Off", tone: "off" });
  assert.equal(statusLine(view({ state: "starting", setup: true }), null).text, "Setting up");
  assert.equal(statusLine(view({ controller: "user" }), "Kofi").text, "You have the mouse");
  assert.equal(statusLine(view({ goal: goal({ status: "waiting", waitingFor: "approval" }) }), "Kofi").text, "Kofi needs you");
  assert.equal(statusLine(view({ goal: goal() }), "Kofi").text, "Kofi is using it");
  assert.equal(statusLine(view(), null).text, "On");
});

test("the boot step never fails, even with this PC's clock behind the server's", async () => {
  const { bootStep } = await import("./computer.logic.ts");
  assert.equal(bootStep(-2_000), "Waking your computer");
  assert.equal(bootStep(0), "Waking your computer");
  assert.equal(bootStep(4_000), "Powering on");
  assert.equal(bootStep(60_000), "Almost there");
});
