import * as NodeFS from "node:fs";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import * as NodePath from "node:path";
import * as NodeURL from "node:url";
import * as Electron from "electron";
import { appPreviews, installAppPreviewPanel, type PreviewCommand } from "./AppPreview.ts";
import type { HostMessage, HostReply } from "./host/index.ts";
import type { CodeFrame, FolderStart, RunStart } from "./host/run.ts";
import { folderFor, folderName, opencodePackage, parseLinkedFolders, parseLinkedRepos, repoFromRemote, safeBranch, type LinkedFolder, type LinkedRepo } from "./CodeRepos.logic.ts";
import { exec } from "./host/proc.ts";
import { undoFolderRun } from "./host/undo.ts";
import { projectScripts, validTerminalId } from "./CodeTerminals.logic.ts";
import { readCommits, readDiff } from "./CodeDiff.ts";
import { parseDiffSource } from "./CodeDiff.logic.ts";

/**
 * Coding on this computer (docs/desktop/coding.md, PR 4): the repos you've linked to folders, and
 * the code host process that runs mates' work in them. Runs arrive from the API over the device
 * link (`code.start`), and what they do goes back the same way.
 */

const reposFile = () => NodePath.join(Electron.app.getPath("userData"), "code-repos.json");
const worktreesRoot = () => NodePath.join(Electron.app.getPath("userData"), "worktrees");
const foldersFile = () => NodePath.join(Electron.app.getPath("userData"), "code-folders.json");

function readFolders(): LinkedFolder[] {
  try {
    return parseLinkedFolders(JSON.parse(NodeFS.readFileSync(foldersFile(), "utf8")));
  } catch {
    return [];
  }
}

function writeFolders(folders: LinkedFolder[]) {
  NodeFS.mkdirSync(NodePath.dirname(foldersFile()), { recursive: true });
  NodeFS.writeFileSync(foldersFile(), JSON.stringify(folders, null, 2));
}

function readRepos(): LinkedRepo[] {
  try {
    return parseLinkedRepos(JSON.parse(NodeFS.readFileSync(reposFile(), "utf8")));
  } catch {
    return [];
  }
}

function writeRepos(repos: LinkedRepo[]) {
  NodeFS.mkdirSync(NodePath.dirname(reposFile()), { recursive: true });
  NodeFS.writeFileSync(reposFile(), JSON.stringify(repos, null, 2));
}

/**
 * The opencode that ships with the app, for this computer. In a packaged app it lives outside the
 * asar archive (electron-builder.yml asarUnpack), since a binary can't run from inside it.
 */
function opencodeBinary() {
  const pkg = opencodePackage(process.platform, process.arch);
  if (!pkg) return null;
  try {
    const root = NodePath.dirname(createRequire(import.meta.url).resolve(`${pkg.name}/package.json`));
    const binary = NodePath.join(root, pkg.binary).replace(`app.asar${NodePath.sep}`, `app.asar.unpacked${NodePath.sep}`);
    return NodeFS.existsSync(binary) ? binary : null;
  } catch {
    return null;
  }
}

export type CodeHost = ReturnType<typeof installCodeHost>;

