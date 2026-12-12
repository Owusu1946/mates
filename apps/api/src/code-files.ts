import { isSafePath, SNAPSHOT_ARCHIVE_LIMIT, SNAPSHOT_ZIP_SCRIPT, snapshotPaths, VIEW_LIMIT, type ProjectFile } from "@muse-clone/code-core";
import { and, eq } from "drizzle-orm";
import JSZip from "jszip";
import { bootComputer, computerConfigured, type Computer } from "./computer.js";
import { getDb } from "./db/client.js";
import { codeProjects, codeProjectSnapshots } from "./db/schema.js";
import { perMinute } from "./usage/prices.js";
import { recordUsage } from "./usage/record.js";

/**
 * A cloud project's files, for people to browse and download (T3 Code's file explorer): kept as a
 * snapshot when a run (or an undo) finishes, while its sandbox is still open, because Modal's SDK
 * can't read a volume without one. Browsing reads the snapshot, so it's instant and needs no
 * computer; a project with none yet can have one taken on request.
 */

const SNAPSHOT_DIR = "/work/snapshot";

/** The project, when it's this person's (looked up here: code-projects imports code-runs, which imports this). */
async function ownedProject(userId: string, id: string) {
  const [row] = await getDb().select().from(codeProjects).where(and(eq(codeProjects.id, id), eq(codeProjects.clerkUserId, userId)));
  return row ?? null;
}

/**
 * Saves the project's files as they are in `computer` (its folder on the project's volume).
 * Never throws: a run or an undo must not fail because its files couldn't be kept.
 */
type SnapshotValues = { runId: string | null; commit: string | null; files: ProjectFile[]; archive: Buffer | null; archiveBytes: number; createdAt: Date };

const saveSnapshot = async (projectId: string, values: SnapshotValues) => {
  await getDb().insert(codeProjectSnapshots).values({ projectId, ...values }).onConflictDoUpdate({ target: codeProjectSnapshots.projectId, set: values });
};

export async function snapshotProject(computer: Computer, info: { projectId: string; runId: string | null; commit: string | null }, save = saveSnapshot) {
  try {
    await computer.run(`mkdir -p ${SNAPSHOT_DIR} && git ls-files -co --exclude-standard -z > ${SNAPSHOT_DIR}/listed`);
    const listed = (await computer.readFile(`${SNAPSHOT_DIR}/listed`)) ?? "";
    await computer.writeFile(`${SNAPSHOT_DIR}/keep`, snapshotPaths(listed.split("\0")).join("\0"));
    await computer.writeFile(`${SNAPSHOT_DIR}/zip.py`, SNAPSHOT_ZIP_SCRIPT);
    const zipped = await computer.run(`python3 ${SNAPSHOT_DIR}/zip.py ${SNAPSHOT_DIR}/keep ${SNAPSHOT_DIR}/files.zip ${SNAPSHOT_DIR}/files.json`, { timeoutMs: 120_000 });
    if (zipped.code !== 0) throw new Error(`zip failed: ${zipped.output.slice(-200)}`);
    const files = JSON.parse((await computer.readFile(`${SNAPSHOT_DIR}/files.json`)) ?? "[]") as ProjectFile[];
    const bytes = Number((await computer.run(`stat -c%s ${SNAPSHOT_DIR}/files.zip`)).output.trim()) || 0;
    let archive: Buffer | null = null;
    if (bytes > 0 && bytes <= SNAPSHOT_ARCHIVE_LIMIT) {
      // Bytes come back through a text read, so as base64 (as preview screenshots do).
      await computer.run(`base64 -w0 ${SNAPSHOT_DIR}/files.zip > ${SNAPSHOT_DIR}/files.b64`);
      const encoded = (await computer.readFile(`${SNAPSHOT_DIR}/files.b64`))?.trim();
      archive = encoded ? Buffer.from(encoded, "base64") : null;
    }
    await save(info.projectId, { runId: info.runId, commit: info.commit, files, archive, archiveBytes: archive?.length ?? 0, createdAt: new Date() });
    loaded.delete(info.projectId);
  } catch (error) {
    console.warn("code_snapshot_failed", { projectId: info.projectId, error: error instanceof Error ? error.message : String(error) });
  } finally {
    await computer.run(`rm -rf ${SNAPSHOT_DIR}`).catch(() => undefined);
  }
}

