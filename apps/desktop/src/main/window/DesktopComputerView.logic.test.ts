import assert from "node:assert/strict";
import { test } from "node:test";
import { liveViewUrl, sameSite } from "./DesktopComputerView.logic.ts";

test("only an https live-view link loads, never one with a password in it", () => {
  assert.equal(liveViewUrl("https://6080-sbx.e2b.app/vnc.html?password=abc"), "https://6080-sbx.e2b.app/vnc.html?password=abc");
  assert.equal(liveViewUrl("http://6080-sbx.e2b.app/vnc.html"), null);
  assert.equal(liveViewUrl("https://user:pass@6080-sbx.e2b.app/"), null);
  assert.equal(liveViewUrl("javascript:alert(1)"), null);
  assert.equal(liveViewUrl(42), null);
});

test("the view stays on the live view's own site", () => {
  const loaded = "https://6080-sbx.e2b.app/vnc.html";
  assert.equal(sameSite("https://6080-sbx.e2b.app/vnc.html?reconnect=1", loaded), true);
  assert.equal(sameSite("https://evil.example/", loaded), false);
  assert.equal(sameSite("https://6080-sbx.e2b.app/", null), false);
});

test("a live view that isn't ready yet is tried again, a little slower each time, for about a minute", async () => {
  const { notReady, retryDelay } = await import("./DesktopComputerView.logic.ts");
  assert.equal(retryDelay(0), 1_000);
  assert.equal(retryDelay(4), 3_000);
  assert.equal(retryDelay(19), 5_000);
  assert.equal(retryDelay(20), null);
  assert.equal(notReady(502), true);
  assert.equal(notReady(404), true);
  assert.equal(notReady(200), false);
});
