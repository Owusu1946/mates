import type { Event, ToolPart } from "@opencode-ai/sdk/v2/client";
import type { CodeItem, CodeItemStatus } from "../items.js";
import { approvalKind } from "./permissions.js";
import { commandFailed, toolItem } from "./toolItems.js";

/** How a turn ended. */
export type Settled = { status: "completed" | "failed" | "interrupted"; error?: string };

export type Mapped = {
  /** Rows to add or replace, by id. */
  items: CodeItem[];
  settled?: Settled;
  /** The model is being retried; the run decides when to give up. */
  retry?: { attempt: number; message: string };
};

const iso = (ms: number | undefined) => (ms === undefined ? null : new Date(ms).toISOString());

// Stop marks in-flight tools as errors; opencode's own UI shows them as cancelled (T3 Code's `toolStatus`).
function toolStatus(part: ToolPart): CodeItemStatus {
  const state = part.state;
  if (state.status === "pending") return "pending";
  if (state.status === "running") return "running";
  if (state.status === "completed") return commandFailed(part.tool, state.metadata) ? "failed" : "completed";
  return state.metadata?.["interrupted"] === true || state.error === "Tool execution aborted" || (part.tool === "task" && state.error === "Task cancelled") ? "interrupted" : "failed";
}

function errorMessage(error: { name: string; data?: unknown } | undefined) {
  if (!error) return "The coder stopped without saying why.";
  const message = (error.data as { message?: unknown } | undefined)?.message;
  return typeof message === "string" && message.trim() ? message.trim().slice(0, 500) : error.name;
}

/**
 * Turns one opencode session's events into timeline rows. Events from other sessions (subagents
 * run as child sessions) are left out for now.
 */
export class OpencodeItemMapper {
  private turn = 0;
  private readonly roles = new Map<string, "user" | "assistant">();
  private readonly texts = new Map<string, CodeItem & { type: "assistant_message" | "reasoning" }>();
  private readonly approvals = new Map<string, CodeItem & { type: "approval" }>();
  /** Rows still in progress, settled when the turn ends. */
  private readonly open = new Map<string, CodeItem>();

  private readonly sessionId: string;
  /** The run's folder, by each of its names: changed files are named relative to it. */
  private readonly roots: readonly string[];

  constructor(sessionId: string, roots: readonly string[] = []) {
    this.sessionId = sessionId;
    this.roots = roots;
  }

  /** Call before each prompt you send: rows after it belong to the new turn. */
  beginTurn() {
    return ++this.turn;
  }

  /**
   * Every way a turn ends settles what it left open, so nothing spins forever after a Stop or an
   * error (T3 Code's "terminal settlement" rule, docs/internals/03_providers.md).
   */
  map(event: Event): Mapped {
    const mapped = this.read(event);
    for (const item of mapped.items) {
      if (item.status === "pending" || item.status === "running" || item.status === "waiting") this.open.set(item.id, item);
      else this.open.delete(item.id);
    }
    if (!mapped.settled || !this.open.size) return mapped;
    const at = new Date().toISOString();
    const { status } = mapped.settled;
    const closed = [...this.open.values()].map((item): CodeItem => ({
      ...item,
      status: status === "completed" && (item.type === "assistant_message" || item.type === "reasoning") ? "completed" : status === "failed" ? "failed" : "interrupted",
      completedAt: item.completedAt ?? at,
    }));
    this.open.clear();
    return { ...mapped, items: [...mapped.items, ...closed] };
  }

  private read(event: Event): Mapped {
    switch (event.type) {
      case "message.updated": {
        if (event.properties.sessionID !== this.sessionId) return { items: [] };
        this.roles.set(event.properties.info.id, event.properties.info.role);
        return { items: [] };
      }
      case "message.part.updated": {
        const part = event.properties.part;
        if (part.sessionID !== this.sessionId) return { items: [] };
        if (part.type === "text" || part.type === "reasoning") {
          if (part.type === "text" && (this.roles.get(part.messageID) === "user" || part.synthetic || part.ignored)) return { items: [] };
          const item = {
            id: part.id,
            turn: this.turn,
            type: part.type === "text" ? "assistant_message" : "reasoning",
            text: part.text,
            status: part.time?.end ? "completed" : "running",
            title: null,
            startedAt: iso(part.time?.start),
            completedAt: iso(part.time?.end),
          } as CodeItem & { type: "assistant_message" | "reasoning" };
          this.texts.set(part.id, item);
          return { items: [item] };
        }
        if (part.type === "tool") {
          const state = part.state;
          const status = toolStatus(part);
          const base = {
            id: part.id,
            turn: this.turn,
            status,
            title: state.status === "running" || state.status === "completed" ? (state.title ?? null) : null,
            startedAt: iso(state.status === "pending" ? undefined : state.time.start),
            completedAt: iso(state.status === "completed" || state.status === "error" ? state.time.end : undefined),
          };
          // A running shell command streams what it has printed so far as metadata.output (opencode's
          // shell tool, a rolling tail), so its output shows while it runs, not only when it's done.
          const streamed = state.status === "running" && typeof state.metadata?.output === "string" ? state.metadata.output : undefined;
          const output = state.status === "completed" ? state.output : state.status === "error" ? state.error : streamed;
          const metadata = state.status === "completed" ? state.metadata : undefined;
          return { items: [toolItem(base, { name: part.tool, input: state.input, output, metadata }, this.roots)] };
        }
        return { items: [] };
      }
      case "message.part.delta": {
        const { sessionID, partID, field, delta } = event.properties;
        const item = this.texts.get(partID);
        if (sessionID !== this.sessionId || !item || field !== "text") return { items: [] };
        item.text += delta;
        return { items: [item] };
      }
      case "permission.asked": {
        const request = event.properties;
        if (request.sessionID !== this.sessionId) return { items: [] };
        const item: CodeItem & { type: "approval" } = {
          id: request.id,
          turn: this.turn,
          type: "approval",
          kind: approvalKind(request.permission, typeof request.metadata["tool"] === "string" ? request.metadata["tool"] : undefined),
          patterns: request.patterns,
          status: "waiting",
          title: request.permission,
          startedAt: new Date().toISOString(),
          completedAt: null,
        };
        this.approvals.set(item.id, item);
        return { items: [item] };
      }
      case "permission.replied": {
        const { sessionID, requestID, reply } = event.properties;
        const asked = this.approvals.get(requestID);
        if (sessionID !== this.sessionId || !asked) return { items: [] };
        this.approvals.delete(requestID);
        const decision = reply === "once" ? "accept" : reply === "always" ? "acceptAlways" : "decline";
        return { items: [{ ...asked, status: "completed", decision, completedAt: new Date().toISOString() }] };
      }
      case "session.status": {
        const status = event.properties.status;
        if (event.properties.sessionID !== this.sessionId || status.type !== "retry") return { items: [] };
        return { items: [], retry: { attempt: status.attempt, message: status.message } };
      }
      case "session.idle":
        return event.properties.sessionID === this.sessionId ? { items: [], settled: { status: "completed" } } : { items: [] };
      case "session.error": {
        const { sessionID, error } = event.properties;
        if (sessionID !== undefined && sessionID !== this.sessionId) return { items: [] };
        if (error?.name === "MessageAbortedError") return { items: [], settled: { status: "interrupted" } };
        const message = errorMessage(error);
        return {
          items: [{ id: `error-${event.id}`, turn: this.turn, type: "error", message, status: "failed", title: null, startedAt: new Date().toISOString(), completedAt: null }],
          settled: { status: "failed", error: message },
        };
      }
      default:
        return { items: [] };
    }
  }
}
