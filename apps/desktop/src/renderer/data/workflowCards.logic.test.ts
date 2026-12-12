import assert from "node:assert/strict";
import { test } from "node:test";
import { toCard } from "./workflowCards.logic.ts";

const live = { stopped: false };
const card = (kind: string, extra: Record<string, unknown> = {}) => ({ kind, phase: "done", label: kind, ...extra }) as Parameters<typeof toCard>[0];

test("the run's progress, web search included, is an activity with its steps and times", () => {
  const activity = toCard(card("step", { phase: "running", label: "Reading 4 sources", activity: [{ label: 'Searching for "kumasi hostels"', state: "done" }, { label: "Reading 4 sources", state: "running" }], startedAt: "2026-11-26T10:00:00Z" }), live);
  assert.deepEqual(activity, { type: "activity", label: "Reading 4 sources", steps: [{ label: 'Searching for "kumasi hostels"', state: "done" }, { label: "Reading 4 sources", state: "running" }], startedAt: "2026-11-26T10:00:00Z", finishedAt: undefined, state: "running" });
  assert.equal(toCard(card("step", { activity: [{ label: "Done", state: "done" }], finishedAt: "x" }), live)!.type, "activity");
  const steps = [{ label: "Earlier lookup", state: "error" }, { label: "Request cancelled", state: "cancelled" }, { label: "Provider reported work", state: "observed" }, { label: "Need your approval", state: "waiting" }];
  const waiting = toCard(card("step", { phase: "waiting", activityStatus: "waiting", activity: steps }), live);
  assert.equal(waiting?.type === "activity" && waiting.state, "waiting");
  assert.deepEqual(waiting?.type === "activity" && waiting.steps, steps);
  const confirmed = toCard(card("step", { phase: "done", activityStatus: "completed", activity: steps }), { stopped: true });
  assert.equal(confirmed?.type === "activity" && confirmed.state, "completed");

});

test("activity waits for cancellation confirmation while other running cards read as stopped", () => {
  const stopped = toCard(card("step", { phase: "running", activity: [{ label: "Searching", state: "running" }] }), { stopped: true });
  assert.equal(stopped!.type === "activity" && stopped.state, "stopping");
  assert.equal(stopped!.type === "activity" && stopped.label, "step");
  const summary = toCard(card("browser", { phase: "running" }), { stopped: true });
  assert.deepEqual(summary!.type === "summary" && [summary.title, summary.state], ["Stopped", "error"]);
});

test("an approval: open while waiting, its fields and targets, Always only when offered, and what you chose", () => {
  const open = toCard(card("approval", { phase: "waiting", label: "Send the email to Ama", name: "Gmail", resumeRunId: "r1", approval: { category: "send", targets: ["ama@x.gh"], canAlways: true, more: ["Reply to Kofi"] }, approvalFields: [{ label: "Subject", value: "Thursday" }] }), live);
  assert.ok(open?.type === "approval");
  assert.equal(open.state, "open");
  assert.equal(open.canAlways, true);
  assert.equal(open.resumeRunId, "r1");
  assert.deepEqual(open.fields, [{ label: "Subject", text: "Thursday" }]);
  assert.deepEqual(open.targets, ["ama@x.gh", "Reply to Kofi"]);
  assert.equal(open.meta, "Gmail · ama@x.gh");
  const declined = toCard(card("approval", { approval: { category: "spend", targets: [], canAlways: false, choice: "decline" } }), live);
  assert.equal(declined?.type === "approval" && declined.state, "skipped");
  const always = toCard(card("approval", { approval: { category: "send", targets: [], canAlways: true, choice: "always" } }), live);
  assert.equal(always?.type === "approval" && always.state, "allowed");
});

test("a choice, a plan and a connection carry the run they resume", () => {
  const choice = toCard(card("choice", { phase: "waiting", resumeRunId: "r2", options: [{ id: "acc_1", label: "Work Gmail", toolkit: "gmail" }] }), live);
  assert.deepEqual(choice?.type === "choice" && [choice.state, choice.options[0]!.id, choice.resumeRunId], ["open", "acc_1", "r2"]);
  const plan = toCard(card("plan", { phase: "waiting", resumeRunId: "r3", plan: { summary: "3 things for Thursday", actions: [{ id: "a1", title: "Book the dentist", app: "googlecalendar", details: [{ label: "When", value: "Thu 10:00" }], status: "proposed" }] } }), live);
  assert.ok(plan?.type === "plan");
  assert.deepEqual([plan.state, plan.title, plan.actions[0]!.detail, plan.actions[0]!.selected, plan.resumeRunId], ["review", "3 things for Thursday", "Thu 10:00", true, "r3"]);
  const connect = toCard(card("connection", { phase: "waiting", toolkit: "gmail", name: "Gmail", detail: "To read your inbox", resumeRunId: "r4" }), live);
  assert.deepEqual(connect, { type: "connect", app: { slug: "gmail", name: "Gmail" }, reason: "To read your inbox", state: "needed", resumeRunId: "r4" });
});

