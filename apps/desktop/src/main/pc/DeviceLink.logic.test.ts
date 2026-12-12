import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ACTIVE_IDLE_S,
  answerCall,
  BACKOFF_CAP_MS,
  backoffDelay,
  callDeadline,
  dropsSecret,
  fromAppPage,
  helloWithSecret,
  inUse,
  linkUrl,
  noticeIds,
  NOT_YOURS_CLOSE,
  parseDeviceFile,
  parseLinkFile,
  parseServerFrame,
  SHOWN_KEEP_MS,
  ShownNotices,
  UNAUTHORIZED_CLOSE,
  type Handler,
} from "./DeviceLink.logic.ts";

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

test("ready may carry a new device secret", () => {
  const secret = "s".repeat(43);
  assert.deepEqual(parseServerFrame(JSON.stringify({ type: "ready", grants: {}, paused: false, deviceSecret: secret })), { type: "ready", grants: {}, paused: false, deviceSecret: secret });
  assert.deepEqual(parseServerFrame(JSON.stringify({ type: "ready", grants: {}, paused: false, deviceSecret: "short" })), { type: "ready", grants: {}, paused: false });
  assert.deepEqual(parseServerFrame(JSON.stringify({ type: "ready", grants: {}, paused: false, deviceSecret: 42 })), { type: "ready", grants: {}, paused: false });
});

test("the kept link file needs an http(s) API and a sealed secret", () => {
  assert.deepEqual(parseLinkFile(JSON.stringify({ apiUrl: "https://api.example.com", sealed: "abc" })), { apiUrl: "https://api.example.com", sealed: "abc" });
  assert.equal(parseLinkFile(JSON.stringify({ apiUrl: "file:///x", sealed: "abc" })), null);
  assert.equal(parseLinkFile(JSON.stringify({ apiUrl: "https://api.example.com", sealed: "" })), null);
  assert.equal(parseLinkFile("not json"), null);
  assert.equal(parseLinkFile(null), null);
});

test("a reconnect uses the kept secret for its API, and asks the page for a token otherwise", () => {
  const kept = { apiUrl: "https://api.example.com", secret: "the-secret" };
  assert.deepEqual(helloWithSecret(kept, null), { apiUrl: "https://api.example.com", deviceSecret: "the-secret" });
  assert.deepEqual(helloWithSecret(kept, "https://api.example.com"), { apiUrl: "https://api.example.com", deviceSecret: "the-secret" });
  assert.equal(helloWithSecret(kept, "http://localhost:3000"), null);
  assert.equal(helloWithSecret(null, "https://api.example.com"), null);
  assert.equal(helloWithSecret(null, null), null);
});

test("a refused secret is dropped; a refused token or any other close keeps it", () => {
  assert.equal(dropsSecret(UNAUTHORIZED_CLOSE, true), true);
  assert.equal(dropsSecret(UNAUTHORIZED_CLOSE, false), false);
  assert.equal(dropsSecret(NOT_YOURS_CLOSE, true), false);
  assert.equal(dropsSecret(1006, true), false);
  assert.equal(dropsSecret(4000, true), false);
});

test("a notice stands for its own id and the results a batch covers", () => {
  assert.deepEqual(noticeIds({ id: "n1", data: {} }), ["n1"]);
  assert.deepEqual(noticeIds({ id: "n1", data: { returnTripIds: ["r1", 2, "", "r2"] } }), ["n1", "r1", "r2"]);
});

test("a notice already shown in the last 30 minutes isn't passed on again", () => {
  const shown = new ShownNotices();
  assert.equal(shown.fresh(["batch", "r1", "r2"], 0), true);
  assert.equal(shown.fresh(["batch"], 1_000), false);
  assert.equal(shown.fresh(["r2"], 2_000), false);
  assert.equal(shown.fresh(["r3"], 3_000), true);
  assert.equal(shown.fresh(["r3"], 3_000 + SHOWN_KEEP_MS + 1), true);
});

test("a call gets 20 s, except starting an app or browsing it, which stay inside the API's 120 s", () => {
  assert.equal(callDeadline("screen.capture"), 20_000);
  assert.equal(callDeadline("code.app.start"), 110_000);
  assert.ok(callDeadline("code.app.browse") < 120_000);
});
