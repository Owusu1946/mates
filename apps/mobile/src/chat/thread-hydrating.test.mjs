import assert from "node:assert/strict";
import test from "node:test";
import { shouldShowThreadHydrating } from "./thread-hydrating.ts";

test("shows loader while thread or screen is loading", () => {
  assert.equal(
    shouldShowThreadHydrating({ isEmpty: true, threadLoading: true, screenLoading: false, hasInboxPreview: false }),
    true,
  );
  assert.equal(
    shouldShowThreadHydrating({ isEmpty: true, threadLoading: false, screenLoading: true, hasInboxPreview: false }),
    true,
  );
});

test("keeps loader for chats that already have inbox preview", () => {
  assert.equal(
    shouldShowThreadHydrating({ isEmpty: true, threadLoading: false, screenLoading: false, hasInboxPreview: true }),
    true,
  );
});

test("allows true empty chat when there is no preview", () => {
  assert.equal(
    shouldShowThreadHydrating({ isEmpty: true, threadLoading: false, screenLoading: false, hasInboxPreview: false }),
    false,
  );
  assert.equal(
    shouldShowThreadHydrating({ isEmpty: false, threadLoading: false, screenLoading: false, hasInboxPreview: true }),
    false,
  );
});