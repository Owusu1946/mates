import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ owned: true, changed: true, emit: vi.fn(), update: vi.fn() }));
vi.mock("./db/client.js", () => ({ getDb: () => ({
  select: () => ({ from: () => ({ where: async () => mocks.owned ? [{ id: "owned" }] : [] }) }),
  update: (...args: unknown[]) => { mocks.update(...args); return { set: () => ({ where: () => ({ returning: async () => mocks.changed ? [{ id: "owned" }] : [] }) }) }; },
}) }));
import { recordClientFirstText } from "./run-timings.js";
const id = "ae84bd4e-5e45-4d56-8959-078027252526";
beforeEach(() => { vi.restoreAllMocks(); mocks.owned = true; mocks.changed = true; mocks.update.mockClear(); vi.stubEnv("PERFORMANCE_LOGS", "1"); vi.spyOn(console, "info").mockImplementation(mocks.emit); mocks.emit.mockClear(); });
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });
describe("client first text observation", () => {
  it("logs only a newly stored observation, hashed and identified as client-reported", async () => {
    expect(await recordClientFirstText("user", id, 123)).toBe(true);
    expect(JSON.parse(String(mocks.emit.mock.calls[0]![0]))).toMatchObject({ stage: "client_first_text", layer: "client", durationMs: 123 });
    expect(JSON.stringify(mocks.emit.mock.calls)).not.toContain(id);
    mocks.changed = false; expect(await recordClientFirstText("user", id, 456)).toBe(true);
    expect(mocks.emit).toHaveBeenCalledTimes(1);
  });
  it("does not update or log unowned or invalid runs", async () => {
    expect(await recordClientFirstText("user", "invalid", 123)).toBe(false);
    mocks.owned = false; expect(await recordClientFirstText("user", id, 123)).toBe(false);
    expect(mocks.update).not.toHaveBeenCalled(); expect(mocks.emit).not.toHaveBeenCalled();
  });
  it("acknowledges the saved timing even when optional logging fails", async () => {
    vi.spyOn(console, "info").mockImplementation(() => { throw Error("sink"); });
    expect(await recordClientFirstText("user", id, 123)).toBe(true);
  });
});
