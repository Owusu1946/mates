import { createHmac } from "node:crypto";
import { appScript, PROJECT_FILE, readProjectConfig } from "@muse-clone/code-templates";
import { and, desc, eq, gt, inArray, lt, notInArray } from "drizzle-orm";
import { findProject, projectsAvailable } from "./code-projects.js";
import { attachComputer, bootComputer, type Computer } from "./computer.js";
import { getDb } from "./db/client.js";
import { callPc } from "./pc/pc-call.js";
import { PcError } from "./pc/pc-link.logic.js";
import { codePreviews, codeRuns, type CodePreviewStatus, type CodeRunStatus } from "./db/schema.js";
import { PREVIEW_GATE_SCRIPT } from "./preview-gate.js";
import { BROWSER_PORT, PREVIEW_BROWSER_SCRIPT, type BrowserAnswer, type BrowserCommand } from "./preview-browser.js";
import { userPlan } from "./usage/gate.js";
import { canCode } from "./usage/plans.js";
import { perMinute } from "./usage/prices.js";
import { recordUsage } from "./usage/record.js";

/**
 * Running a project's app in the cloud so you can open it: the project's own dev script (the
 * play script with a `previewUrl` in `.mates/project.json`, as T3 Code runs `t3.json` scripts) in a
 * sandbox of its own, behind the ticket gate in preview-gate.ts. One per project; it ends when you
 * stop it or at its time limit, like a script T3 Code stops when its thread settles.
 *
 * A folder on your computer runs there instead (docs/desktop/coding.md, PR 4b): the desktop's code
 * host starts it and opens it in a Mates window, and the mate's browser drives that same window.
 * Its state lives on the computer, so nothing is stored or billed here.
 */

/** Where the gate listens; the only port the sandbox opens. */
export const PREVIEW_PORT = 8443;
/** How long a running app lasts before it stops on its own. */
export const PREVIEW_MS = 30 * 60_000;
/** How long the app may take to answer after it starts. */
const ANSWER_MS = 2 * 60_000;
const ACTIVE: CodePreviewStatus[] = ["starting", "live"];
/** A run still working: its changes aren't in the project yet. */
const RUN_ACTIVE: CodeRunStatus[] = ["queued", "cloning", "coding", "checking", "pushing"];

type Preview = typeof codePreviews.$inferSelect;

/** A preview's ticket, from its id and a server secret: never stored, worked out when needed. */
export function previewTicket(previewId: string) {
  const secret = process.env.CODE_ENGINE_SECRET ?? process.env.CLERK_SECRET_KEY ?? "";
  if (!secret) throw new Error("CODE_ENGINE_SECRET isn’t set.");
  return createHmac("sha256", secret).update(`code-preview:${previewId}`).digest("base64url");
}

/** The address to open: the sandbox's, with the ticket the gate trades for a cookie. */
export const previewLink = (preview: Pick<Preview, "id" | "url">) => (preview.url ? `${preview.url}/?mates_preview=${previewTicket(preview.id)}` : null);

/** `place` says where it runs: a device preview's link opens only on that computer, and has no time limit. */
export type PreviewView = { id: string; projectId: string; status: CodePreviewStatus; link: string | null; endsAt: string | null; error: string | null; place: "cloud" | "device" };

const view = (preview: Preview): PreviewView => ({
  id: preview.id,
  projectId: preview.projectId,
  status: preview.status,
  link: preview.status === "live" ? previewLink(preview) : null,
  endsAt: preview.endsAt.toISOString(),
  error: preview.error,
  place: "cloud",
});

const quote = (value: string) => `'${value.replaceAll("'", "'\\''")}'`;

export const previewTool = {
  type: "function" as const,
  function: {
    name: "cooper_project_preview",
    description:
      "Run one of the user's coding projects so they can open it: starts the project's app in the mates' cloud and returns a private link that works for 30 minutes. A folder on their computer runs there instead and opens in a Mates window on that computer. Use when they want to see or try what was built. It starts again by itself when a run has changed the project since; restart: true starts it again anyway.",
    parameters: {
      type: "object",
      additionalProperties: false,
      properties: {
        project: { type: "string", description: "The project's id or name." },
        restart: { type: "boolean", description: "Start it again, to show changes saved since it started." },
      },
      required: ["project"],
    },
  },
};

export type PreviewDeps = {
  boot(previewId: string, project: { id: string; slug: string }): Promise<Computer>;
  attach(sandboxId: string): Promise<Computer>;
  record: typeof recordUsage;
  now(): number;
  call: typeof callPc;
};

