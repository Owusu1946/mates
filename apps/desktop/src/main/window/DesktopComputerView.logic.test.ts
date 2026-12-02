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
