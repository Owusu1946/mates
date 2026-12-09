import { createHmac } from "node:crypto";
import { PROJECT_FILE, readProjectConfig, type ProjectScript } from "@muse-clone/code-templates";
import { and, desc, eq, inArray, lt } from "drizzle-orm";
import { findProject, projectsAvailable } from "./code-projects.js";
import { attachComputer, bootComputer, type Computer } from "./computer.js";
import { getDb } from "./db/client.js";
import { codePreviews, type CodePreviewStatus } from "./db/schema.js";
import { PREVIEW_GATE_SCRIPT } from "./preview-gate.js";
import { userPlan } from "./usage/gate.js";
import { canCode } from "./usage/plans.js";
import { perMinute } from "./usage/prices.js";
import { recordUsage } from "./usage/record.js";

/**
 * Running a project's app in the cloud so you can open it: the project's own dev script (the
 * play script with a `previewUrl` in `.mates/project.json`, as T3 Code runs `t3.json` scripts) in a
 * sandbox of its own, behind the ticket gate in preview-gate.ts. One per project; it ends when you
 * stop it or at its time limit, like a script T3 Code stops when its thread settles.
 */

/** Where the gate listens; the only port the sandbox opens. */
export const PREVIEW_PORT = 8443;
/** How long a running app lasts before it stops on its own. */
export const PREVIEW_MS = 30 * 60_000;
/** How long the app may take to answer after it starts. */
const ANSWER_MS = 2 * 60_000;
const ACTIVE: CodePreviewStatus[] = ["starting", "live"];

type Preview = typeof codePreviews.$inferSelect;

/** A preview's ticket, from its id and a server secret: never stored, worked out when needed. */
export function previewTicket(previewId: string) {
  const secret = process.env.CODE_ENGINE_SECRET ?? process.env.CLERK_SECRET_KEY ?? "";
  if (!secret) throw new Error("CODE_ENGINE_SECRET isn’t set.");
  return createHmac("sha256", secret).update(`code-preview:${previewId}`).digest("base64url");
}

/** The address to open: the sandbox's, with the ticket the gate trades for a cookie. */
export const previewLink = (preview: Pick<Preview, "id" | "url">) => (preview.url ? `${preview.url}/?mates_preview=${previewTicket(preview.id)}` : null);

export type PreviewView = { id: string; projectId: string; status: CodePreviewStatus; link: string | null; endsAt: string; error: string | null };

const view = (preview: Preview): PreviewView => ({
  id: preview.id,
  projectId: preview.projectId,
  status: preview.status,
  link: preview.status === "live" ? previewLink(preview) : null,
  endsAt: preview.endsAt.toISOString(),
  error: preview.error,
});

/** The script that runs the app: the play script that says where to look (`previewUrl`). */
export function appScript(config: { scripts: ProjectScript[] } | null) {
  const script = config?.scripts.find((item) => item.previewUrl && (item.icon ?? "play") === "play");
  if (!script?.previewUrl) return null;
  const url = new URL(script.previewUrl);
  return { script, port: Number(url.port) || (url.protocol === "https:" ? 443 : 80) };
}

const quote = (value: string) => `'${value.replaceAll("'", "'\\''")}'`;

