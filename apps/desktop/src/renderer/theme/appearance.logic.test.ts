import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_APPEARANCE, parseAppearance } from "./appearance.logic.ts";

test("a saved appearance is read back, and anything odd falls back", () => {
  assert.deepEqual(parseAppearance('{"scheme":"dark","theme":"harmattan"}'), { scheme: "dark", theme: "harmattan" });
  assert.deepEqual(parseAppearance('{"scheme":"sepia","theme":"neon"}'), DEFAULT_APPEARANCE);
  assert.deepEqual(parseAppearance("not json"), DEFAULT_APPEARANCE);
});
