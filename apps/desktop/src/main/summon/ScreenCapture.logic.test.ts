import assert from "node:assert/strict";
import { test } from "node:test";
import { CAPTURE_MAX_WIDTH, captureSize, mayCapture } from "./ScreenCapture.logic.ts";

test("a capture is the display's real pixels, no wider than the cap, in proportion", () => {
  assert.deepEqual(captureSize({ width: 1280, height: 800 }, 1), { width: 1280, height: 800 });
  assert.deepEqual(captureSize({ width: 1512, height: 982 }, 2), { width: CAPTURE_MAX_WIDTH, height: 1247 });
  assert.deepEqual(captureSize({ width: 1920, height: 1080 }, 1.25), { width: CAPTURE_MAX_WIDTH, height: 1080 });
  assert.deepEqual(captureSize({ width: 800, height: 600 }, 0), { width: 800, height: 600 });
});

test("only the summon bar and the notch may capture, from the app's own origin", () => {
  const origins = ["mates://app", "http://localhost:5173"];
  assert.equal(mayCapture("mates://app/summon.html", origins), true);
  assert.equal(mayCapture("http://localhost:5173/notch.html?w=200", origins), true);
  assert.equal(mayCapture("mates://app/index.html", origins), false);
  assert.equal(mayCapture("https://evil.test/summon.html", origins), false);
  assert.equal(mayCapture(undefined, origins), false);
  assert.equal(mayCapture("not a url", origins), false);
});
