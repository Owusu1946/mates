import assert from "node:assert/strict";
import { test } from "node:test";
import { parsePicked } from "./AreaPicker.logic.ts";
import { cropOf, fillsDisplay, fitWithin, FULL_MAX_WIDTH, fullSize, parseFrontWindow, privateWindow, screenDetails } from "./ScreenContext.logic.ts";

test("the helper's answer becomes the front window, or nothing", () => {
  assert.deepEqual(parseFrontWindow('{"app":"Google Chrome","process":"chrome","handle":"197536","title":"Inbox - Gmail","x":10,"y":20,"width":800,"height":600}'), {
    app: "Google Chrome",
    process: "chrome",
    title: "Inbox - Gmail",
    bounds: { x: 10, y: 20, width: 800, height: 600 },
    handle: "197536",
  });
  // No friendly name: the process will do.
  assert.equal(parseFrontWindow('{"app":"","process":"Code","title":"","x":0,"y":0,"width":900,"height":700}')?.app, "Code");
  assert.equal(parseFrontWindow("{}"), null);
  assert.equal(parseFrontWindow('{"x":0,"y":0,"width":0,"height":10}'), null);
  assert.equal(parseFrontWindow("not json"), null);
  assert.equal(parseFrontWindow(null), null);
});

test("password managers and private windows are never looked at", () => {
  assert.equal(privateWindow({ app: "1Password", process: "1Password", title: "Vault" }), "1Password");
  assert.equal(privateWindow({ app: "", process: "Bitwarden", title: "" }), "Bitwarden");
  assert.equal(privateWindow({ app: "KeePassXC", process: "KeePassXC", title: "db.kdbx" }), "KeePass");
  assert.equal(privateWindow({ app: "Microsoft Edge", process: "msedge", title: "New tab - [InPrivate] - Microsoft Edge" }), "a private window");
  assert.equal(privateWindow({ app: "Firefox", process: "firefox", title: "Mozilla Firefox Private Browsing" }), "a private window");
  assert.equal(privateWindow({ app: "Google Chrome", process: "chrome", title: "Inbox - Gmail" }), null);
  // "Passwords" only as the whole app's name, not a page about them.
  assert.equal(privateWindow({ app: "Passwords", process: "Passwords", title: "" }), "Passwords");
  assert.equal(privateWindow({ app: "Google Chrome", process: "chrome", title: "Change your passwords" }), null);
});

test("a display is captured at its real pixels, up to the cap", () => {
  assert.deepEqual(fullSize({ width: 1512, height: 982 }, 2), { width: 3024, height: 1964 });
  assert.deepEqual(fullSize({ width: 2560, height: 1440 }, 2), { width: FULL_MAX_WIDTH, height: 2304 });
  assert.deepEqual(fullSize({ width: 800, height: 600 }, 0), { width: 800, height: 600 });
});

test("the window's place in the capture follows the display's scale and offset", () => {
  // A 1.5x display to the right of the main one.
  const display = { x: 1920, y: 0, width: 1707, height: 960 };
  const image = { width: 2560, height: 1440 };
  assert.deepEqual(cropOf({ x: 2020, y: 100, width: 800, height: 600 }, display, image), { x: 150, y: 150, width: 1200, height: 900 });
  // Hanging off the edge: only the part on this display.
  assert.deepEqual(cropOf({ x: 1820, y: -50, width: 400, height: 400 }, display, image), { x: 0, y: 0, width: 450, height: 525 });
  // On another display entirely, or a sliver: nothing to crop.
  assert.equal(cropOf({ x: 0, y: 0, width: 800, height: 600 }, display, image), null);
  assert.equal(cropOf({ x: 3600, y: 0, width: 400, height: 400 }, display, image), null);
  // A picked area may be small.
  assert.deepEqual(cropOf({ x: 1920, y: 0, width: 20, height: 20 }, display, image, 16), { x: 0, y: 0, width: 30, height: 30 });
});

test("pictures keep their shape within the size", () => {
  assert.deepEqual(fitWithin({ width: 3000, height: 1500 }, 2048), { width: 2048, height: 1024 });
  assert.deepEqual(fitWithin({ width: 1000, height: 3000 }, 2048), { width: 683, height: 2048 });
  assert.deepEqual(fitWithin({ width: 800, height: 600 }, 2048), { width: 800, height: 600 });
});

test("a maximised window is the whole screen", () => {
  const display = { x: 0, y: 0, width: 1920, height: 1080 };
  assert.equal(fillsDisplay({ x: 0, y: 0, width: 1920, height: 1040 }, display), true);
  assert.equal(fillsDisplay({ x: 200, y: 100, width: 1200, height: 800 }, display), false);
});

test("the details say what's in front, relative to its display", () => {
  const details = screenDetails({
    window: { app: "Figma", process: "Figma", title: "Onboarding", bounds: { x: 2020, y: 100, width: 800.4, height: 600 }, handle: "42" },
    display: { x: 1920, y: 0, width: 1707, height: 960 },
    scale: 1.5,
    images: [{ name: "Front window.jpg", shows: "the front window", width: 1200, height: 900 }],
    at: new Date("2026-12-02T10:00:00Z"),
  });
  assert.deepEqual(details, {
    app: "Figma",
    windowTitle: "Onboarding",
    window: { x: 100, y: 100, width: 800, height: 600 },
    display: { width: 1707, height: 960, scale: 1.5 },
    images: [{ name: "Front window.jpg", shows: "the front window", width: 1200, height: 900 }],
    capturedAt: "2026-12-02T10:00:00.000Z",
  });
  assert.equal(screenDetails({ window: null, display: { x: 0, y: 0, width: 100, height: 100 }, scale: 1, images: [], at: new Date(0) }).app, null);
});

test("a picked area is kept on the display, and a click isn't one", () => {
  const display = { width: 1440, height: 900 };
  assert.deepEqual(parsePicked({ x: 100, y: 50, width: 300, height: 200 }, display), { x: 100, y: 50, width: 300, height: 200 });
  assert.deepEqual(parsePicked({ x: 1300, y: 800, width: 300, height: 300 }, display), { x: 1300, y: 800, width: 140, height: 100 });
  assert.equal(parsePicked({ x: 10, y: 10, width: 4, height: 4 }, display), null);
  assert.equal(parsePicked(null, display), null);
  assert.equal(parsePicked({ x: "1", y: 0, width: 100, height: 100 }, display), null);
});

test("a look's fingerprint says whether the screen changed, ignoring small things", async () => {
  const { screenHash, screenChanged } = await import("./ScreenContext.logic.ts");
  // 9×8 BGRA: a bright left half, then the same with a dark window opened across it.
  const bitmap = (dark: (x: number, y: number) => boolean) => {
    const data = new Uint8Array(9 * 8 * 4);
    for (let y = 0; y < 8; y++) for (let x = 0; x < 9; x++) data.fill(dark(x, y) ? 20 : 220 - x * 20, (y * 9 + x) * 4, (y * 9 + x) * 4 + 3);
    return data;
  };
  const before = screenHash(bitmap(() => false));
  const nudged = screenHash(bitmap((x, y) => x === 8 && y === 0));
  const after = screenHash(bitmap((x) => x >= 2 && x <= 6));
  assert.equal(before.length, 64);
  assert.equal(screenChanged(before, nudged), false);
  assert.equal(screenChanged(before, after), true);
  assert.equal(screenChanged(null, after), null);
});
