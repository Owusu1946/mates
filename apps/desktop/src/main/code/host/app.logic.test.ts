import assert from "node:assert/strict";
import { test } from "node:test";
import { appEnv, ownedPorts, parseLsof, parseNetstat, parseProcessTable, processTree } from "./app.logic.ts";

test("Windows listeners are read by their empty foreign address, so any language's netstat works", () => {
  const netstat = [
    "",
    "Active Connections",
    "",
    "  Proto  Local Address          Foreign Address        State           PID",
    "  TCP    0.0.0.0:135            0.0.0.0:0              LISTENING       1120",
    "  TCP    127.0.0.1:5173         0.0.0.0:0              ABHÖREN         4242",
    "  TCP    [::1]:5173             [::]:0                 LISTENING       4242",
    "  TCP    192.168.1.20:7000      0.0.0.0:0              LISTENING       77",
    "  TCP    127.0.0.1:5173         127.0.0.1:60123        ESTABLISHED     4242",
  ].join("\r\n");
  assert.deepEqual(parseNetstat(netstat), [
    { port: 135, pid: 1120 },
    { port: 5173, pid: 4242 },
    { port: 5173, pid: 4242 },
  ]);
});

test("lsof listeners belong to the process line before them, loopback and wildcard only", () => {
  assert.deepEqual(parseLsof("p4242\nn127.0.0.1:5173\nn[::1]:5173\np88\nn*:3000\nn10.0.0.2:9000\n"), [
    { port: 5173, pid: 4242 },
    { port: 5173, pid: 4242 },
    { port: 3000, pid: 88 },
  ]);
});

test("only ports held by the dev script's own process tree count, lowest first, each once", () => {
  const parents = parseProcessTable("  100     1\n  200   100\n  300   200\n  400     1\n");
  const tree = processTree(parents, 100);
  assert.deepEqual([...tree].sort(), [100, 200, 300]);
  assert.deepEqual(ownedPorts([{ port: 5173, pid: 300 }, { port: 24678, pid: 300 }, { port: 5173, pid: 300 }, { port: 3000, pid: 400 }], tree), [5173, 24678]);
});

test("the app runs without Mates' own port or Electron's variables, and with no browser of its own", () => {
  const env = appEnv({ PATH: "/bin", PORT: "3000", ELECTRON_RUN_AS_NODE: "1", Tmux: "x", HOME: undefined }, null);
  assert.deepEqual(env, { PATH: "/bin", BROWSER: "none" });
  assert.equal(appEnv({}, 5173).PORT, "5173");
});
