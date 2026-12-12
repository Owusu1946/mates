import assert from "node:assert/strict";
import { test } from "node:test";
import { pageAction, pageUrl } from "./DesktopPageView.logic.ts";

test("only web pages open in the panel", () => {
  assert.equal(pageUrl("https://qncnews.com/ghana/bog"), "https://qncnews.com/ghana/bog");
  assert.equal(pageUrl("http://example.com"), "http://example.com/");
  assert.equal(pageUrl("file:///C:/Windows/win.ini"), null);
  assert.equal(pageUrl("javascript:alert(1)"), null);
  assert.equal(pageUrl("mates://app/"), null);
  assert.equal(pageUrl("https://user:pass@example.com"), null);
  assert.equal(pageUrl("not a url"), null);
  assert.equal(pageUrl(42), null);
});

test("only the toolbar's actions are taken", () => {
  assert.equal(pageAction("back"), "back");
  assert.equal(pageAction("reload"), "reload");
  assert.equal(pageAction("devtools"), null);
});