const realDeps: PreviewDeps = {
  boot: (previewId, project) => bootComputer(`preview-${previewId}`, { project, ports: [PREVIEW_PORT], timeoutMs: PREVIEW_MS, idleTimeoutMs: null }),
  attach: attachComputer,
  record: recordUsage,
  now: () => Date.now(),
  call: callPc,
};

const update = (id: string, values: Partial<Preview>) => getDb().update(codePreviews).set(values).where(eq(codePreviews.id, id)).returning();

/** How long each step of starting an app took, in ms: logged, to see where a slow start goes. */
export type LaunchTimings = Partial<Record<"boot" | "install" | "start" | "answer" | "tunnel", number>>;

/** Times each step it's given, into `timings`. */
export function stepTimer(timings: LaunchTimings, now = () => Date.now()) {
  return async <T>(step: keyof LaunchTimings, work: () => Promise<T>): Promise<T> => {
    const started = now();
    try {
      return await work();
    } finally {
      timings[step] = now() - started;
    }
  };
}

/** Starts the app in the sandbox and waits for it to answer. Throws a sentence to show the user. */
export async function launchApp(computer: Computer, previewId: string, timings: LaunchTimings = {}) {
  const step = stepTimer(timings);
  const config = readProjectConfig(await computer.readFile(`${computer.workdir}/${PROJECT_FILE}`));
  const app = appScript(config);
  if (!app) throw new Error("This project has no app to run yet. Ask your mate to add a Dev script with a previewUrl to .mates/project.json.");
  // Dependencies as the project sets them up, in case a run changed them since.
  const setup = config!.scripts.filter((script) => script.runOnWorktreeCreate).map((script) => script.command);
  if (setup.length && (await step("install", () => computer.run(setup.join(" && "), { timeoutMs: 10 * 60_000 }))).code !== 0) throw new Error("The project’s dependencies didn’t install.");
  await step("start", async () => {
    await computer.writeFile("/work/preview-gate.mjs", PREVIEW_GATE_SCRIPT);
    await computer.run(`nohup sh -c ${quote(app.script.command)} > /work/app.log 2>&1 &`, { env: { PORT: String(app.port), BROWSER: "none", CI: "1" } });
    await computer.run("nohup node /work/preview-gate.mjs > /work/gate.log 2>&1 &", {
      cwd: "/work",
      env: { MATES_PREVIEW_TICKET: previewTicket(previewId), MATES_PREVIEW_TARGET: String(app.port), MATES_PREVIEW_PORT: String(PREVIEW_PORT) },
      secrets: [previewTicket(previewId)],
    });
  });
  const answered = await step("answer", () => computer.run(
    `for i in $(seq 1 ${ANSWER_MS / 2000}); do code=$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:${app.port}/); [ "$code" != "000" ] && echo "$code" && exit 0; sleep 2; done; exit 1`,
    { timeoutMs: ANSWER_MS + 30_000 },
  ));
  if (answered.code !== 0) {
    const log = (await computer.readFile("/work/app.log"))?.trim().split("\n").at(-1)?.slice(0, 200);
    throw new Error(`The app didn’t start${log ? `: ${log}` : "."}`);
  }
  // The mate's browser, beside the app; it opens the app's first page when first asked.
  await computer.writeFile("/work/preview-browser.mjs", PREVIEW_BROWSER_SCRIPT);
  await computer.run("nohup node /work/preview-browser.mjs > /work/browser.log 2>&1 &", { cwd: "/work", env: { MATES_APP_PORT: String(app.port), MATES_BROWSER_PORT: String(BROWSER_PORT) } });
  return { url: await step("tunnel", () => computer.tunnel(PREVIEW_PORT)), script: app.script.name };
}

/** Bills a preview's minutes, once (the key makes a second call a no-op). */
async function settle(preview: Preview, endedAt: number, deps: PreviewDeps) {
  const seconds = Math.max(0, Math.min(PREVIEW_MS / 1000, Math.round((endedAt - preview.startedAt.getTime()) / 1000)));
  await deps.record({ userId: preview.clerkUserId, source: "code", provider: "modal", ref: preview.id, seconds, costMicros: perMinute("SANDBOX_MINUTE", seconds), estimated: true, key: `preview:${preview.id}:sandbox` }).catch(() => undefined);
}

