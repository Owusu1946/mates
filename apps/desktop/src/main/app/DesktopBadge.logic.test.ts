import assert from "node:assert/strict";
import { test } from "node:test";
import { dockBadge, overlayLabel, parseBadgeCount, redDot, shouldFlash, shownCount } from "./DesktopBadge.logic.ts";

test("only whole, non-negative counts are taken from the page", () => {
  assert.equal(parseBadgeCount(3), 3);
  assert.equal(parseBadgeCount(0), 0);
  for (const value of [-1, 1.5, "3", null, Number.NaN, 1e9]) assert.equal(parseBadgeCount(value), null);
});

test("the Dock shows nothing at zero and caps big counts", () => {
  assert.equal(dockBadge(0), "");
  assert.equal(dockBadge(4), "4");
  assert.equal(dockBadge(120), "99+");
});

test("with the badge off in Settings, the icon shows no count", () => {
  assert.equal(shownCount(4, true), 4);
  assert.equal(shownCount(4, false), 0);
});

test("the taskbar dot reads as how many need you", () => {
  assert.equal(overlayLabel(1), "1 needs you");
  assert.equal(overlayLabel(3), "3 need you");
});

test("the taskbar flashes only for more, while you're elsewhere", () => {
  assert.equal(shouldFlash(1, 2, false), true);
  assert.equal(shouldFlash(1, 2, true), false);
  assert.equal(shouldFlash(2, 1, false), false);
  assert.equal(shouldFlash(2, 2, false), false);
});

test("the dot is a round, red, see-through-cornered 16 px image", () => {
  const pixels = redDot(16);
  assert.equal(pixels.length, 16 * 16 * 4);
  // A corner is clear; the centre is opaque red (BGRA).
  assert.equal(pixels[3], 0);
  const centre = (8 * 16 + 8) * 4;
  assert.deepEqual([...pixels.subarray(centre, centre + 4)], [0x4d, 0x48, 0xe5, 255]);
});
