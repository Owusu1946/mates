import assert from "node:assert/strict";
import { test } from "node:test";
import { messageId } from "./engine.ts";
import { approvalKind, permissionReply, permissionRules } from "./permissions.ts";

// The last matching rule wins in opencode.
const decide = (rules, permission, pattern = "x") => rules.filter((rule) => (rule.permission === "*" || rule.permission === permission) && (rule.pattern === "*" || pattern.endsWith(rule.pattern.replace("*", "")))).at(-1)?.action;

test("full access asks for nothing", () => {
  const rules = permissionRules("full-access");
  assert.equal(decide(rules, "bash"), "allow");
  assert.equal(decide(rules, "edit"), "allow");
});

test("supervised asks before commands and edits, but reads freely", () => {
  const rules = permissionRules("supervised");
  assert.equal(decide(rules, "bash"), "ask");
  assert.equal(decide(rules, "edit"), "ask");
  assert.equal(decide(rules, "read"), "allow");
  assert.equal(decide(rules, "read", "app/.env"), "ask");
  assert.equal(decide(rules, "read", ".env.example"), "allow");
});

test("auto-accept edits lets edits through and still asks for commands", () => {
  const rules = permissionRules("auto-accept-edits");
  assert.equal(decide(rules, "edit"), "allow");
  assert.equal(decide(rules, "bash"), "ask");
});

test("approval kinds and replies", () => {
  assert.equal(approvalKind("edit"), "file-change");
  assert.equal(approvalKind("external_directory"), "file-read");
  assert.equal(approvalKind("bash"), "command");
  assert.equal(permissionReply("accept"), "once");
  assert.equal(permissionReply("acceptAlways"), "always");
  assert.equal(permissionReply("decline"), "reject");
});

test("message ids sort in the order they were made", () => {
  const ids = [messageId(1_000), messageId(1_000), messageId(2_000)];
  assert.deepEqual([...ids].sort(), ids.map(String));
  assert.match(ids[0], /^msg_[0-9a-f]{12}[0-9A-Za-z]{28}$/);
});