test("a plan that ran shows each action's outcome; one with nothing done was declined", () => {
  const ran = toCard(card("plan", { plan: { summary: "x", actions: [{ id: "a", title: "A", details: [], status: "done", undo: { kind: "app", id: "u1" } }, { id: "b", title: "B", details: [], status: "skipped" }] } }), live);
  assert.ok(ran?.type === "plan");
  assert.equal(ran.state, "done");
  assert.deepEqual(ran.actions.map((action) => [action.status, action.selected]), [["done", true], ["skipped", false]]);
  assert.deepEqual(ran.actions[0]!.undo, { kind: "app", id: "u1" });
  const declined = toCard(card("plan", { plan: { summary: "x", actions: [{ id: "a", title: "A", details: [], status: "skipped" }] } }), live);
  assert.equal(declined?.type === "plan" && declined.state, "declined");
});

const esi = { id: "m1", name: "Esi", color: "violet", shape: "star", gradient: ["#a", "#b", "#c"] };
const kofi = { id: "m2", name: "Kofi", color: "green", gradient: ["#d", "#e", "#f"] };

test("a handoff keeps each mate's look, task, status and step; stopped work didn't finish", () => {
  const handoff = { from: kofi, round: 2, items: [{ mate: esi, task: "Draft the budget", status: "working", step: "Reading the sheet" }, { mate: kofi, task: "Review", status: "done" }] };
  assert.deepEqual(toCard(card("handoff", { handoff }), live), {
    type: "handoff",
    from: { id: "m2", name: "Kofi", gradient: ["#d", "#e", "#f"] },
    asked: false,
    round: 2,
    items: [
      { mate: { id: "m1", name: "Esi", gradient: ["#a", "#b", "#c"], shape: "star" }, task: "Draft the budget", status: "working", step: "Reading the sheet" },
      { mate: { id: "m2", name: "Kofi", gradient: ["#d", "#e", "#f"] }, task: "Review", status: "done" },
    ],
  });
  const stopped = toCard(card("handoff", { phase: "running", handoff }), { stopped: true });
  assert.deepEqual(stopped?.type === "handoff" && stopped.items.map((item) => item.status), ["failed", "done"]);
});

test("a deck shows its progress and slides; a stopped one reads stopped", () => {
  const deck = { deckId: "d1", title: "Q3 pitch", status: "writing", built: 3, total: 8, version: 1, slides: [{ id: "a", layout: "title", title: "Q3" }] };
  assert.deepEqual(toCard(card("deck", { deck }), live), { type: "deck", deckId: "d1", title: "Q3 pitch", status: "writing", built: 3, total: 8, slides: [{ id: "a", title: "Q3" }] });
  const stopped = toCard(card("deck", { phase: "running", deck }), { stopped: true });
  assert.equal(stopped?.type === "deck" && stopped.status, "cancelled");
});

test("a live page being written carries its draft; stopped, it reads as not made", () => {
  const writing = card("page", { phase: "running", page: { pageId: "", title: "Tips", status: "writing", format: "app", draftId: "run_call" } });
  assert.deepEqual(toCard(writing, live), { type: "appPage", pageId: "", title: "Tips", status: "writing", draftId: "run_call" });
  const cut = toCard(writing, { stopped: true });
  assert.equal(cut?.type === "appPage" && cut.status, "failed");
  const editing = card("page", { phase: "running", page: { pageId: "p1", title: "Tips", status: "editing", format: "app" } });
  const updating = toCard(editing, live);
  assert.equal(updating?.type === "appPage" && updating.status, "editing");
});

test("a task on the computer is its own card, following its last step; a stopped reply stops it", () => {
  const computer = { goalId: "g1", goal: "Find flights to Malé", status: "waiting", waitingFor: "approval", question: "Pay $12?", steps: [{ label: "Opening the site" }, { label: "Choosing a seat" }] };
  assert.deepEqual(toCard(card("computer", { phase: "waiting", computer }), live), { type: "computer", goalId: "g1", goal: "Find flights to Malé", status: "waiting", waitingFor: "approval", question: "Pay $12?", step: "Choosing a seat" });
  const running = toCard(card("computer", { phase: "running", computer: { ...computer, status: "running", waitingFor: undefined } }), { stopped: true });
  assert.equal(running?.type === "computer" && running.status, "cancelled");
  assert.equal(toCard(card("computer", { computer: { goal: "Old task", status: "done" } }), live)?.type, "summary");
});
