import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import http from "node:http";
import net from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { appScript } from "@muse-clone/code-templates";
import { browserCommand, deviceRefusal, fromDevice, launchApp, PREVIEW_PORT, previewLink, previewTicket, stepTimer, type LaunchTimings } from "./code-previews.js";
import { PcError } from "./pc/pc-link.logic.js";
import { PREVIEW_BROWSER_SCRIPT } from "./preview-browser.js";
import type { CommandResult, Computer } from "./computer.js";
import { PREVIEW_GATE_SCRIPT } from "./preview-gate.js";

vi.stubEnv("CODE_ENGINE_SECRET", "test-secret");

describe("which script runs the app", () => {
  it("is the play script that says where to look, on its port", () => {
    const config = { scripts: [{ name: "Install", command: "npm install", runOnWorktreeCreate: true }, { name: "Dev", command: "npm run dev", icon: "play" as const, previewUrl: "http://localhost:5173" }] };
    expect(appScript(config)).toEqual({ script: config.scripts[1], port: 5173 });
  });

  it("is none for a project with nothing to open", () => {
    expect(appScript({ scripts: [{ name: "Test", command: "pytest", icon: "test" }] })).toBeNull();
    expect(appScript(null)).toBeNull();
  });
});

describe("the preview link", () => {
  it("carries a ticket only this server can make, and none before the app runs", () => {
    expect(previewTicket("p1")).toBe(previewTicket("p1"));
    expect(previewTicket("p1")).not.toBe(previewTicket("p2"));
    expect(previewLink({ id: "p1", url: "https://abc.modal.host" })).toBe(`https://abc.modal.host/?mates_preview=${previewTicket("p1")}`);
    expect(previewLink({ id: "p1", url: null })).toBeNull();
  });
});

function fakeComputer(options: { projectJson: string | null; answers: boolean }) {
  const commands: string[] = [];
  const files: Record<string, string> = {};
  const computer: Computer = {
    id: "sb_1",
    workdir: "/work/projects/bakery-site",
    async run(command): Promise<CommandResult> {
      commands.push(command);
      if (command.startsWith("for i in")) return options.answers ? { code: 0, output: "200" } : { code: 1, output: "" };
      return { code: 0, output: "" };
    },
    async writeFile(path, content) {
      files[path] = content;
    },
    async readFile(path) {
      if (path.endsWith(".mates/project.json")) return options.projectJson;
      if (path === "/work/app.log") return "Error: Cannot find module 'vite'";
      return null;
    },
    async tunnel(port) {
      return `https://sb-1-${port}.modal.host`;
    },
    async shutdown() {},
  };
  return { computer, commands, files };
}

const viteProject = JSON.stringify({ scripts: [{ name: "Install", command: "npm install", runOnWorktreeCreate: true }, { name: "Dev", command: "npm run dev -- --host 0.0.0.0 --port 5173", icon: "play", previewUrl: "http://localhost:5173" }] });

describe("starting the app", () => {
  it("installs, starts the app and the gate, waits for an answer, and opens only the gate's port", async () => {
    const { computer, commands, files } = fakeComputer({ projectJson: viteProject, answers: true });
    await expect(launchApp(computer, "p1")).resolves.toEqual({ url: `https://sb-1-${PREVIEW_PORT}.modal.host`, script: "Dev" });
    expect(commands[0]).toBe("npm install");
    expect(commands[1]).toContain("nohup sh -c 'npm run dev -- --host 0.0.0.0 --port 5173'");
    expect(commands[2]).toContain("node /work/preview-gate.mjs");
    expect(commands[3]).toContain("http://127.0.0.1:5173/");
    expect(files["/work/preview-gate.mjs"]).toBe(PREVIEW_GATE_SCRIPT);
    // The mate's browser starts beside the app, once it answers.
    expect(commands[4]).toContain("node /work/preview-browser.mjs");
    expect(files["/work/preview-browser.mjs"]).toBe(PREVIEW_BROWSER_SCRIPT);
  });

  it("times each step, so a slow start shows where it went", async () => {
    const { computer } = fakeComputer({ projectJson: viteProject, answers: true });
    const timings: LaunchTimings = {};
    await launchApp(computer, "p1", timings);
    expect(Object.keys(timings).sort()).toEqual(["answer", "install", "start", "tunnel"]);
  });

  it("keeps a step's time even when the step fails", async () => {
    const timings: LaunchTimings = {};
    let clock = 0;
    const step = stepTimer(timings, () => (clock += 250));
    await expect(step("boot", () => Promise.reject(new Error("no sandbox")))).rejects.toThrow("no sandbox");
    expect(timings).toEqual({ boot: 250 });
  });

  it("says when a project has no app to run", async () => {
    const { computer } = fakeComputer({ projectJson: JSON.stringify({ scripts: [{ name: "Test", command: "pytest", icon: "test" }] }), answers: true });
    await expect(launchApp(computer, "p1")).rejects.toThrow(/no app to run yet/);
  });

  it("says why when the app never answers", async () => {
    const { computer } = fakeComputer({ projectJson: viteProject, answers: false });
    await expect(launchApp(computer, "p1")).rejects.toThrow("The app didn’t start: Error: Cannot find module 'vite'");
  });
});

