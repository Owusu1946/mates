import assert from "node:assert/strict";
import { test } from "node:test";
import { answerCall, parseServerFrame, type Handler } from "./DeviceLink.logic.ts";
import {
  backgroundUnavailable,
  centre,
  toScreenPoint,
  driverMessage,
  geometry,
  keyName,
  listedWindows,
  mapRole,
  MAX_LONG_EDGE,
  pickWindow,
  readClick,
  readHotkey,
  readPress,
  readSessionStart,
  readState,
  readType,
  refuseScreen,
  sessionName,
  toDriverPoint,
  toElements,
  type PcWindow,
} from "./PcDesktop.logic.ts";

const win = (over: Partial<PcWindow>): PcWindow => ({ id: "100", pid: 10, app: "notepad.exe", title: "Notes", bounds: { x: 0, y: 0, width: 800, height: 600 }, onScreen: true, minimized: false, z: 1, ...over });

test("screen methods need Windows and the user's screen grant; info and ping never do", () => {
  assert.equal(refuseScreen("state", { supported: false, granted: true }), "PC_UNSUPPORTED");
  assert.equal(refuseScreen("click", { supported: true, granted: false }), "SCREEN_NOT_ALLOWED");
  assert.equal(refuseScreen("type", { supported: true, granted: true }), null);
  assert.equal(refuseScreen("info", { supported: false, granted: false }), null);
  assert.equal(refuseScreen("ping", { supported: false, granted: false }), null);
});

test("answerCall refuses through the guard after unknown and paused, and there is no exec", async () => {
  const handlers = new Map<string, Handler>([["state", () => "shot"], ["info", () => "pc"]]);
  const guard = (method: string) => refuseScreen(method, { supported: true, granted: false });
  assert.deepEqual(await answerCall({ id: "1", method: "state", params: {} }, handlers, false, 1_000, guard), { type: "result", id: "1", ok: false, error: "SCREEN_NOT_ALLOWED" });
  assert.deepEqual(await answerCall({ id: "2", method: "state", params: {} }, handlers, true, 1_000, guard), { type: "result", id: "2", ok: false, error: "PC_PAUSED" });
  assert.deepEqual(await answerCall({ id: "3", method: "exec", params: {} }, handlers, false, 1_000, guard), { type: "result", id: "3", ok: false, error: "UNKNOWN_METHOD" });
  assert.deepEqual(await answerCall({ id: "4", method: "info", params: {} }, handlers, false, 1_000, guard), { type: "result", id: "4", ok: true, result: "pc" });
});

test("the API's changed grants arrive as their own frame", () => {
  assert.deepEqual(parseServerFrame(JSON.stringify({ type: "grants", grants: { screen: true, chrome: "yes" } })), { type: "grants", grants: { screen: true } });
});

test("a session is named after the mate, cleaned and short", () => {
  assert.equal(sessionName("Kofi"), "Kofi · Mates");
  assert.equal(sessionName("  Ama\n\u0007 Serwaa "), "Ama Serwaa · Mates");
  assert.equal(sessionName(""), "Your mate · Mates");
  assert.equal(sessionName("x".repeat(100)).length, 40 + " · Mates".length);
  assert.deepEqual(readSessionStart({ goalId: "g1", mateName: "Kofi", color: "#ff8800" }), { goalId: "g1", mateName: "Kofi · Mates", color: "#ff8800" });
  assert.deepEqual(readSessionStart({ goalId: "g1", mateName: "Kofi", color: "red; x" }), { goalId: "g1", mateName: "Kofi · Mates" });
});

test("params are checked before anything reaches the driver", () => {
  assert.throws(() => readClick({ goalId: "g1" }), /BAD_PARAMS/);
  assert.deepEqual(readClick({ goalId: "g1", element: "s0000002a:3" }), { goalId: "g1", button: "left", double: false, element: "s0000002a:3" });
  assert.deepEqual(readClick({ goalId: "g1", x: 10, y: 20, button: "right", double: true }), { goalId: "g1", button: "right", double: true, x: 10, y: 20 });
  assert.deepEqual(readState({ goalId: "g1", window: 65_812 }), { goalId: "g1", window: "65812" });
  assert.throws(() => readState({ goalId: "g1", window: "abc" }), /BAD_PARAMS/);
  assert.throws(() => readType({ goalId: "g1", text: "x".repeat(4_001) }), /BAD_PARAMS/);
});

test("keys and hotkeys are named the way the driver knows them", () => {
  assert.equal(keyName("Enter"), "return");
  assert.equal(keyName("esc"), "escape");
  assert.equal(keyName("PageDown"), "pagedown");
  assert.equal(keyName("F5"), "f5");
  assert.equal(keyName("launch-missiles"), null);
  assert.deepEqual(readPress({ goalId: "g", key: "tab", modifiers: ["Shift", "shift"] }), { goalId: "g", key: "tab", modifiers: ["shift"] });
  assert.deepEqual(readHotkey({ goalId: "g", keys: "ctrl+shift+t" }), { goalId: "g", keys: ["ctrl", "shift", "t"] });
  assert.deepEqual(readHotkey({ goalId: "g", keys: ["cmd", "l"] }), { goalId: "g", keys: ["win", "l"] });
  assert.throws(() => readHotkey({ goalId: "g", keys: "c" }), /BAD_PARAMS/);
});