/** `send` writes a frame on the device link; `isApp` checks an IPC call comes from the app's own page. */
export function installCodeHost({ send, isApp }: { send: (frame: unknown) => void; isApp: (event: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent) => boolean }) {
  let repos = readRepos();
  let folders = readFolders();
  let host: Electron.UtilityProcess | null = null;
  const reposListeners = new Set<(repos: string[]) => void>();
  // Apps being started, by ask: the host answers each with its address or why not.
  const appAsks = new Map<string, { resolve(url: string): void; reject(error: Error): void }>();
  // Your terminals: which project each is in, its name, and the window that shows it.
  const terminals = new Map<string, { projectId: string; label: string; owner: Electron.WebContents }>();
  const terminalAsks = new Map<string, { resolve(opened: { history: string; exited: number | null }): void; reject(error: Error): void }>();
  const toOwner = (id: string, channel: string, ...args: unknown[]) => {
    const owner = terminals.get(id)?.owner;
    if (owner && !owner.isDestroyed()) owner.send(channel, id, ...args);
  };
  const opencode = opencodeBinary();

  const tellRepos = () => {
    for (const listener of reposListeners) listener(repos.map((entry) => entry.repo));
  };

  const hostProcess = () => {
    if (host) return host;
    const entry = NodeURL.fileURLToPath(new URL("./codeHost.js", import.meta.url));
    const child = Electron.utilityProcess.fork(entry, [], { serviceName: "Mates code host", stdio: "ignore" });
    child.on("message", (message: HostReply) => {
      if (message.type === "frame") send(message.frame satisfies CodeFrame);
      else if (message.type === "app") {
        const ask = appAsks.get(message.id);
        appAsks.delete(message.id);
        if (message.url) ask?.resolve(message.url);
        else ask?.reject(new Error(message.error ?? "The app couldn’t start."));
      }
      else if (message.type === "termOpened") {
        const ask = terminalAsks.get(message.id);
        terminalAsks.delete(message.id);
        if (message.error) ask?.reject(new Error(message.error));
        else ask?.resolve({ history: message.history, exited: message.exited });
      } else if (message.type === "termData") toOwner(message.id, "mates:terminal-data", message.data);
      else if (message.type === "termExit") toOwner(message.id, "mates:terminal-exit", message.code);
      // Nothing running: the process goes, and starts again with the next run.
      else if (message.type === "idle") child.kill();
    });
    child.on("exit", () => {
      if (host === child) host = null;
      for (const ask of appAsks.values()) ask.reject(new Error("The app stopped with Mates’ coder."));
      appAsks.clear();
      // The shells went with it.
      for (const ask of terminalAsks.values()) ask.reject(new Error("The terminal stopped with Mates’ coder."));
      terminalAsks.clear();
      for (const id of terminals.keys()) toOwner(id, "mates:terminal-exit", -1);
      terminals.clear();
    });
    host = child;
    return child;
  };
  const post = (message: HostMessage) => hostProcess().postMessage(message);
  // The preview panel's Stop button stops the app the way the API's stop does.
  installAppPreviewPanel(isApp);
  appPreviews.onStop((projectId) => {
    if (host) post({ type: "appStop", projectId });
  });
  const folderOf = (params: unknown) => {
    const folder = folders.find((entry) => entry.projectId === (params as { projectId?: unknown })?.projectId);
    if (!folder) throw new Error("FOLDER_NOT_ADDED");
    if (!NodeFS.existsSync(folder.path)) throw new Error("FOLDER_GONE");
    return folder;
  };

  const handlers: [string, (params: unknown) => unknown][] = [
    [
      "code.start",
      (params) => {
        if (!opencode) throw new Error("CODER_MISSING");
        // A folder you added: the run happens in it, found by its project.
        if ((params as { kind?: unknown })?.kind === "folder") {
          const start = params as FolderStart;
          const folder = folders.find((entry) => entry.projectId === start.projectId);
          if (!folder || typeof start.runId !== "string" || typeof start.task !== "string") throw new Error("FOLDER_NOT_ADDED");
          if (!NodeFS.existsSync(folder.path)) throw new Error("FOLDER_GONE");
          post({ type: "startFolder", start, folder: folder.path, opencode });
          return { accepted: true };
        }
        const start = params as RunStart;
        if (!start || typeof start.runId !== "string" || typeof start.repo !== "string" || !safeBranch(String(start.branch)) || !safeBranch(String(start.baseBranch))) throw new Error("BAD_RUN");
        const repoPath = folderFor(repos, start.repo);
        if (!repoPath) throw new Error("REPO_NOT_LINKED");
        post({ type: "start", start, paths: { repoPath, worktreesRoot: worktreesRoot(), opencode } });
        return { accepted: true };
      },
    ],
    [
      // A folder project's app, started for its preview and opened in a Mates window.
      "code.app.start",
      async (params) => {
        const folder = folderOf(params);
        const id = randomUUID();
        const url = await new Promise<string>((resolve, reject) => {
          appAsks.set(id, { resolve, reject });
          post({ type: "appStart", id, projectId: folder.projectId, folder: folder.path });
        });
        appPreviews.open(folder.projectId, folder.name, url);
        return { url };
      },
    ],
    [
      "code.app.stop",
      (params) => {
        const projectId = String((params as { projectId?: unknown })?.projectId ?? "");
        appPreviews.close(projectId);
        if (host) post({ type: "appStop", projectId });
        return { stopped: true };
      },
    ],
    [
      "code.app.browse",
      (params) => {
        const { projectId, command } = (params ?? {}) as { projectId?: unknown; command?: unknown };
        if (typeof projectId !== "string" || !command || typeof command !== "object") throw new Error("BAD_COMMAND");
        return appPreviews.browse(projectId, command as PreviewCommand);
      },
    ],
    [
      // Undoes a finished run in a folder you added: only its own changes, never yours since.
      "code.undo",
      (params) => {
        const folder = folderOf(params);
        const runId = (params as { runId?: unknown })?.runId;
        if (typeof runId !== "string" || !/^[0-9a-f-]{36}$/i.test(runId)) throw new Error("BAD_RUN");
        return undoFolderRun(folder.path, runId);
      },
    ],
    ["code.cancel", (params) => void (host && post({ type: "cancel", runId: String((params as { runId?: unknown })?.runId ?? "") }))],
    [
      "code.steer",
      (params) => {
        const { runId, text } = (params ?? {}) as Record<string, unknown>;
        if (host && typeof runId === "string" && typeof text === "string" && text.trim()) post({ type: "steer", runId, text: text.slice(0, 4_000) });
        return { ok: true };
      },
    ],
    [
      "code.respond",
      (params) => {
        const { runId, requestId, decision } = (params ?? {}) as Record<string, unknown>;
        if (host && typeof runId === "string" && typeof requestId === "string" && (decision === "accept" || decision === "acceptAlways" || decision === "decline")) post({ type: "respond", runId, requestId, decision });
        return { ok: true };
      },
    ],
  ];

  Electron.ipcMain.handle("mates:code-repos", (event) => (isApp(event) ? repos : []));
  Electron.ipcMain.handle("mates:code-repos-link", async (event) => {
    if (!isApp(event)) return { error: "Not allowed." };
    const window = Electron.BrowserWindow.fromWebContents(event.sender);
    const picked = await (window ? Electron.dialog.showOpenDialog(window, { properties: ["openDirectory"], title: "Pick a repo's folder" }) : Electron.dialog.showOpenDialog({ properties: ["openDirectory"] }));
    const folder = picked.filePaths[0];
    if (picked.canceled || !folder) return { cancelled: true };
    // The folder must be a clone of a GitHub repo: its origin says which one.
    const remote = await exec("git", ["remote", "get-url", "origin"], { cwd: folder, timeoutMs: 10_000 });
    const repo = remote.code === 0 ? repoFromRemote(remote.stdout) : null;
    if (!repo) return { error: "That folder isn’t a clone of a GitHub repo. Pick the folder you cloned it into." };
    repos = [...repos.filter((entry) => entry.repo.toLowerCase() !== repo.toLowerCase()), { repo, path: folder }];
    writeRepos(repos);
    tellRepos();
    return { linked: { repo, path: folder } };
  });
  // Folders: the page picks one, makes its project with the API, then hands back the project's id.
  Electron.ipcMain.handle("mates:code-folders", (event) => (isApp(event) ? folders : []));
  Electron.ipcMain.handle("mates:code-folder-pick", async (event) => {
    if (!isApp(event)) return { cancelled: true };
    const window = Electron.BrowserWindow.fromWebContents(event.sender);
    const options: Electron.OpenDialogOptions = { properties: ["openDirectory"], title: "Pick a folder for your mates" };
    const picked = await (window ? Electron.dialog.showOpenDialog(window, options) : Electron.dialog.showOpenDialog(options));
    const path = picked.filePaths[0];
    return picked.canceled || !path ? { cancelled: true } : { path, name: folderName(path) };
  });
  // For the composer's context strip: where a folder project is, and its branch when it's a Git repo.
  // Your own terminals in a folder you added (host/terminals.ts), shown by the run view's drawer.
  Electron.ipcMain.handle("mates:terminal-open", async (event, projectId: unknown, id: unknown, size: unknown, label: unknown) => {
    const folder = isApp(event) ? folders.find((entry) => entry.projectId === projectId) : undefined;
    if (!folder || !validTerminalId(id) || !NodeFS.existsSync(folder.path)) return { error: "That folder isn’t on this computer any more." };
    const { cols, rows } = (size ?? {}) as { cols?: unknown; rows?: unknown };
    const known = terminals.get(id);
    terminals.set(id, { projectId: folder.projectId, label: known?.label ?? (typeof label === "string" ? label.slice(0, 40) : "Terminal"), owner: event.sender });
    try {
      return await new Promise<{ history: string; exited: number | null }>((resolve, reject) => {
        terminalAsks.set(id, { resolve, reject });
        post({ type: "termOpen", id, folder: folder.path, cols: Number(cols) || 80, rows: Number(rows) || 24 });
      });
    } catch (error) {
      terminals.delete(id);
      return { error: error instanceof Error ? error.message : "The terminal couldn’t start." };
    }
  });
  Electron.ipcMain.handle("mates:terminal-list", (event, projectId: unknown) =>
    isApp(event) ? [...terminals.entries()].filter(([, terminal]) => terminal.projectId === projectId).map(([id, terminal]) => ({ id, label: terminal.label })) : [],
  );
  Electron.ipcMain.handle("mates:terminal-scripts", (event, projectId: unknown) => {
    const folder = isApp(event) ? folders.find((entry) => entry.projectId === projectId) : undefined;
    if (!folder || !NodeFS.existsSync(folder.path)) return [];
    const json = (path: string) => {
      try {
        return JSON.parse(NodeFS.readFileSync(NodePath.join(folder.path, path), "utf8")) as unknown;
      } catch {
        return null;
      }
    };
    return projectScripts(json(".mates/project.json"), json("package.json"), NodeFS.readdirSync(folder.path));
  });
  Electron.ipcMain.on("mates:terminal-input", (event, id: unknown, data: unknown) => {
    if (isApp(event) && validTerminalId(id) && terminals.has(id) && typeof data === "string" && data.length <= 100_000) post({ type: "termWrite", id, data });
  });
  Electron.ipcMain.on("mates:terminal-resize", (event, id: unknown, cols: unknown, rows: unknown) => {
    if (isApp(event) && validTerminalId(id) && terminals.has(id) && host) post({ type: "termResize", id, cols: Number(cols), rows: Number(rows) });
  });
  Electron.ipcMain.on("mates:terminal-close", (event, id: unknown) => {
    if (!isApp(event) || !validTerminalId(id) || !terminals.delete(id)) return;
    if (host) post({ type: "termClose", id });
  });
  // Quitting closes your terminals and what they started, rather than leaving shells behind.
  Electron.app.on("before-quit", () => {
    if (host) for (const id of terminals.keys()) post({ type: "termClose", id });
  });

  Electron.ipcMain.handle("mates:code-folder-info", async (event, projectId: unknown) => {
    const folder = isApp(event) ? folders.find((entry) => entry.projectId === projectId) : undefined;
    if (!folder || !NodeFS.existsSync(folder.path)) return null;
    const head = await exec("git", ["rev-parse", "--abbrev-ref", "HEAD"], { cwd: folder.path, timeoutMs: 5_000 });
    const branch = head.code === 0 ? head.stdout.trim() : "";
    return { path: folder.path, branch: branch && branch !== "HEAD" ? branch : null };
  });
  // The diff panel's sources for a Git folder: a run, what isn't committed, the branch, a commit.
  Electron.ipcMain.handle("mates:code-diff", async (event, projectId: unknown, value: unknown) => {
    const folder = isApp(event) ? folders.find((entry) => entry.projectId === projectId) : undefined;
    const source = parseDiffSource(value);
    if (!folder || !source || !NodeFS.existsSync(folder.path)) return { error: "FOLDER_GONE" };
    return readDiff(folder.path, source).catch((error: unknown) => ({ error: error instanceof Error ? error.message : "DIFF_FAILED" }));
  });
  Electron.ipcMain.handle("mates:code-commits", async (event, projectId: unknown) => {
    const folder = isApp(event) ? folders.find((entry) => entry.projectId === projectId) : undefined;
    if (!folder || !NodeFS.existsSync(folder.path)) return { commits: [], truncated: false };
    return readCommits(folder.path).catch(() => ({ commits: [], truncated: false }));
  });
  Electron.ipcMain.handle("mates:code-folder-add", (event, value: unknown) => {
    const { projectId, name, path } = (value ?? {}) as Record<string, unknown>;
    const [entry] = parseLinkedFolders([{ projectId, name, path }]);
    if (!isApp(event) || !entry || !NodeFS.existsSync(entry.path)) return folders;
    folders = [...folders.filter((item) => item.projectId !== entry.projectId), entry];
    writeFolders(folders);
    return folders;
  });
  Electron.ipcMain.handle("mates:code-folder-remove", (event, projectId: unknown) => {
    if (!isApp(event) || typeof projectId !== "string") return folders;
    folders = folders.filter((item) => item.projectId !== projectId);
    writeFolders(folders);
    return folders;
  });
  Electron.ipcMain.handle("mates:code-repos-unlink", (event, repo: unknown) => {
    if (!isApp(event) || typeof repo !== "string") return repos;
    repos = repos.filter((entry) => entry.repo.toLowerCase() !== repo.toLowerCase());
    writeRepos(repos);
    tellRepos();
    return repos;
  });

  return {
    handlers,
    /** Whether this computer can take runs: the coder shipped with the app is here. */
    available: opencode !== null,
    repos: () => repos.map((entry) => entry.repo),
    onReposChange(listener: (repos: string[]) => void) {
      reposListeners.add(listener);
      return () => reposListeners.delete(listener);
    },
  };
}