describe("what the mate's browser is told", () => {
  it("keeps only what the browser knows, within bounds", () => {
    expect(browserCommand({ project: "Bakery site", path: "menu", action: "type", ref: "e5", text: "ama@example.com", screenshot: true })).toEqual({ path: "/menu", action: "type", ref: "e5", text: "ama@example.com", screenshot: true });
    expect(browserCommand({ action: "delete", ref: "e5; rm -rf /", deltaY: 1e9 })).toEqual({ deltaY: 5_000 });
  });
});

describe("the gate in front of the app", () => {
  const TARGET = 5_291;
  const GATE = 8_291;
  let app: http.Server;
  let gate: ChildProcess;

  beforeAll(async () => {
    app = http.createServer((req, res) => res.end(JSON.stringify({ host: req.headers.host, origin: req.headers.origin ?? null, cookie: req.headers.cookie ?? null, path: req.url })));
    app.on("upgrade", (req, socket) => socket.end(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\nhost=${req.headers.host}`));
    await new Promise<void>((resolve) => app.listen(TARGET, "127.0.0.1", resolve));
    const folder = mkdtempSync(join(tmpdir(), "gate-"));
    writeFileSync(join(folder, "gate.mjs"), PREVIEW_GATE_SCRIPT);
    gate = spawn(process.execPath, [join(folder, "gate.mjs")], { env: { ...process.env, MATES_PREVIEW_TICKET: "ticket", MATES_PREVIEW_TARGET: String(TARGET), MATES_PREVIEW_PORT: String(GATE) } });
    for (let i = 0; i < 50; i++) {
      if (await fetch(`http://127.0.0.1:${GATE}/`).then(() => true, () => false)) break;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  });

  afterAll(() => {
    gate.kill();
    app.close();
  });

  const url = (path: string) => `http://127.0.0.1:${GATE}${path}`;

  it("trades the ticket for a cookie and drops it from the address", async () => {
    const response = await fetch(url("/menu?day=mon&mates_preview=ticket"), { redirect: "manual" });
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe("/menu?day=mon");
    expect(response.headers.get("set-cookie")).toMatch(/^mates_preview=ticket; Path=\/; HttpOnly; Secure; SameSite=None/);
  });

  it("refuses anyone without the ticket", async () => {
    expect((await fetch(url("/"))).status).toBe(403);
    expect((await fetch(url("/"), { headers: { cookie: "mates_preview=guess" } })).status).toBe(403);
  });

  it("passes requests through as localhost, without its own cookie", async () => {
    const response = await fetch(url("/menu"), { headers: { cookie: "theme=dark; mates_preview=ticket", origin: "https://abc.modal.host" } });
    expect(await response.json()).toEqual({ host: `localhost:${TARGET}`, origin: `http://localhost:${TARGET}`, cookie: "theme=dark", path: "/menu" });
  });

  it("passes live reload's websocket through, and refuses it without the ticket", async () => {
    const open = (cookie: string) =>
      new Promise<string>((resolve) => {
        const socket = net.connect(GATE, "127.0.0.1", () => socket.write(`GET /hmr HTTP/1.1\r\nHost: abc.modal.host\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n${cookie}\r\n`));
        let got = "";
        socket.on("data", (data) => (got += data));
        socket.on("close", () => resolve(got));
      });
    expect(await open("Cookie: mates_preview=ticket\r\n")).toContain(`host=localhost:${TARGET}`);
    expect(await open("")).toMatch(/^HTTP\/1.1 403/);
  });
});

describe("an app on your computer", () => {
  it("says what to do for each reason the computer didn't run it, and passes on its own sentence", () => {
    expect(deviceRefusal(new PcError("UNKNOWN_METHOD"), "asaselink")).toMatch(/out of date.*Quit it fully/);
    expect(deviceRefusal(new PcError("PC_OFFLINE"), "asaselink")).toMatch(/isn’t answering/);
    expect(deviceRefusal(new PcError("STILL_STARTING"), "asaselink")).toMatch(/still starting.*Ask again in a minute/);
    expect(deviceRefusal(new PcError("PC_FAILED", "The app stopped: Error: Cannot find module 'vite'"), "asaselink")).toBe("The app stopped: Error: Cannot find module 'vite'");
    expect(deviceRefusal(new Error("boom"), "asaselink")).toBe("asaselink couldn’t start on your computer.");
  });

  it("answers the mate the way the cloud browser does, with the screenshot as bytes", () => {
    const shot = Buffer.from("png").toString("base64");
    const { answer, screenshot } = fromDevice({ url: "http://localhost:5173/", title: "Bakery", snapshot: "- heading \"Bakery\" [ref=e1]", errors: [], screenshot: shot });
    expect(answer).toEqual({ url: "http://localhost:5173/", title: "Bakery", snapshot: "- heading \"Bakery\" [ref=e1]", errors: [], screenshot: true });
    expect(screenshot?.toString()).toBe("png");
    expect(fromDevice({ error: "Say which element" })).toEqual({ answer: { error: "Say which element" }, screenshot: null });
  });
});
