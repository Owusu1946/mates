import assert from "node:assert/strict";
import { test } from "node:test";
import { parseHandoff, summonOptions } from "./SummonWindow.logic.ts";

test("the window floats: no frame, see-through, out of the taskbar, sandboxed", () => {
  const options = summonOptions("/preload.cjs");
  assert.equal(options.frame, false);
  assert.equal(options.transparent, true);
  assert.equal(options.skipTaskbar, true);
  assert.equal(options.alwaysOnTop, true);
  assert.equal(options.webPreferences?.sandbox, true);
  assert.equal(options.webPreferences?.nodeIntegration, false);
});

test("a hand-off is checked before the app acts on it", () => {
  assert.deepEqual(parseHandoff({ mateId: "esi" }), { mateId: "esi" });
  assert.deepEqual(parseHandoff({ mateId: null }), { mateId: null });
  assert.equal(parseHandoff({ mateId: "../x" }), null);
  assert.equal(parseHandoff("esi"), null);
  assert.equal(parseHandoff(null), null);
});
