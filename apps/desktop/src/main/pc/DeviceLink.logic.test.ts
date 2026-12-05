import assert from "node:assert/strict";
import { test } from "node:test";
import { ACTIVE_IDLE_S, answerCall, BACKOFF_CAP_MS, backoffDelay, fromAppPage, inUse, linkUrl, parseDeviceFile, parseServerFrame, type Handler } from "./DeviceLink.logic.ts";

const ID = "6f1c2b0e-4a0d-4d8e-9b3e-1f2a3b4c5d6e";

test("the link is the API's WebSocket, from an http(s) URL only", () => {
  assert.equal(linkUrl("https://api.example.com"), "wss://api.example.com/v1/pc/link");
  assert.equal(linkUrl("http://localhost:3000/"), "ws://localhost:3000/v1/pc/link");
  assert.equal(linkUrl("file:///etc/passwd"), null);
  assert.equal(linkUrl("not a url"), null);
});

test("backoff doubles from about a second, with jitter, never past 30 s", () => {
  assert.equal(backoffDelay(0, () => 0.5), 1_000);
  assert.equal(backoffDelay(3, () => 0.5), 8_000);
  assert.equal(backoffDelay(0, () => 0), 750);
  assert.equal(backoffDelay(0, () => 1), 1_250);
  assert.equal(backoffDelay(20, () => 1), BACKOFF_CAP_MS);
  assert.equal(backoffDelay(5, () => 0.5), BACKOFF_CAP_MS);
});

test("the device file keeps a real id and paused, and nothing else", () => {
  assert.deepEqual(parseDeviceFile(JSON.stringify({ id: ID, paused: true })), { id: ID, paused: true });
  assert.deepEqual(parseDeviceFile(JSON.stringify({ id: ID })), { id: ID, paused: false });
  assert.equal(parseDeviceFile(JSON.stringify({ id: "x" })), null);
  assert.equal(parseDeviceFile("{"), null);
  assert.equal(parseDeviceFile(null), null);
});

test("reads the API's frames and drops the rest", () => {
  assert.deepEqual(parseServerFrame(JSON.stringify({ type: "ready", grants: { screen: true, odd: "yes" }, paused: true })), { type: "ready", grants: { screen: true }, paused: true });
  assert.deepEqual(parseServerFrame(JSON.stringify({ type: "call", id: "c1", method: "info" })), { type: "call", id: "c1", method: "info", params: null });
  assert.deepEqual(parseServerFrame(JSON.stringify({ type: "paused", paused: false })), { type: "paused", paused: false });
  assert.deepEqual(parseServerFrame(JSON.stringify({ type: "pong" })), { type: "pong" });
  assert.equal(parseServerFrame(JSON.stringify({ type: "call", id: 1, method: "info" })), null);
  assert.equal(parseServerFrame(JSON.stringify({ type: "paused" })), null);
  assert.equal(parseServerFrame(JSON.stringify({ type: "shell", command: "rm" })), null);
  assert.equal(parseServerFrame("nope"), null);
});

const handlers = new Map<string, Handler>([
  ["info", () => ({ name: "Desk" })],
  ["ping", async () => ({ pong: true })],
  ["slow", () => new Promise((resolve) => setTimeout(resolve, 200))],
  ["broken", () => {
    throw new Error("BROKE");
  }],
]);

test("answers a known method with its result", async () => {
  assert.deepEqual(await answerCall({ id: "c1", method: "info", params: null }, handlers, false), { type: "result", id: "c1", ok: true, result: { name: "Desk" } });
  assert.deepEqual(await answerCall({ id: "c2", method: "ping", params: null }, handlers, false), { type: "result", id: "c2", ok: true, result: { pong: true } });
});

test("refuses unknown methods, and everything but info while paused", async () => {
  assert.deepEqual(await answerCall({ id: "c1", method: "exec", params: null }, handlers, false), { type: "result", id: "c1", ok: false, error: "UNKNOWN_METHOD" });
  assert.deepEqual(await answerCall({ id: "c2", method: "ping", params: null }, handlers, true), { type: "result", id: "c2", ok: false, error: "PC_PAUSED" });
  assert.equal((await answerCall({ id: "c3", method: "info", params: null }, handlers, true)).ok, true);
});

test("every handler has a deadline, and its errors come back short", async () => {
  assert.deepEqual(await answerCall({ id: "c1", method: "slow", params: null }, handlers, false, 20), { type: "result", id: "c1", ok: false, error: "PC_TIMEOUT" });
  assert.deepEqual(await answerCall({ id: "c2", method: "broken", params: null }, handlers, false), { type: "result", id: "c2", ok: false, error: "BROKE" });
});

test("only the app's own main page may drive the link", () => {
  const origins = ["mates://app", "http://localhost:5173"];
  assert.equal(fromAppPage("mates://app/index.html", origins), true);
  assert.equal(fromAppPage("http://localhost:5173/", origins), true);
  assert.equal(fromAppPage("mates://app/summon.html", origins), false);
  assert.equal(fromAppPage("https://evil.example/index.html", origins), false);
  assert.equal(fromAppPage(undefined, origins), false);
});

test("a notice from the API keeps its id, title, body and data, trimmed", () => {
  const data = { chatId: "mate_1", messageId: "m1" };
  assert.deepEqual(parseServerFrame(JSON.stringify({ type: "notify", id: "n1", title: "Ada", body: "Ready.", data })), { type: "notify", id: "n1", title: "Ada", body: "Ready.", data });
  assert.deepEqual(parseServerFrame(JSON.stringify({ type: "notify", id: "n1", title: "Ada", body: "Ready." })), { type: "notify", id: "n1", title: "Ada", body: "Ready.", data: {} });
  assert.deepEqual(parseServerFrame(JSON.stringify({ type: "notify", id: "n1", title: "Ada", body: "Ready.", data: ["x"] })), { type: "notify", id: "n1", title: "Ada", body: "Ready.", data: {} });
  const long = parseServerFrame(JSON.stringify({ type: "notify", id: "n1", title: "t".repeat(300), body: "b".repeat(900), data: {} }));
  assert.equal(long?.type === "notify" && long.title.length, 120);
  assert.equal(long?.type === "notify" && long.body.length, 400);
  assert.equal(parseServerFrame(JSON.stringify({ type: "notify", title: "Ada", body: "Ready." })), null);
  assert.equal(parseServerFrame(JSON.stringify({ type: "notify", id: "n1", title: 1, body: "Ready." })), null);
});

test("the PC is in use with input in the last 3 minutes", () => {
  assert.equal(inUse(0), true);
  assert.equal(inUse(ACTIVE_IDLE_S - 1), true);
  assert.equal(inUse(ACTIVE_IDLE_S), false);
});
