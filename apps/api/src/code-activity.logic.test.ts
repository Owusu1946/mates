import type { BuildActivityProps } from "@muse-clone/code-core/timeline";
import { describe, expect, it } from "vitest";
import { ACTIVITY_NAME, activityPayload, planPush, TEXT_EVERY_MS } from "./code-activity.logic.js";

const props = (values: Partial<BuildActivityProps>): BuildActivityProps => ({ runId: "r1", title: "Bakery", text: "Editing menu.tsx", tone: "working", from: 0, to: 1, value: 0.2, url: "mates://run/r1", ...values });

describe("when to push", () => {
  it("a new state goes at once, and one that needs a person lights the screen", () => {
    expect(planPush({ tone: null, text: null, at: null }, props({}), 0)).toMatchObject({ send: true, event: "update", priority: 5, alert: null });
    expect(planPush({ tone: "working", text: "x", at: 0 }, props({ tone: "waiting", text: "Needs your OK" }), 1_000)).toMatchObject({ send: true, priority: 10, alert: { body: "Your mate needs your OK to carry on." } });
  });

  it("finishing ends the activity, and a built app says to have a look", () => {
    const plan = planPush({ tone: "working", text: "x", at: 0 }, props({ tone: "done", text: "Ready. Have a look", url: "mates://app-view?projectId=p1" }), 1_000);
    expect(plan).toMatchObject({ send: true, event: "end", priority: 10, alert: { body: "It's ready. Have a look." } });
    expect(planPush({ tone: "working", text: "x", at: 0 }, props({ tone: "failed", text: "Couldn’t finish" }), 1_000)).toMatchObject({ event: "end", alert: null });
  });

  it("new words wait their turn, and the same words don't go again", () => {
    const last = { tone: "working", text: "Editing menu.tsx", at: 0 };
    expect(planPush(last, props({ text: "Running npm test" }), TEXT_EVERY_MS - 1)).toEqual({ send: false });
    expect(planPush(last, props({ text: "Running npm test" }), TEXT_EVERY_MS)).toMatchObject({ send: true, priority: 5 });
    expect(planPush(last, props({}), 10 * TEXT_EVERY_MS)).toEqual({ send: false });
  });
});

describe("the push's body", () => {
  it("names the activity and carries its props as a JSON string, as expo-widgets reads them", () => {
    const body = activityPayload(props({}), { send: true, event: "update", priority: 5, alert: null }, 1_700_000_000_500);
    expect(body.aps.timestamp).toBe(1_700_000_000);
    expect(body.aps["content-state"]).toEqual({ name: ACTIVITY_NAME, props: JSON.stringify(props({})) });
    expect(body.aps).not.toHaveProperty("dismissal-date");
  });

  it("an end is dismissed later for a finished build than a failed one", () => {
    const done = activityPayload(props({ tone: "done" }), { send: true, event: "end", priority: 10, alert: null }, 0);
    const failed = activityPayload(props({ tone: "failed" }), { send: true, event: "end", priority: 10, alert: null }, 0);
    expect(done.aps["dismissal-date"]).toBe(1800);
    expect(failed.aps["dismissal-date"]).toBe(600);
  });
});