async function launch(preview: Preview, project: { id: string; slug: string }, deps: PreviewDeps) {
  let computer: Computer | null = null;
  const timings: LaunchTimings = {};
  const step = stepTimer(timings, deps.now);
  try {
    computer = await step("boot", () => deps.boot(preview.id, project));
    await update(preview.id, { sandboxId: computer.id });
    const { url, script } = await launchApp(computer, preview.id, timings);
    console.info("preview_started", { previewId: preview.id, ms: timings });
    const [live] = await update(preview.id, { status: "live", url, script });
    return live!;
  } catch (error) {
    console.info("preview_failed", { previewId: preview.id, ms: timings });
    await computer?.shutdown().catch(() => undefined);
    const [failed] = await update(preview.id, { status: "failed", error: error instanceof Error ? error.message : "The app couldn’t start.", stoppedAt: new Date(deps.now()) });
    await settle(failed!, deps.now(), deps);
    return failed!;
  }
}

/**
 * Runs a project's app, or returns the one already running. `wait` resolves once it answers (the
 * mate's tool); without it the app starts in the background and the app polls for it.
 */
export type PreviewStart = { preview: PreviewView; project: string } | { error: string; upgrade?: boolean };

export async function startPreview(userId: string, raw: { project?: unknown; restart?: unknown }, options: { wait?: boolean } = {}, deps = realDeps): Promise<PreviewStart> {
  if (!canCode(await userPlan(userId))) return { error: "Running apps comes with the Pro and Max plans.", upgrade: true };
  const project = await findProject(userId, String(raw.project ?? ""));
  if (!project) return { error: "Which project? Use cooper_project_list to find it." };
  if (project.deviceId) return startOnDevice(userId, { ...project, deviceId: project.deviceId }, raw.restart === true, deps);
  if (!projectsAvailable()) return { error: "The mates’ computer isn’t set up on this server yet." };
  if (!project.scaffolded) return { error: `${project.name} has nothing to run yet. Ask your mate to build something in it first.` };
  if (raw.restart === true) await stopPreview(userId, project.id, deps);

  const [running] = await getDb().select().from(codePreviews).where(and(eq(codePreviews.projectId, project.id), inArray(codePreviews.status, ACTIVE)));
  // A run that ended (or was undone) since the app started changed files it can't see: its sandbox
  // mounted the project as it was then (Modal mounts a volume's state at boot). Start it again.
  const stale = running !== undefined && (await changedSince(project.id, running.startedAt));
  if (stale) await stopPreview(userId, project.id, deps);
  else if (running) return { preview: view(running), project: project.name };
  const [preview] = await getDb()
    .insert(codePreviews)
    .values({ clerkUserId: userId, projectId: project.id, endsAt: new Date(deps.now() + PREVIEW_MS) })
    .onConflictDoNothing()
    .returning();
  // Someone else started it a moment ago: show theirs.
  if (!preview) return startPreview(userId, { project: project.id }, options, deps);
  const launching = launch(preview, project, deps);
  if (!options.wait) {
    void launching.catch(() => undefined);
    return { preview: view(preview), project: project.name };
  }
  return { preview: view(await launching), project: project.name };
}

/** Whether a run in the project ended, or was undone, after `since`. */
async function changedSince(projectId: string, since: Date) {
  const [run] = await getDb()
    .select({ id: codeRuns.id })
    .from(codeRuns)
    .where(and(eq(codeRuns.projectId, projectId), notInArray(codeRuns.status, RUN_ACTIVE), gt(codeRuns.updatedAt, since)))
    .limit(1);
  return run !== undefined;
}

/** What to tell the user when their computer didn't run the app, for each reason it gives. */
export function deviceRefusal(error: unknown, name: string) {
  const code = error instanceof PcError ? error.code : "";
  switch (code) {
    case "PC_OFFLINE":
    case "PC_TIMEOUT":
      return `${name} is on your computer, and Mates there isn’t answering. Open Mates on that computer, then ask again.`;
    case "PC_PAUSED":
      return `Mates is paused on the computer with ${name}. Resume it there, then ask again.`;
    case "UNKNOWN_METHOD":
      return "Mates on your computer is out of date. Quit it fully, open it again, then ask again.";
    case "FOLDER_NOT_ADDED":
      return `Your computer doesn’t have ${name} on its list. Add the folder again in Settings → This computer → Code.`;
    case "FOLDER_GONE":
      return `${name} was moved or deleted on your computer. Add it again from where it is now.`;
    case "STILL_STARTING":
      return `${name} is still starting on your computer (installing or building). Ask again in a minute.`;
    case "PC_FAILED":
      // The computer's own sentence, such as why the app stopped.
      return (error as PcError).message;
    default:
      return `${name} couldn’t start on your computer${code ? ` (${code})` : ""}.`;
  }
}

