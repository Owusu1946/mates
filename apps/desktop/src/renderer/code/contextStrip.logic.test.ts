import assert from "node:assert/strict";
import { test } from "node:test";
import { folderLabel, permissionModeOf } from "./contextStrip.logic.ts";

test("a permission mode is one of T3 Code's three, else full access; a folder shows its own name", () => {
  assert.equal(permissionModeOf("supervised"), "supervised");
  assert.equal(permissionModeOf("auto"), "full-access");
  assert.equal(folderLabel("C:\\Users\\HP\\Desktop\\asaselink\\"), "asaselink");
  assert.equal(folderLabel("/home/ama/bakery"), "bakery");
});
