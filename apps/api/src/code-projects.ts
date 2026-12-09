import { npmName, TEMPLATES, templateById } from "@muse-clone/code-templates";
import { tasks } from "@trigger.dev/sdk";
import { and, desc, eq, inArray } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { codeCard, type CodeProject } from "./code-runs.js";
import { computerConfigured, deleteProjectVolume, PROJECTS_ROOT } from "./computer.js";
import { getDb } from "./db/client.js";
import { codeProjects, codeRuns } from "./db/schema.js";
import { assertUsage, userPlan } from "./usage/gate.js";
import { canCode } from "./usage/plans.js";

/**
 * Projects: things a mate codes in that aren't your GitHub repos. Shaped after T3 Code's project
 * tools (apps/server/src/mcp/toolkits/project/tools.ts): create, list, and launch work in one
 * (`t3_project_create`, `t3_project_list`, `t3_thread_launch`). Deleting stays in the app, since in the
 * cloud it removes the files for good.
 */

const ACTIVE = ["queued", "cloning", "coding", "checking", "pushing"] as const;

/** Projects need only the sandbox, not GitHub. */
export const projectsAvailable = () => computerConfigured();

const templateList = TEMPLATES.map((template) => `${template.id} (${template.goodFor})`).join("; ");

export const projectCreateTool = {
  type: "function" as const,
  function: {
    name: "cooper_project_create",
    description: `Create a new coding project for the user, in the mates' cloud, from a template. Use when they want something built that isn't in one of their GitHub repos. Then start the work with cooper_project_code. Templates: ${templateList}.`,
    parameters: {
      type: "object",
      additionalProperties: false,
      properties: {
        name: { type: "string", description: "A short name for the project, as the user would call it, e.g. \"Bakery site\"." },
        template: { type: "string", enum: TEMPLATES.map((template) => template.id), description: "What to start from. blank when nothing else fits." },
      },
      required: ["name", "template"],
    },
  },
};

export const projectListTool = {
  type: "function" as const,
  function: {
    name: "cooper_project_list",
    description: "List the user's coding projects in the mates' cloud, newest first, with their ids.",
    parameters: { type: "object", additionalProperties: false, properties: {} },
  },
};

export const projectCodeTool = {
  type: "function" as const,
  function: {
    name: "cooper_project_code",
    description:
      "Build or change something in one of the user's coding projects: the mates' computer writes the code, runs the project's checks, and saves the change to the project. Returns at once; the work continues in the background. A new project's first run lays down its template.",
    parameters: {
      type: "object",
      additionalProperties: false,
      properties: {
        project: { type: "string", description: "The project's id from cooper_project_create or cooper_project_list, or its name." },
        task: { type: "string", description: "The full change to make, with every detail the user gave. Written for an engineer who can't ask questions." },
      },
      required: ["project", "task"],
    },
  },
};

export type ProjectView = { id: string; name: string; template: string; templateName: string; started: boolean; updatedAt: string };

const view = (project: CodeProject): ProjectView => ({
  id: project.id,
  name: project.name,
  template: project.template,
  templateName: templateById(project.template)?.name ?? "Blank",
  started: project.scaffolded,
  updatedAt: project.updatedAt.toISOString(),
});

/** Pro and Max, like code runs; the reason to show otherwise. */
async function gate(userId: string) {
  if (!canCode(await userPlan(userId))) return "Coding projects come with the Pro and Max plans.";
  if (!projectsAvailable()) return "The mates’ computer isn’t set up on this server yet.";
  return null;
}

export async function createProject(userId: string, raw: { name?: unknown; template?: unknown }) {
  const blocked = await gate(userId);
  if (blocked) return { error: blocked, upgrade: blocked.includes("Pro") };
  const name = typeof raw.name === "string" ? raw.name.trim().slice(0, 80) : "";
  if (!name) return { error: "Give the project a name." };
  const template = templateById(typeof raw.template === "string" ? raw.template : "blank");
  if (!template) return { error: `Pick a template: ${TEMPLATES.map((item) => item.id).join(", ")}.` };
  const [project] = await getDb().insert(codeProjects).values({ clerkUserId: userId, name, slug: npmName(name), template: template.id }).returning();
  return { project: view(project!) };
}

