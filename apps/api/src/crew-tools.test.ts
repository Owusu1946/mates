import { describe, expect, it } from "vitest";
import { cleanName, resolveNames, runCreateGroup, runCreateMate, sameRole } from "./crew-tools.js";

const crew = [
  { id: "lead", name: "Kwabena", role: "companion", isDefault: true },
  { id: "esi", name: "Esi", role: "money", isDefault: false },
  { id: "yaw", name: "Yaw", role: "custom", isDefault: false },
];
const leader = { id: "lead", name: "Kwabena", role: "companion", roleDescription: "", color: "amber", shape: null } as never;

describe("building the crew", () => {
  it("finds a specialist the user already has for a role, never for custom or companion", () => {
    expect(sameRole(crew, "money")?.name).toBe("Esi");
    expect(sameRole(crew, "health")).toBeUndefined();
    expect(sameRole(crew, "custom")).toBeUndefined();
    expect(sameRole(crew, "companion")).toBeUndefined();
  });

  it("resolves group members by name, ignoring case, and reports unknown names", () => {
    const { found, unknown } = resolveNames(crew, ["esi", " YAW ", "Ama"]);
    expect(found.map((m) => m.id)).toEqual(["esi", "yaw"]);
    expect(unknown).toEqual(["Ama"]);
  });

  it("keeps names to what the app allows", () => {
    expect(cleanName("Esi 💰 <CFO>")).toBe("Esi  CFO");
    expect(cleanName("x".repeat(40))).toHaveLength(24);
  });

  it("rejects malformed requests before touching storage", async () => {
    expect(await runCreateMate("user_1", { name: "Esi" })).toMatchObject({ ok: false });
    expect(await runCreateGroup("user_1", leader, { members: ["Esi"] })).toMatchObject({ ok: false });
  });
});
