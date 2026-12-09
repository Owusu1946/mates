import type { ApprovalDecision, Engine } from "@muse-clone/code-core";
import { runHere, type CodeFrame, type HostPaths, type RunStart } from "./run.ts";

/**
 * The code host: a utility process the app starts for coding runs, so the coder, git and the
 * commands they run stay out of Electron's main process (T3 Code's rule: native and long-running
 * work runs in isolated child processes, docs/internals/01_architecture.md). Main sends it runs to
 * start, stop or answer; it sends back what to report on the device link.
 */
export type HostMessage =
  | { type: "start"; start: RunStart; paths: HostPaths }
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
  if (message.type === "start") {
    if (runs.has(message.start.runId)) return;
    const entry: Live = { stop: new AbortController(), live: {} };
    runs.set(message.start.runId, entry);
    void runHere(message.start, message.paths, (frame) => reply({ type: "frame", frame }), entry.stop.signal, entry.live).finally(() => {
      runs.delete(message.start.runId);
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
