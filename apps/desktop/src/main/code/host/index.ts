import type { ApprovalDecision, Engine } from "@muse-clone/code-core";
import { runHere, runInFolder, type CodeFrame, type FolderStart, type HostPaths, type RunStart } from "./run.ts";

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
  | { type: "steer"; runId: string; text: string };

export type HostReply = { type: "frame"; frame: CodeFrame } | { type: "idle" };

type Live = { stop: AbortController; live: { engine?: Engine } };
const runs = new Map<string, Live>();
const port = process.parentPort;
const reply = (message: HostReply) => port.postMessage(message);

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
      if (!runs.size) reply({ type: "idle" });
    });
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