test("the mate works in the frontmost window of the user's, never ours", () => {
  const own = new Set([1]);
  const windows = [
    win({ id: "1", pid: 1, title: "Mates", z: 9 }),
    win({ id: "2", pid: 20, title: "Hidden", z: 8, minimized: true }),
    win({ id: "3", pid: 30, title: "Overlay", z: 7, kind: "window_sharing_indicator" }),
    win({ id: "4", pid: 40, title: "Chrome", z: 5 }),
    win({ id: "5", pid: 50, title: "Notepad", z: 3 }),
  ];
  assert.equal(pickWindow(windows, own)?.id, "4");
  assert.equal(pickWindow([win({ pid: 1 })], own), null);
  assert.deepEqual(listedWindows(windows, own).map((w) => w.id), ["2", "4", "5"]);
});

test("a big window's screenshot is scaled to 1366 on the long edge, and points map back", () => {
  const map = geometry({ x: 100, y: 50, width: 2732, height: 1536 }, { width: 2732, height: 1536 });
  assert.equal(map.width, MAX_LONG_EDGE);
  assert.equal(map.height, 768);
  assert.equal(map.shrink, 0.5);
  assert.equal(map.scale, 0.5);
  assert.deepEqual(map.origin, { x: 100, y: 50 });
  assert.deepEqual(toDriverPoint(683, 384, map.shrink), { x: 1366, y: 768 });
  // Already small enough (the driver scaled it): nothing more, and the driver's pixels are ours.
  const small = geometry({ x: 0, y: 0, width: 2000, height: 1000 }, { width: 1366, height: 683 });
  assert.equal(small.shrink, 1);
  assert.equal(small.scale, 0.683);
  assert.deepEqual(toDriverPoint(10, 20, small.shrink), { x: 10, y: 20 });
});

test("UIA roles map to the agent's words; layout is dropped", () => {
  assert.equal(mapRole("Button", undefined), "push button");
  assert.equal(mapRole("ControlType.Edit", false), "entry");
  assert.equal(mapRole("Edit", true), "password text");
  assert.equal(mapRole("Hyperlink", undefined), "link");
  assert.equal(mapRole("TabItem", undefined), "page tab");
  assert.equal(mapRole("TitleBar", undefined), null);
  assert.equal(mapRole("Pane", undefined), null);
});

test("elements land in screenshot coordinates, password fields are secret, and no value ever leaves", () => {
  const map = { origin: { x: 414, y: 300 }, scale: 0.5, width: 486, height: 293 };
  const elements = toElements([
    { elementToken: "s00000001:0", role: "Button", label: "Sign in", frame: { x: 456, y: 402, w: 300, h: 46 } },
    { elementToken: "s00000001:2", role: "Edit", label: "Password", isPassword: true, frame: { x: 456, y: 582, w: 400, h: 40 }, ...{ value: "hunter2" } },
    { elementToken: "s00000001:3", role: "TitleBar", label: "Bank", frame: { x: 448, y: 306, w: 936, h: 56 } },
    { elementToken: "s00000001:4", role: "Button", label: "Disabled", enabled: false, frame: { x: 456, y: 402, w: 10, h: 10 } },
    { elementToken: "s00000001:5", role: "Button", label: "Off the window", frame: { x: 5_000, y: 5_000, w: 10, h: 10 } },
    { role: "Button", label: "No token", frame: { x: 456, y: 402, w: 10, h: 10 } },
  ], map);
  assert.deepEqual(elements, [
    { id: "s00000001:0", role: "push button", name: "Sign in", bounds: { x: 21, y: 51, width: 150, height: 23 }, focused: false, secret: false },
    { id: "s00000001:2", role: "password text", name: "Password", bounds: { x: 21, y: 141, width: 200, height: 20 }, focused: false, secret: true },
  ]);
  assert.ok(!JSON.stringify(elements).includes("hunter2"));
  assert.equal(toElements(Array.from({ length: 300 }, (_, i) => ({ elementToken: `s:${i}`, role: "Button", frame: { x: 420, y: 310, w: 10, h: 10 } })), map, 150).length, 150);
});

test("only the driver's background_unavailable refusal sends an action to the foreground", () => {
  assert.equal(backgroundUnavailable({ tag: "Tool", inner: { tool: "click", message: "x", errorCode: "background_unavailable" } }), true);
  assert.equal(backgroundUnavailable({ isError: true, errorCode: "background_unavailable" }), true);
  assert.equal(backgroundUnavailable({ effect: 4, error: { code: "background_unavailable" } }), true);
  // Sent but not verified is not a refusal: the next look at the screen is the check.
  assert.equal(backgroundUnavailable({ isError: false, action: { effect: 2, escalation: { target: 1, reason: 1 } } }), false);
  assert.equal(backgroundUnavailable({ isError: true, errorCode: "stale_revision" }), false);
  assert.equal(driverMessage({ inner: { errorCode: "foreground_unavailable" } }), "DRIVER_FOREGROUND_UNAVAILABLE");
  assert.equal(driverMessage(new Error("secret text in a message")), "PC_DRIVER_FAILED");
});

test("the mate's cursor lands on the screen pixel the mate meant", () => {
  const map = { origin: { x: 100, y: 50 }, scale: 0.5 };
  assert.deepEqual(toScreenPoint(0, 0, map), { x: 100, y: 50 });
  assert.deepEqual(toScreenPoint(200, 100, map), { x: 500, y: 250 });
  assert.deepEqual(centre({ x: 10, y: 20, width: 40, height: 10 }), { x: 30, y: 25 });
});
