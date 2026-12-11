import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ execute: vi.fn(), rows: vi.fn(), sets: [] as unknown[] }));
vi.mock("./db/client.js", () => ({ getDb: () => ({ update: () => ({ set: (value: unknown) => { mocks.sets.push(value); return { where: () => ({ returning: mocks.rows }) }; } }) }) }));
vi.mock("./integrations.js", () => ({ getComposio: () => ({ use: async () => ({}), provider: { executeToolCall: mocks.execute } }) }));
import { runUndo } from "./undo.js";
const id = "11111111-1111-4111-8111-111111111111";
beforeEach(() => { vi.clearAllMocks(); mocks.sets.length = 0; mocks.rows.mockResolvedValue([{ id, sessionId: "local-session", toolSlug: "GOOGLECALENDAR_DELETE_EVENT", arguments: { event_id: "event" } }]); });
describe("undo confirmation", () => {
  it("accepts only a confirmed inverse result", async () => {
    mocks.execute.mockResolvedValue(JSON.stringify({ successful: true, data: { results: [{ tool_slug: "GOOGLECALENDAR_DELETE_EVENT", response: { successful: true } }] } }));
    expect(await runUndo("local-user", id)).toBe("done");
  });
  it.each([{}, { successful: true, data: { results: [{ response: { successful: false } }] } }])("does not claim an unconfirmed or nested failed undo worked: %o", async output => {
    mocks.execute.mockResolvedValue(JSON.stringify(output));
    expect(await runUndo("local-user", id)).toBe("failed");
    expect(mocks.sets).toContainEqual({ status: "failed" });
    expect(mocks.execute).toHaveBeenCalledTimes(1);
  });
  it("does not execute an unclaimed, expired or already consumed inverse", async () => {
    mocks.rows.mockResolvedValue([]);
    expect(await runUndo("local-user", id)).toBe("not_found");
    expect(mocks.execute).not.toHaveBeenCalled();
  });
});
