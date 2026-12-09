import assert from "node:assert/strict";
import { test } from "node:test";
import { coderMode, folderFor, folderName, gitAuthEnv, opencodePackage, parseLinkedFolders, parseLinkedRepos, repoFromRemote, safeBranch, worktreeFolder } from "./CodeRepos.logic.ts";

test("a GitHub remote names its repo however it's written; anything else names none", () => {
  assert.equal(repoFromRemote("https://github.com/Owusu1946/mates.git"), "Owusu1946/mates");
  assert.equal(repoFromRemote("https://github.com/Owusu1946/mates"), "Owusu1946/mates");
  assert.equal(repoFromRemote("git@github.com:Owusu1946/mates.git"), "Owusu1946/mates");
  assert.equal(repoFromRemote("ssh://git@github.com/Owusu1946/mates.git"), "Owusu1946/mates");
  assert.equal(repoFromRemote("https://x-access-token:abc@github.com/a/b.git\n"), "a/b");
  assert.equal(repoFromRemote("https://gitlab.com/a/b.git"), null);
  assert.equal(repoFromRemote("https://github.com/a"), null);
});

test("the linked repos file keeps only entries that look right, once each", () => {
  assert.deepEqual(parseLinkedRepos([{ repo: "a/b", path: "C:/code/b" }, { repo: "A/B", path: "D:/b" }, { repo: "../etc", path: "/" }, { repo: "c/d" }, null]), [{ repo: "a/b", path: "C:/code/b" }]);
  assert.deepEqual(parseLinkedRepos("nope"), []);
  assert.equal(folderFor([{ repo: "Owusu1946/mates", path: "C:/code/mates" }], "owusu1946/MATES"), "C:/code/mates");
  assert.equal(folderFor([], "a/b"), null);
});

test("added folders keep only entries that look right, each project once, named for the folder", () => {
  const id = "09172400-0e1d-4c75-a0ed-65aa2725f5e8";
  assert.deepEqual(parseLinkedFolders([{ projectId: id, name: "asaselink", path: "C:/code/asaselink" }, { projectId: id, name: "again", path: "D:/x" }, { projectId: "nope", name: "x", path: "/x" }, { projectId: id }]), [{ projectId: id, name: "asaselink", path: "C:/code/asaselink" }]);
  assert.equal(folderName("C:\\Users\\Ama\\code\\asaselink\\"), "asaselink");
  assert.equal(folderName("/home/ama/sites/bakery"), "bakery");
});

test("a run's worktree lives under the app's folder, named for the repo and the run", () => {
  assert.equal(worktreeFolder("C:\\Users\\Ama\\AppData\\Mates\\worktrees\\", "Owusu1946/mates", "2998cc20-02e7-4a5a"), "C:\\Users\\Ama\\AppData\\Mates\\worktrees/Owusu1946__mates/2998cc20");
});

test("git signs in through the environment only, and branch names stay plain", () => {
  const env = gitAuthEnv("ghs_token");
  assert.equal(env.GIT_TERMINAL_PROMPT, "0");
  assert.ok(env.GIT_CONFIG_VALUE_0?.startsWith("AUTHORIZATION: basic "));
  assert.ok(!JSON.stringify(env).includes("ghs_token"));
  assert.equal(safeBranch("mates/docs/readme-1234"), true);
  assert.equal(safeBranch("--upload-pack=evil"), false);
  assert.equal(safeBranch("a..b"), false);
});

test("the opencode that ships for this computer", () => {
  assert.deepEqual(opencodePackage("win32", "x64"), { name: "opencode-windows-x64", binary: "bin/opencode.exe" });
  assert.deepEqual(opencodePackage("darwin", "arm64"), { name: "opencode-darwin-arm64", binary: "bin/opencode" });
  assert.equal(opencodePackage("freebsd", "x64"), null);
});

test("the coder's mode is the one the API sent, or full access from an older API", () => {
  assert.equal(coderMode("supervised"), "supervised");
  assert.equal(coderMode("auto-accept-edits"), "auto-accept-edits");
  assert.equal(coderMode(undefined), "full-access");
  assert.equal(coderMode("root"), "full-access");
});