export const previewTool = {
  type: "function" as const,
  function: {
    name: "cooper_project_preview",
    description:
      "Run one of the user's coding projects so they can open it: starts the project's app in the mates' cloud and returns a private link that works for 30 minutes. Use when they want to see or try what was built. restart: true picks up changes saved since it started.",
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
};

const realDeps: PreviewDeps = {
  boot: (previewId, project) => bootComputer(`preview-${previewId}`, { project, ports: [PREVIEW_PORT], timeoutMs: PREVIEW_MS, idleTimeoutMs: null }),
  attach: attachComputer,
  record: recordUsage,
  now: () => Date.now(),
};

const update = (id: string, values: Partial<Preview>) => getDb().update(codePreviews).set(values).where(eq(codePreviews.id, id)).returning();

/** Starts the app in the sandbox and waits for it to answer. Throws a sentence to show the user. */
export async function launchApp(computer: Computer, previewId: string) {
  const config = readProjectConfig(await computer.readFile(`${computer.workdir}/${PROJECT_FILE}`));
  const app = appScript(config);
  if (!app) throw new Error("This project has no app to run yet. Ask your mate to add a Dev script with a previewUrl to .mates/project.json.");
  // Dependencies as the project sets them up, in case a run changed them since.
  const setup = config!.scripts.filter((script) => script.runOnWorktreeCreate).map((script) => script.command);
  if (setup.length && (await computer.run(setup.join(" && "), { timeoutMs: 10 * 60_000 })).code !== 0) throw new Error("The project’s dependencies didn’t install.");
  await computer.writeFile("/work/preview-gate.mjs", PREVIEW_GATE_SCRIPT);
  await computer.run(`nohup sh -c ${quote(app.script.command)} > /work/app.log 2>&1 &`, { env: { PORT: String(app.port), BROWSER: "none", CI: "1" } });
  await computer.run("nohup node /work/preview-gate.mjs > /work/gate.log 2>&1 &", {
    cwd: "/work",
    env: { MATES_PREVIEW_TICKET: previewTicket(previewId), MATES_PREVIEW_TARGET: String(app.port), MATES_PREVIEW_PORT: String(PREVIEW_PORT) },
    secrets: [previewTicket(previewId)],
  });
  const answered = await computer.run(
    `for i in $(seq 1 ${ANSWER_MS / 2000}); do code=$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:${app.port}/); [ "$code" != "000" ] && echo "$code" && exit 0; sleep 2; done; exit 1`,
    { timeoutMs: ANSWER_MS + 30_000 },
  );
  if (answered.code !== 0) {
    const log = (await computer.readFile("/work/app.log"))?.trim().split("\n").at(-1)?.slice(0, 200);
    throw new Error(`The app didn’t start${log ? `: ${log}` : "."}`);
  }
  return { url: await computer.tunnel(PREVIEW_PORT), script: app.script.name };
}

/** Bills a preview's minutes, once (the key makes a second call a no-op). */
async function settle(preview: Preview, endedAt: number, deps: PreviewDeps) {
  const seconds = Math.max(0, Math.min(PREVIEW_MS / 1000, Math.round((endedAt - preview.startedAt.getTime()) / 1000)));
  await deps.record({ userId: preview.clerkUserId, source: "code", provider: "modal", ref: preview.id, seconds, costMicros: perMinute("SANDBOX_MINUTE", seconds), estimated: true, key: `preview:${preview.id}:sandbox` }).catch(() => undefined);
}

async function launch(preview: Preview, project: { id: string; slug: string }, deps: PreviewDeps) {
  let computer: Computer | null = null;
  try {
    computer = await deps.boot(preview.id, project);
    await update(preview.id, { sandboxId: computer.id });
    const { url, script } = await launchApp(computer, preview.id);
    const [live] = await update(preview.id, { status: "live", url, script });
    return live!;
  } catch (error) {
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
  if (!projectsAvailable()) return { error: "The mates’ computer isn’t set up on this server yet." };
  const project = await findProject(userId, String(raw.project ?? ""));
  if (!project) return { error: "Which project? Use cooper_project_list to find it." };
  if (!project.scaffolded) return { error: `${project.name} has nothing to run yet. Ask your mate to build something in it first.` };
  if (raw.restart === true) await stopPreview(userId, project.id, deps);

  const [running] = await getDb().select().from(codePreviews).where(and(eq(codePreviews.projectId, project.id), inArray(codePreviews.status, ACTIVE)));
  if (running) return { preview: view(running), project: project.name };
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

/** Stops a project's running app and bills its minutes. */
export async function stopPreview(userId: string, projectId: string, deps = realDeps) {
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
