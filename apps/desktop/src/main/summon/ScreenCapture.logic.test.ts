import assert from "node:assert/strict";
import { test } from "node:test";
import { mayCapture } from "./ScreenCapture.logic.ts";

test("only the summon bar and the notch may capture, from the app's own origin", () => {
  const origins = ["mates://app", "http://localhost:5173"];
  assert.equal(mayCapture("mates://app/summon.html", origins), true);
  assert.equal(mayCapture("http://localhost:5173/notch.html?w=200", origins), true);
  assert.equal(mayCapture("mates://app/index.html", origins), false);
  assert.equal(mayCapture("https://evil.test/summon.html", origins), false);
  assert.equal(mayCapture(undefined, origins), false);
  assert.equal(mayCapture("not a url", origins), false);
});