export async function listProjects(userId: string) {
  const rows = await getDb().select().from(codeProjects).where(eq(codeProjects.clerkUserId, userId)).orderBy(desc(codeProjects.updatedAt)).limit(50);
  return rows.map(view);
}

export async function ownedProject(userId: string, id: string) {
  const [row] = await getDb().select().from(codeProjects).where(and(eq(codeProjects.id, id), eq(codeProjects.clerkUserId, userId)));
  return row ?? null;
}

/** A project by id, or by the name the user called it (exact first, then the only partial match). */
export async function findProject(userId: string, query: string) {
  const text = query.trim();
  if (/^[0-9a-f-]{36}$/i.test(text)) return ownedProject(userId, text);
  const rows = await getDb().select().from(codeProjects).where(eq(codeProjects.clerkUserId, userId));
  const lower = text.toLowerCase();
  const exact = rows.filter((row) => row.name.toLowerCase() === lower);
  if (exact.length === 1) return exact[0]!;
  const partial = rows.filter((row) => row.name.toLowerCase().includes(lower));
  return partial.length === 1 ? partial[0]! : null;
}

/** Starts work in a project (T3 Code's `t3_thread_launch`). Returns at once with a card. */
export async function startProjectRun(userId: string, chatId: string | null, raw: { project?: unknown; task?: unknown }) {
  const blocked = await gate(userId);
  if (blocked) return { error: blocked, upgrade: blocked.includes("Pro") };
  await assertUsage(userId, "code-runs");
  const task = typeof raw.task === "string" ? raw.task.trim() : "";
  if (!task) return { error: "Say what to build or change." };
  const project = await findProject(userId, String(raw.project ?? ""));
  if (!project) return { error: "Which project? Use cooper_project_list to find it, or cooper_project_create to make one." };
  const [run] = await getDb()
    .insert(codeRuns)
    .values({ id: randomUUID(), clerkUserId: userId, chatId, installationId: null, projectId: project.id, repo: project.name, baseBranch: "main", branch: "main", task })
    .onConflictDoNothing()
    .returning();
  if (!run) return { error: `The mates are still working on ${project.name}. Wait for that to finish, then ask again.` };
  await getDb().update(codeProjects).set({ updatedAt: new Date() }).where(eq(codeProjects.id, project.id));
  await tasks.trigger("cooper-code", { runId: run.id }, { concurrencyKey: userId, idempotencyKey: `code_${run.id}` });
  return { started: true, runId: run.id, project: view(project), card: codeCard(run) };
}

export async function renameProject(userId: string, id: string, name: string) {
  const clean = name.trim().slice(0, 80);
  if (!clean) return null;
  // The folder keeps its name: renaming one under a live checkout would move it mid-run.
  const [row] = await getDb().update(codeProjects).set({ name: clean, updatedAt: new Date() }).where(and(eq(codeProjects.id, id), eq(codeProjects.clerkUserId, userId))).returning();
  return row ? view(row) : null;
}

/** Deletes a project and its files. Refused while a run works in it. */
export async function deleteProject(userId: string, id: string): Promise<"deleted" | "busy" | "missing"> {
  const project = await ownedProject(userId, id);
  if (!project) return "missing";
  const [busy] = await getDb().select({ id: codeRuns.id }).from(codeRuns).where(and(eq(codeRuns.projectId, id), inArray(codeRuns.status, [...ACTIVE]))).limit(1);
  if (busy) return "busy";
  await getDb().delete(codeProjects).where(eq(codeProjects.id, id));
  await deleteProjectVolume(id);
  return "deleted";
}

/** Where a project's files are in its sandbox, for reaching its live coder. */
export const projectWorkdir = (project: Pick<CodeProject, "slug">) => `${PROJECTS_ROOT}/${project.slug}`;