async function snapshotOf(userId: string, projectId: string) {
  const project = await ownedProject(userId, projectId);
  if (!project) return null;
  const [snapshot] = await getDb().select().from(codeProjectSnapshots).where(eq(codeProjectSnapshots.projectId, projectId));
  return { project, snapshot: snapshot ?? null };
}

/** The project's file list, and when it was taken; `files: null` when there's no snapshot yet. */
export async function projectFiles(userId: string, projectId: string) {
  const found = await snapshotOf(userId, projectId);
  if (!found) return null;
  const { snapshot } = found;
  if (!snapshot) return { files: null, takenAt: null, runId: null, hasArchive: false };
  return { files: snapshot.files, takenAt: snapshot.createdAt.toISOString(), runId: snapshot.runId, hasArchive: snapshot.archive !== null };
}

/** Opened zips, a few at a time: a person clicking through files shouldn't unzip it every time. */
const loaded = new Map<string, { at: number; zip: Promise<JSZip> }>();
function zipOf(projectId: string, takenAt: Date, archive: Buffer) {
  const known = loaded.get(projectId);
  if (known && known.at === takenAt.getTime()) return known.zip;
  const zip = JSZip.loadAsync(archive);
  loaded.set(projectId, { at: takenAt.getTime(), zip });
  if (loaded.size > 8) loaded.delete(loaded.keys().next().value!);
  return zip;
}

export type FileRead = { bytes: Buffer } | { error: "NOT_FOUND" | "TOO_BIG" | "NO_ARCHIVE" };

/** One file's bytes from a snapshot: only a path it lists, and small enough to show. */
export async function fileFromSnapshot(projectId: string, snapshot: Pick<SnapshotValues, "files" | "archive" | "createdAt"> | null, path: string): Promise<FileRead> {
  const entry = isSafePath(path) ? snapshot?.files.find((file) => file.path === path) : undefined;
  if (!snapshot || !entry) return { error: "NOT_FOUND" };
  if (entry.size > VIEW_LIMIT) return { error: "TOO_BIG" };
  if (!snapshot.archive) return { error: "NO_ARCHIVE" };
  const file = (await zipOf(projectId, snapshot.createdAt, snapshot.archive)).file(path);
  return file ? { bytes: await file.async("nodebuffer") } : { error: "NOT_FOUND" };
}

export async function projectFile(userId: string, projectId: string, path: string): Promise<FileRead | null> {
  const found = await snapshotOf(userId, projectId);
  return found ? fileFromSnapshot(projectId, found.snapshot, path) : null;
}

/** The whole snapshot as a zip to download, named for the project. */
export async function projectArchive(userId: string, projectId: string) {
  const found = await snapshotOf(userId, projectId);
  if (!found?.snapshot?.archive) return null;
  return { bytes: found.snapshot.archive, name: `${found.project.slug}.zip` };
}

/**
 * Takes a snapshot now, in a short computer on the project's volume: for a project made before
 * snapshots, or to refresh one. A few seconds of sandbox time, recorded in usage like an undo.
 */
export async function refreshProjectFiles(userId: string, projectId: string): Promise<{ ok: true } | { error: string }> {
  const project = await ownedProject(userId, projectId);
  if (!project) return { error: "That project wasn’t found." };
  if (project.deviceId) return { error: "That project lives on your computer, so its files are there." };
  if (!project.scaffolded) return { error: `${project.name} has nothing in it yet.` };
  if (!computerConfigured()) return { error: "The mates’ computer isn’t set up on this server yet." };
  const started = Date.now();
  const computer = await bootComputer(`files-${project.id}`, { project: { id: project.id, slug: project.slug }, ports: [], timeoutMs: 5 * 60_000 });
  try {
    const commit = (await computer.run("git rev-parse HEAD")).output.trim() || null;
    await snapshotProject(computer, { projectId: project.id, runId: null, commit });
  } finally {
    await computer.shutdown().catch(() => undefined);
    const seconds = Math.max(1, Math.round((Date.now() - started) / 1000));
    await recordUsage({ userId, source: "code", provider: "modal", ref: `files-${project.id}`, seconds, costMicros: perMinute("SANDBOX_MINUTE", seconds), estimated: true, key: `files:${project.id}:${started}` }).catch(() => undefined);
  }
  const [taken] = await getDb().select({ at: codeProjectSnapshots.createdAt }).from(codeProjectSnapshots).where(eq(codeProjectSnapshots.projectId, project.id));
  return taken && taken.at.getTime() >= started ? { ok: true } : { error: "The files couldn’t be read. Try again in a minute." };
}
