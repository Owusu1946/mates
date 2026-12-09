/**
 * Your GitHub repos linked to folders on this computer, so mates can code there (docs/desktop/
 * coding.md, PR 4). Linking is the grant: "let mates code in owner/name on this computer".
 */

export type LinkedRepo = { repo: string; path: string };

// Neither part may be only dots: "../etc" is a path, not a repo.
const REPO = /^(?!\.+\/)[\w.-]+\/(?!\.+$)[\w.-]+$/;

/** "owner/name" from a GitHub remote, however it's written; null for anything else. */
export function repoFromRemote(url: string): string | null {
  const text = url.trim();
  const match =
    /^https:\/\/(?:[^@/]+@)?github\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/i.exec(text) ??
    /^(?:ssh:\/\/)?git@github\.com[:/]([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/i.exec(text);
  if (!match) return null;
  const repo = `${match[1]}/${match[2]}`;
  return REPO.test(repo) ? repo : null;
}

/** The linked repos file, keeping only entries that look right. */
export function parseLinkedRepos(raw: unknown): LinkedRepo[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const repos: LinkedRepo[] = [];
  for (const entry of raw) {
    if (typeof entry !== "object" || entry === null) continue;
    const { repo, path } = entry as Record<string, unknown>;
    if (typeof repo !== "string" || !REPO.test(repo) || typeof path !== "string" || !path.trim() || seen.has(repo.toLowerCase())) continue;
    seen.add(repo.toLowerCase());
    repos.push({ repo, path });
  }
  return repos;
}

/** A folder you added as a project (any folder, GitHub or not): the API knows it by `projectId`. */
export type LinkedFolder = { projectId: string; name: string; path: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The added folders file, keeping only entries that look right, each project once. */
export function parseLinkedFolders(raw: unknown): LinkedFolder[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const folders: LinkedFolder[] = [];
  for (const entry of raw) {
    if (typeof entry !== "object" || entry === null) continue;
    const { projectId, name, path } = entry as Record<string, unknown>;
    if (typeof projectId !== "string" || !UUID.test(projectId) || typeof name !== "string" || !name.trim() || typeof path !== "string" || !path.trim() || seen.has(projectId)) continue;
    seen.add(projectId);
    folders.push({ projectId, name, path });
  }
  return folders;
}

/** A folder's name as a project: its own name. */
export const folderName = (path: string) => path.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || "Folder";

/** The linked folder for a repo, matched the way GitHub does: without case. */
export const folderFor = (repos: LinkedRepo[], repo: string) => repos.find((entry) => entry.repo.toLowerCase() === repo.toLowerCase())?.path ?? null;

/**
 * A run's worktree: under the app's data folder, never in your checkout (T3 Code keeps a managed
 * worktrees folder the same way). One per run, named so you can tell which.
 */
export function worktreeFolder(root: string, repo: string, runId: string) {
  return `${root.replace(/[\\/]+$/, "")}/${repo.replace("/", "__")}/${runId.slice(0, 8)}`;
}

/**
 * Git authentication for one command through the environment only: the token never lands in
 * .git/config, a file, or the process list (the same as the cloud's, apps/api/src/computer.ts).
 */
export function gitAuthEnv(token: string): Record<string, string> {
  const basic = Buffer.from(`x-access-token:${token}`).toString("base64");
  return {
    GIT_CONFIG_COUNT: "1",
    GIT_CONFIG_KEY_0: "http.https://github.com/.extraheader",
    GIT_CONFIG_VALUE_0: `AUTHORIZATION: basic ${basic}`,
    GIT_TERMINAL_PROMPT: "0",
  };
}

/** Branch names reach git commands: only git's ordinary characters get through. */
export const safeBranch = (branch: string) => /^[A-Za-z0-9._/-]{1,100}$/.test(branch) && !branch.includes("..") && !branch.startsWith("-");

/** The opencode package for this computer: one platform binary ships with the app. */
export function opencodePackage(platform: string, arch: string) {
  const os = platform === "win32" ? "windows" : platform;
  if (!["windows", "darwin", "linux"].includes(os) || !["x64", "arm64"].includes(arch)) return null;
  return { name: `opencode-${os}-${arch}`, binary: os === "windows" ? "bin/opencode.exe" : "bin/opencode" };
}

const CODER_MODES = ["supervised", "auto-accept-edits", "full-access"] as const;

/** The mode the API sent for the coder (T3 Code's runtime modes); an older API sends none, which is full access. */
export const coderMode = (raw: unknown): (typeof CODER_MODES)[number] => (CODER_MODES.includes(raw as (typeof CODER_MODES)[number]) ? (raw as (typeof CODER_MODES)[number]) : "full-access");

