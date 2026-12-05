import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ execute: vi.fn(), remind: vi.fn(), undo: vi.fn() }));
vi.mock("./integrations.js", () => ({ getComposio: () => ({ provider: { executeToolCall: mocks.execute } }) }));
vi.mock("./reminders.js", () => ({ createReminder: mocks.remind }));
vi.mock("./undo.js", () => ({ saveUndoWithExpiry: mocks.undo }));
import { executePlan, planCard, planSchema } from "./plans.js";

const plan = planSchema.parse({ summary: "Meeting and reminder", actions: [
  { id: "event", kind: "app", title: "Requested event", tool_slug: "GOOGLECALENDAR_CREATE_EVENT", arguments: { summary: "Requested event", start_datetime: "2030-12-06T09:00:00Z" }, details: [{ label: "When", value: "Model-proposed time" }] },
  { id: "reminder", kind: "reminder", title: "Requested reminder", remind_at: "2030-12-06T09:50:00Z", link_from: "event" },
] });
const run = (value = plan) => executePlan({ plan: value, approved: new Set(value.actions.map(a => a.id)), session: { sessionId: "local-session" } as never, userId: "local-user", chatId: null, timezone: "Africa/Accra", onProgress: () => {} });
beforeEach(() => { vi.clearAllMocks(); mocks.undo.mockResolvedValue({ id: "undo-id", expiresAt: "2030-12-07T10:00:00Z" }); });

describe("stored plan receipt execution with mocks", () => {
  it("uses returned event facts and the persisted reminder row", async () => {
    mocks.execute.mockResolvedValue(JSON.stringify({ successful: true, data: { results: [{ tool_slug: "GOOGLECALENDAR_CREATE_EVENT", response: { successful: true, data: { id: "event-id", summary: "Saved event", start: { dateTime: "2030-12-06T10:00:00Z", timeZone: "Africa/Accra" }, hangoutLink: "https://meet.google.com/local" } } }] } }));
    mocks.remind.mockResolvedValue({ id: "reminder-id", title: "Saved reminder", remindAt: new Date("2030-12-06T09:50:00Z"), status: "pending" });
    const results = await run();
    const card = planCard(plan, new Map([["googlecalendar", { name: "Google Calendar" }]]), results);
    expect(card.plan!.actions[0]).toMatchObject({ title: "Created “Saved event”", status: "done", verification: "confirmed", app: "Google Calendar", undo: { id: "undo-id" } });
    expect(card.plan!.actions[0]!.details.some(d => d.value === "Model-proposed time")).toBe(false);
    expect(card.plan!.actions[1]).toMatchObject({ title: "Saved reminder", undo: { kind: "reminder", id: "reminder-id" } });
    expect(mocks.execute).toHaveBeenCalledTimes(1);
    expect(mocks.remind.mock.calls[0]![2].link).toBe("https://meet.google.com/local");
  });
  it.each([{}, { successful: false }, { successful: true, data: { results: [{ response: { successful: false } }] } }])("does not mark an ambiguous/failed event complete or create its dependent reminder: %o", async output => {
    mocks.execute.mockResolvedValue(JSON.stringify(output));
    const results = await run();
    expect(results.map(r => r.status)).toEqual(["failed", "skipped"]);
    expect(results[0]?.receipt?.undo).toBeUndefined();
    expect(mocks.remind).not.toHaveBeenCalled();
    expect(mocks.undo).not.toHaveBeenCalled();
    expect(planCard(plan, new Map(), results).phase).toBe("error");
  });
  it("does not replay a timed-out write", async () => {
    mocks.execute.mockRejectedValue(new Error("timeout"));
    const results = await run();
    expect(mocks.execute).toHaveBeenCalledTimes(1);
    expect(results[0]?.receipt).toMatchObject({ status: "failed", verification: "unconfirmed" });
  });
  it("skips a reminder with an unknown dependency", async () => {
    const value = planSchema.parse({ summary: "x", actions: [{ id: "r", kind: "reminder", title: "Reminder", remind_at: "2030-12-06T09:00:00Z", link_from: "missing" }] });
    expect((await run(value))[0]?.status).toBe("skipped");
    expect(mocks.remind).not.toHaveBeenCalled();
  });
});
