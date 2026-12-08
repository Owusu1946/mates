import assert from "node:assert/strict";
import { test } from "node:test";
import { deviceRows, type SignedInDevices } from "./devices.logic.ts";

const NOW = new Date("2026-12-06T12:00:00Z").getTime();
const devices: SignedInDevices = {
  phones: [{ id: "0123456789abcdef", timezone: "Africa/Accra", updatedAt: "2026-12-06T11:30:00Z" }],
  computers: [
    { id: "pc-other", name: "Studio", platform: "darwin", online: false, lastSeenAt: "2026-12-06T11:45:00Z" },
    { id: "pc-here", name: "Desk", platform: "win32", online: true, lastSeenAt: "2026-12-06T12:00:00Z" },
    { id: "pc-plain", name: null, platform: null, online: true, lastSeenAt: null },
  ],
};

test("this computer comes first, can't be removed from here, and phones come last", () => {
  const rows = deviceRows(devices, "pc-here", NOW);
  assert.deepEqual(rows.map((row) => row.key), ["computer:pc-here", "computer:pc-other", "computer:pc-plain", "phone:0123456789abcdef"]);
  assert.equal(rows[0]!.current, true);
  assert.match(rows[0]!.detail, /sign out below/);
  assert.equal(rows.filter((row) => row.current).length, 1);
});

test("computers read by name, platform and when they were last seen", () => {
  const rows = deviceRows(devices, null, NOW);
  assert.equal(rows.find((row) => row.id === "pc-other")?.detail, "Mac · Last seen 15 min ago");
  assert.equal(rows.find((row) => row.id === "pc-here")?.detail, "Windows · Online now");
  const plain = rows.find((row) => row.id === "pc-plain");
  assert.equal(plain?.name, "Computer");
  assert.equal(plain?.detail, "Online now");
});

test("a phone says it gets your notifications", () => {
  const phone = deviceRows(devices, null, NOW).at(-1);
  assert.equal(phone?.name, "Phone");
  assert.equal(phone?.detail, "Gets your notifications · updated 30 min ago");
});
