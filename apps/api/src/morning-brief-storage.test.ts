import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ selected: [] as unknown[], updated: [] as unknown[], writes: [] as Record<string, unknown>[] }));
vi.mock("./db/client.js", () => ({
  getDb: () => ({
    select: () => ({ from: () => ({ where: () => ({ limit: async () => db.selected }) }) }),
    update: () => ({ set: (values: Record<string, unknown>) => ({ where: () => ({ returning: async () => {
      db.writes.push(values);
      return db.updated;
    } }) }) }),
  }),
}));

import { markBriefLineNotUseful } from "./morning-brief.js";

beforeEach(() => { db.selected = []; db.updated = []; db.writes = []; });

describe("morning brief view and feedback storage", () => {
  it("rejects missing lines before touching preferences", async () => {
    db.selected = [{ lines: [{ id: "calendar:1", section: "calendar" }] }];
    expect(await markBriefLineNotUseful("user-a", "brief-a", "email:other")).toBe(false);
    expect(db.writes).toEqual([]);
    db.updated = [{ clerkUserId: "user-a" }];
    expect(await markBriefLineNotUseful("user-a", "brief-a", "calendar:1")).toBe(true);
    expect(db.writes).toHaveLength(1);
    expect(db.writes[0]).toHaveProperty("mutedSections");
  });
});