/** Runs a folder project's app on the computer it's on, which opens it in a Mates window there. */
async function startOnDevice(userId: string, project: { id: string; name: string; deviceId: string }, restart: boolean, deps: PreviewDeps): Promise<PreviewStart> {
  if (restart) await deps.call(userId, project.deviceId, "code.app.stop", { projectId: project.id }, 15_000).catch(() => undefined);
  try {
    const { url } = (await deps.call(userId, project.deviceId, "code.app.start", { projectId: project.id }, 115_000)) as { url: string };
    return { preview: { id: project.id, projectId: project.id, status: "live", link: url, endsAt: null, error: null, place: "device" }, project: project.name };
  } catch (error) {
    return { error: deviceRefusal(error, project.name) };
  }
}

/** A project's latest app, running or not. */
export async function previewFor(userId: string, projectId: string) {
  const [preview] = await getDb()
    .select()
    .from(codePreviews)
    .where(and(eq(codePreviews.projectId, projectId), eq(codePreviews.clerkUserId, userId)))
    .orderBy(desc(codePreviews.startedAt))
    .limit(1);
  return preview ? view(preview) : null;
}

/** Stops a project's running app and bills its minutes; on your computer, asks it to stop there. */
export async function stopPreview(userId: string, projectId: string, deps = realDeps) {
  const project = await findProject(userId, projectId);
  if (project?.deviceId) return deps.call(userId, project.deviceId, "code.app.stop", { projectId: project.id }, 15_000).then(() => true, () => false);
  const rows = await getDb()
    .update(codePreviews)
    .set({ status: "stopped", stoppedAt: new Date(deps.now()) })
    .where(and(eq(codePreviews.projectId, projectId), eq(codePreviews.clerkUserId, userId), inArray(codePreviews.status, ACTIVE)))
    .returning();
  for (const row of rows) {
    if (row.sandboxId) await deps.attach(row.sandboxId).then((computer) => computer.shutdown()).catch(() => undefined);
    await settle(row, deps.now(), deps);
  }
  return rows.length > 0;
}

/** Closes apps past their time limit (their sandboxes already stopped themselves) and bills them. */
export async function sweepPreviews(deps = realDeps) {
  const rows = await getDb()
    .update(codePreviews)
    .set({ status: "stopped", stoppedAt: new Date(deps.now()) })
    .where(and(inArray(codePreviews.status, ACTIVE), lt(codePreviews.endsAt, new Date(deps.now()))))
    .returning();
  for (const row of rows) await settle(row, row.endsAt.getTime(), deps);
}

// ── The mate's browser on a running app (T3 Code's `preview_snapshot` and `preview_act`) ─────────

/** T3 Code's rule, in every browser tool: only when the request asks for browser work. */
const BROWSER_RULE = "Use only when the user's request asks you to look at, try or test the app in a browser; never unasked to check your own change.";

const projectParam = { type: "string", description: "The project's id or name. Its app must be running (cooper_project_preview)." };

export const previewSnapshotTool = {
  type: "function" as const,
  function: {
    name: "preview_snapshot",
    description: `Look at a project's running app in a browser: the page's text and elements, each with a ref like e12 to act on, and any console errors. ${BROWSER_RULE} Pass path to open another page first. screenshot: true also shows you how it looks.`,
    parameters: {
      type: "object",
      additionalProperties: false,
      properties: {
        project: projectParam,
        path: { type: "string", description: "A path on the app to open first, such as / or /menu." },
        screenshot: { type: "boolean" },
      },
      required: ["project"],
    },
  },
};

export const previewActTool = {
  type: "function" as const,
  function: {
    name: "preview_act",
    description: `Act on a project's running app in the browser, on an element from the last preview_snapshot by its ref, then see the page again. ${BROWSER_RULE} click; type: replaces the field's text with text; press: a key such as Enter; select: values in a native select; hover; scroll: deltaY pixels.`,
    parameters: {
      type: "object",
      additionalProperties: false,
      properties: {
        project: projectParam,
        action: { type: "string", enum: ["click", "type", "press", "select", "hover", "scroll"] },
        ref: { type: "string", description: "The element's ref from the last snapshot, like e12." },
        text: { type: "string" },
        key: { type: "string" },
        values: { type: "array", items: { type: "string" } },
        deltaY: { type: "number" },
        screenshot: { type: "boolean" },
      },
      required: ["project", "action", "ref"],
    },
  },
};

