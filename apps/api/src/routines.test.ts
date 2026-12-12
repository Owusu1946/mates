import { beforeEach, describe, expect, it, vi } from "vitest";

let chatRows: { kind: string }[] = [];
vi.mock("./db/client.js", () => ({
  getDb: () => ({ select: () => ({ from: () => ({ where: async () => chatRows }) }) }),
}));
vi.mock("./mates.js", async (original) => ({
  ...(await original<typeof import("./mates.js")>()),
  ensureDefaultMate: vi.fn(async () => ({ id: "lead-mate" })),
}));

const { routineChat } = await import("./scheduling.js");

describe("routines run with the mate who was asked", () => {
  beforeEach(() => {
    chatRows = [];
  });

  it("runs in the mate's own chat, or the group it was set up in", async () => {
    chatRows = [{ kind: "mate" }];
    expect(await routineChat("user_1", "mate_abc")).toBe("mate_abc");
    chatRows = [{ kind: "group" }];
    expect(await routineChat("user_1", "group_xyz")).toBe("group_xyz");
  });

  it("falls back to the lead mate's chat for older or deleted chats", async () => {
    chatRows = [{ kind: "legacy" }];
    expect(await routineChat("user_1", "chat_old")).toBe("mate_lead-mate");
    chatRows = [];
    expect(await routineChat("user_1", "mate_deleted")).toBe("mate_lead-mate");
    expect(await routineChat("user_1", null)).toBe("mate_lead-mate");
  });
});
