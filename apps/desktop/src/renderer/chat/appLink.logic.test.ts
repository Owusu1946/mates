import assert from "node:assert/strict";
import { test } from "node:test";
import { localAppPort } from "./appLink.logic.ts";

test("a link to an app on this computer gives its port; any other link gives none", () => {
  assert.equal(localAppPort("http://localhost:3001"), "3001");
  assert.equal(localAppPort("http://127.0.0.1:5173/menu"), "5173");
  assert.equal(localAppPort("http://localhost/"), "80");
  assert.equal(localAppPort("https://mates.app"), null);
  assert.equal(localAppPort("mailto:a@b.c"), null);
  assert.equal(localAppPort(undefined), null);
});
