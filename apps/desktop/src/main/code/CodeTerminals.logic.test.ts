import assert from "node:assert/strict";
import { test } from "node:test";
import { managerFor, projectScripts, validTerminalId } from "./CodeTerminals.logic.ts";

test("a project's own scripts come first, as it names them", () => {
  const project = { scripts: [{ name: "Install", command: "npm install" }, { name: "Dev", command: "npm run dev -- --port 5173" }, { name: "", command: "x" }] };
  assert.deepEqual(projectScripts(project, { scripts: { dev: "vite" } }, []), [
    { name: "Install", command: "npm install" },
    { name: "Dev", command: "npm run dev -- --port 5173" },
  ]);
});

test("otherwise package.json's, the useful ones first, with the folder's package manager", () => {
  const pkg = { scripts: { lint: "eslint .", postinstall: "x", build: "vite build", dev: "vite", "db:seed": "tsx seed.ts" } };
  assert.deepEqual(projectScripts(null, pkg, ["pnpm-lock.yaml"]), [
    { name: "Dev", command: "pnpm run dev" },
    { name: "Build", command: "pnpm run build" },
    { name: "Lint", command: "pnpm run lint" },
    { name: "Db:seed", command: "pnpm run db:seed" },
  ]);
  assert.deepEqual(projectScripts(null, { scripts: { start: "node ." } }, []), [{ name: "Start", command: "npm run start" }]);
  assert.deepEqual(projectScripts(null, null, []), []);
});

test("the package manager comes from the lockfile", () => {
  assert.equal(managerFor(["yarn.lock"]), "yarn");
  assert.equal(managerFor(["bun.lockb"]), "bun");
  assert.equal(managerFor(["package.json"]), "npm");
});

test("terminal ids are plain", () => {
  assert.equal(validTerminalId("p1-t2_x"), true);
  assert.equal(validTerminalId("../x"), false);
  assert.equal(validTerminalId(""), false);
});