const ACTIONS = new Set(["click", "type", "press", "select", "hover", "scroll"]);

/** A browser command from a tool's arguments, keeping only what the browser knows. */
export function browserCommand(args: Record<string, unknown>): BrowserCommand {
  const command: BrowserCommand = {};
  if (typeof args.path === "string") command.path = args.path.startsWith("/") ? args.path : `/${args.path}`;
  if (typeof args.action === "string" && ACTIONS.has(args.action)) command.action = args.action as BrowserCommand["action"];
  if (typeof args.ref === "string" && /^[a-z0-9]{1,16}$/i.test(args.ref)) command.ref = args.ref;
  if (typeof args.text === "string") command.text = args.text.slice(0, 2_000);
  if (typeof args.key === "string") command.key = args.key.slice(0, 40);
  if (Array.isArray(args.values)) command.values = args.values.filter((value): value is string => typeof value === "string").slice(0, 20);
  if (typeof args.deltaY === "number" && Number.isFinite(args.deltaY)) command.deltaY = Math.max(-5_000, Math.min(5_000, args.deltaY));
  if (args.screenshot === true) command.screenshot = true;
  return command;
}

/**
 * Sends the browser beside a project's running app one command. Answers are read back through
 * files: command output is clipped and scrubbed, and a screenshot is bytes.
 */
export async function browse(userId: string, raw: Record<string, unknown>, deps = realDeps): Promise<{ answer: BrowserAnswer; screenshot: Buffer | null } | { error: string }> {
  const project = await findProject(userId, String(raw.project ?? ""));
  if (!project) return { error: "Which project? Use cooper_project_list to find it." };
  if (project.deviceId) return browseOnDevice(userId, { ...project, deviceId: project.deviceId }, browserCommand(raw), deps);
  const [preview] = await getDb().select().from(codePreviews).where(and(eq(codePreviews.projectId, project.id), eq(codePreviews.status, "live")));
  if (!preview?.sandboxId) return { error: `${project.name} isn’t running. Start it with cooper_project_preview first.` };
  const command = browserCommand(raw);
  const computer = await deps.attach(preview.sandboxId);
  await computer.writeFile("/work/browser-command.json", JSON.stringify(command));
  const sent = await computer.run(`curl -s --max-time 90 -X POST -H 'content-type: application/json' --data-binary @/work/browser-command.json http://127.0.0.1:${BROWSER_PORT}/ > /work/browser-answer.json`, { cwd: "/work", timeoutMs: 120_000 });
  const text = await computer.readFile("/work/browser-answer.json");
  if (sent.code !== 0 || !text) return { error: "The browser beside the app didn’t answer. Restart the app with cooper_project_preview (restart: true)." };
  const answer = JSON.parse(text) as BrowserAnswer;
  if (!("snapshot" in answer) || !answer.screenshot) return { answer, screenshot: null };
  await computer.run("base64 -w0 /work/shot.png > /work/shot.b64", { cwd: "/work" });
  const encoded = await computer.readFile("/work/shot.b64");
  return { answer, screenshot: encoded ? Buffer.from(encoded.trim(), "base64") : null };
}

/** What the computer's preview window answers: the cloud browser's answer, with the screenshot's bytes. */
type DeviceAnswer = { url: string; title: string; snapshot: string; errors: string[]; screenshot: string | null } | { error: string };

export function fromDevice(answer: DeviceAnswer): { answer: BrowserAnswer; screenshot: Buffer | null } {
  if ("error" in answer) return { answer: { error: answer.error }, screenshot: null };
  const screenshot = answer.screenshot ? Buffer.from(answer.screenshot, "base64") : null;
  return { answer: { url: answer.url, title: answer.title, snapshot: answer.snapshot, errors: answer.errors, screenshot: screenshot !== null }, screenshot };
}

/** The mate's browser on a folder project's app: the Mates window on that computer, which you watch. */
async function browseOnDevice(userId: string, project: { id: string; name: string; deviceId: string }, command: BrowserCommand, deps: PreviewDeps) {
  try {
    return fromDevice((await deps.call(userId, project.deviceId, "code.app.browse", { projectId: project.id, command }, 95_000)) as DeviceAnswer);
  } catch (error) {
    return { error: deviceRefusal(error, project.name) };
  }
}
