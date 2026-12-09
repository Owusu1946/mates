/**
 * The mate's browser beside a running app: headless Chromium driven by Playwright, owned by one
 * long-lived process so a page, and the element refs a snapshot hands out, carry from one tool call
 * to the next (T3 Code keeps one relay per page for the same reason, `CdpRelay.ts`). Each call is a
 * JSON command to this process on a local port; the answer is the page as text, with refs to act on.
 *
 * It runs inside the sandbox with Playwright installed globally, so it is a script, written there.
 */
export const BROWSER_PORT = 9333;

export type BrowserCommand = {
  /** A path on the app to open first, such as "/" or "/menu". */
  path?: string;
  action?: "click" | "type" | "press" | "select" | "hover" | "scroll";
  /** An element from the last snapshot, as `e12`. */
  ref?: string;
  text?: string;
  key?: string;
  values?: string[];
  deltaY?: number;
  /** Save a screenshot to /work/shot.png. */
  screenshot?: boolean;
};

export type BrowserAnswer = { url: string; title: string; snapshot: string; errors: string[]; screenshot: boolean } | { error: string };

export const PREVIEW_BROWSER_SCRIPT = String.raw`
import http from "node:http";
import { createRequire } from "node:module";
import { execSync } from "node:child_process";

// Playwright is installed globally in the image (MATES_PLAYWRIGHT_ROOT points elsewhere in tests).
const require = createRequire((process.env.MATES_PLAYWRIGHT_ROOT ?? execSync("npm root -g").toString().trim()) + "/");
const { chromium } = require("playwright");

const APP = "http://localhost:" + process.env.MATES_APP_PORT;
const PORT = Number(process.env.MATES_BROWSER_PORT);
// What a page can say back is capped, so a huge page can't flood the mate (T3 Code caps near 20 KB).
const SNAPSHOT_CHARS = 20000;

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
const page = await context.newPage();
let errors = [];
page.on("console", (message) => { if (message.type() === "error") errors.push(message.text().slice(0, 300)); });
page.on("pageerror", (error) => errors.push(String(error.message ?? error).slice(0, 300)));
let opened = false;

async function run(command) {
  if (command.path !== undefined || !opened) {
    await page.goto(new URL(command.path ?? "/", APP).toString(), { waitUntil: "load", timeout: 30000 });
    opened = true;
  }
  if (command.action) {
    if (!command.ref) throw new Error("Say which element: a ref like e12 from the last snapshot.");
    const target = page.locator("aria-ref=" + command.ref);
    const options = { timeout: 15000 };
    if (command.action === "click") await target.click(options);
    else if (command.action === "type") await target.fill(command.text ?? "", options);
    else if (command.action === "press") await target.press(command.key ?? "Enter", options);
    else if (command.action === "select") await target.selectOption(command.values ?? [], options);
    else if (command.action === "hover") await target.hover(options);
    else if (command.action === "scroll") await target.evaluate((element, deltaY) => element.scrollBy(0, deltaY), command.deltaY ?? 600);
    await page.waitForLoadState("load", { timeout: 15000 }).catch(() => {});
  }
  const snapshot = await page.ariaSnapshot({ mode: "ai" });
  if (command.screenshot) await page.screenshot({ path: "/work/shot.png" });
  const said = errors;
  errors = [];
  return { url: page.url(), title: await page.title(), snapshot: snapshot.length > SNAPSHOT_CHARS ? snapshot.slice(0, SNAPSHOT_CHARS) + "\n…" : snapshot, errors: said.slice(-10), screenshot: !!command.screenshot };
}

// One command at a time: two at once would race on the one page.
let queue = Promise.resolve();
http.createServer((req, res) => {
  let body = "";
  req.on("data", (chunk) => (body += chunk));
  req.on("end", () => {
    queue = queue.then(async () => {
      let answer;
      try { answer = await run(JSON.parse(body || "{}")); } catch (error) { answer = { error: String(error?.message ?? error).split("\n")[0].slice(0, 300) }; }
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(answer));
    });
  });
}).listen(PORT, "127.0.0.1");
`;
