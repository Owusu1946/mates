import type { ApprovalDecision, Engine } from "@muse-clone/code-core";
import { appsRunning, startApp, stopApp } from "./app.ts";
import { runHere, runInFolder, type CodeFrame, type FolderStart, type HostPaths, type RunStart } from "./run.ts";
import { closeTerminal, openTerminal, resizeTerminal, terminalsOpen, writeTerminal } from "./terminals.ts";

/**
 * The code host: a utility process the app starts for coding runs, so the coder, git and the
 * commands they run stay out of Electron's main process (T3 Code's rule: native and long-running
 * work runs in isolated child processes, docs/internals/01_architecture.md). Main sends it runs to
 * start, stop or answer; it sends back what to report on the device link.
 */
export type HostMessage =
  | { type: "start"; start: RunStart; paths: HostPaths }
  | { type: "startFolder"; start: FolderStart; folder: string; opencode: string }
  | { type: "cancel"; runId: string }
  | { type: "respond"; runId: string; requestId: string; decision: ApprovalDecision }
  | { type: "steer"; runId: string; text: string }
  // A project's app, for its preview (app.ts): `id` pairs the answer with the ask.
  | { type: "appStart"; id: string; projectId: string; folder: string }
  | { type: "appStop"; projectId: string }
  // Your own terminals in a project folder (terminals.ts).
  | { type: "termOpen"; id: string; folder: string; cols: number; rows: number }
  | { type: "termWrite"; id: string; data: string }
  | { type: "termResize"; id: string; cols: number; rows: number }
  | { type: "termClose"; id: string };

export type HostReply =
  | { type: "frame"; frame: CodeFrame }
  | { type: "idle" }
  | { type: "app"; id: string; url?: string; error?: string }
  | { type: "termOpened"; id: string; history: string; exited: number | null; error?: string }
  | { type: "termData"; id: string; data: string }
  | { type: "termExit"; id: string; code: number };

type Live = { stop: AbortController; live: { engine?: Engine } };
const runs = new Map<string, Live>();
const port = process.parentPort;
const reply = (message: HostReply) => port.postMessage(message);
/** Nothing running, no app and no terminal open: the process can go. */
const settle = () => {
  if (!runs.size && !appsRunning() && !terminalsOpen()) reply({ type: "idle" });
};
const terminalEvents = { data: (id: string, data: string) => reply({ type: "termData", id, data }), exit: (id: string, code: number) => reply({ type: "termExit", id, code }) };

port.on("message", (event) => {
  const message = event.data as HostMessage;
  if (message.type === "start" || message.type === "startFolder") {
    const { runId } = message.start;
    if (runs.has(runId)) return;
    const entry: Live = { stop: new AbortController(), live: {} };
    runs.set(runId, entry);
    const send = (frame: CodeFrame) => reply({ type: "frame", frame });
    const running =
      message.type === "start"
        ? runHere(message.start, message.paths, send, entry.stop.signal, entry.live)
        : runInFolder(message.start, message.folder, message.opencode, send, entry.stop.signal, entry.live);
    void running.finally(() => {
      runs.delete(runId);
      settle();
    });
    return;
  }
  if (message.type === "appStart") {
    void startApp(message.projectId, message.folder).then(
      (url) => reply({ type: "app", id: message.id, url }),
      (error: unknown) => {
        reply({ type: "app", id: message.id, error: error instanceof Error ? error.message : "The app couldn’t start." });
        settle();
      },
    );
    return;
  }
  if (message.type === "appStop") {
    void stopApp(message.projectId).then(settle);
    return;
  }
  if (message.type === "termOpen") {
    openTerminal(message.id, message.folder, { cols: message.cols, rows: message.rows }, terminalEvents).then(
      (opened) => reply({ type: "termOpened", id: message.id, ...opened }),
      (error: unknown) => {
        reply({ type: "termOpened", id: message.id, history: "", exited: null, error: error instanceof Error ? error.message : "The terminal couldn’t start." });
        settle();
      },
    );
    return;
  }
  if (message.type === "termWrite") return writeTerminal(message.id, message.data);
  if (message.type === "termResize") return resizeTerminal(message.id, message.cols, message.rows);
  if (message.type === "termClose") {
    closeTerminal(message.id);
    settle();
    return;
  }
  const entry = runs.get(message.runId);
  if (!entry) return;
  if (message.type === "cancel") {
    void entry.live.engine?.interrupt().catch(() => undefined);
    entry.stop.abort();
  } else if (message.type === "respond") void entry.live.engine?.respond(message.requestId, message.decision).catch(() => undefined);
  else if (message.type === "steer") void entry.live.engine?.steer(message.text).catch(() => undefined);
});
