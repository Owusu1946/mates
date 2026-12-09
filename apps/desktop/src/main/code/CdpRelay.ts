/**
 * One preview page, shown to Playwright as a whole browser over the page's own debugger, so the
 * mate drives the same page you watch (ported from T3 Code's apps/desktop/src/preview/CdpRelay.ts).
 * Electron gives a page one debugger and no browser endpoint, so the relay answers the browser-level
 * commands Playwright sends while connecting and passes the page's commands and events through.
 *
 * Kept from T3 Code: the browser replies, the auto-attach announcement, a page session id, and
 * holding page events until Playwright has the page's frame tree. Left out: screencast pacing and
 * downloads, since we show the real window and previews never download.
 */

export interface CdpRelayTarget {
  /** A command to the page's debugger; `sessionId` is a child frame's or worker's own session. */
  readonly send: (method: string, params: Record<string, unknown>, sessionId: string | undefined) => Promise<unknown>;
  /** The page's own CDP target id; Playwright keys the main frame by it. */
  readonly targetId: () => Promise<string>;
  readonly url: () => string;
  readonly title: () => string;
  readonly userAgent: () => string;
}

export interface CdpRelayConnection {
  readonly receive: (raw: string) => void;
  /** An event from the page's debugger, with the child session it came from (empty for the page). */
  readonly event: (method: string, params: unknown, sessionId: string | undefined) => void;
}

interface CdpCommand {
  readonly id: number;
  readonly method: string;
  readonly params?: Record<string, unknown>;
  readonly sessionId?: string;
}

const isCommand = (value: unknown): value is CdpCommand =>
  typeof value === "object" && value !== null && typeof (value as { id?: unknown }).id === "number" && typeof (value as { method?: unknown }).method === "string";

/** What one message may hold; a bigger event would leave Playwright out of step, so the relay closes. */
const MAX_MESSAGE_CHARS = 64 * 1024 * 1024;

const BROWSER_CONTEXT_ID = "mates-preview";
export const PAGE_SESSION_ID = "mates-preview-page";
const ANNOUNCE = Symbol("announce");

/** Browser commands Playwright sends that a single preview page has nothing to do for. */
const ACKNOWLEDGED = new Set(["Target.setDiscoverTargets", "Browser.grantPermissions", "Browser.resetPermissions", "Browser.cancelDownload", "Browser.setDownloadBehavior"]);

export function createCdpRelayConnection(target: CdpRelayTarget, write: (message: string) => void, close: () => void): CdpRelayConnection {
  let closed = false;
  let attached = false;
  let initialized = false;
  let initialization: Promise<void> | undefined;
  let releaseInitialization: (() => void) | undefined;
  let initialEvents: string[] | undefined;
  let runtimeReset: Promise<unknown> | undefined;
  const sessions = new Map<string, "browser" | "page">([[PAGE_SESSION_ID, "page"]]);
  let sessionSequence = 0;

  const closeRelay = () => {
    closed = true;
    initialEvents = undefined;
    releaseInitialization?.();
    releaseInitialization = undefined;
    close();
  };
  const finishInitialization = () => {
    const pending = initialEvents;
    initialized = true;
    initialEvents = undefined;
    if (!closed) for (const message of pending ?? []) write(message);
    releaseInitialization?.();
    releaseInitialization = undefined;
    initialization = undefined;
  };
  const send = (message: Record<string, unknown>) => {
    if (closed) return false;
    const encoded = JSON.stringify(message);
    if (encoded.length > MAX_MESSAGE_CHARS) {
      // An error reply fails only that command; a dropped event can't be recovered.
      if (typeof message.id === "number") write(JSON.stringify({ id: message.id, error: { code: -32000, message: "CDP payload too large" }, ...(message.sessionId === undefined ? {} : { sessionId: message.sessionId }) }));
      else closeRelay();
      return false;
    }
    // Playwright installs its page listeners after its first frame-tree reply; until then the
    // page's events wait, in order.
    if (initialEvents !== undefined && message.sessionId === PAGE_SESSION_ID && typeof message.method === "string" && /^(?:(?:Page|Runtime)\.|Target\.(?:attachedToTarget|detachedFromTarget)$)/.test(message.method)) {
      initialEvents.push(encoded);
    } else write(encoded);
    return true;
  };
  const newSession = (kind: "browser" | "page") => {
    const sessionId = `mates-preview-${kind}-${++sessionSequence}`;
    sessions.set(sessionId, kind);
    return sessionId;
  };
  const targetInfo = async () => ({ targetId: await target.targetId(), type: "page", title: target.title(), url: target.url(), attached: true, canAccessOpener: false, browserContextId: BROWSER_CONTEXT_ID });

  const browserCommand = async (command: CdpCommand): Promise<unknown> => {
    if (ACKNOWLEDGED.has(command.method)) return {};
    switch (command.method) {
      case "Browser.getVersion":
        return { protocolVersion: "1.3", product: "Electron", revision: "", userAgent: target.userAgent(), jsVersion: "" };
      case "Target.getTargetInfo":
        return { targetInfo: { targetId: "browser", type: "browser", title: "", url: "", attached: true, canAccessOpener: false } };
      case "Target.getBrowserContexts":
        return { browserContextIds: [] };
      case "Target.getTargets":
        return { targetInfos: [await targetInfo()] };
      case "Target.attachToBrowserTarget":
        return { sessionId: newSession("browser") };
      case "Target.attachToTarget": {
        if (command.params?.targetId !== (await target.targetId())) throw new Error("Only this preview's page can be attached.");
        return { sessionId: newSession("page") };
      }
      case "Target.detachFromTarget": {
        const sessionId = command.params?.sessionId;
        if (typeof sessionId === "string" && sessionId !== PAGE_SESSION_ID) sessions.delete(sessionId);
        return {};
      }
      case "Target.setAutoAttach": {
        if (attached) return {};
        attached = true;
        return { [ANNOUNCE]: { method: "Target.attachedToTarget", params: { sessionId: PAGE_SESSION_ID, targetInfo: await targetInfo(), waitingForDebugger: false } } };
      }
      default:
        throw new Error(`Not supported for a preview page: ${command.method}`);
    }
  };

  const pageCommand = (command: CdpCommand): Promise<unknown> => {
    // A child frame's or worker's session is the debugger's own; the page's sessions are ours.
    const child = sessions.get(command.sessionId!) === "page" ? undefined : command.sessionId;
    // Child frames pause on auto-attach until resumed; only the page itself can skip this.
    if (command.method === "Runtime.runIfWaitingForDebugger" && child === undefined) return Promise.resolve({});
    if (command.method === "Emulation.setFocusEmulationEnabled") return Promise.resolve({});
    // A frame can load after the snapshot while Playwright's empty world script waits for the reply.
    if (command.sessionId === PAGE_SESSION_ID && command.method === "Page.addScriptToEvaluateOnNewDocument" && command.params?.source === "" && typeof command.params.worldName === "string") {
      return target.send(command.method, { ...command.params, runImmediately: true }, undefined);
    }
    // The shared debugger keeps Runtime enabled from an earlier connection, and a repeated enable
    // reports no existing contexts, which Playwright waits for: reset once per connection.
    if (command.method === "Runtime.enable" && child === undefined) {
      runtimeReset ??= target.send("Runtime.disable", {}, undefined).catch(() => undefined);
      return runtimeReset.then(() => target.send(command.method, command.params ?? {}, undefined));
    }
    return target.send(command.method, command.params ?? {}, child);
  };

  return {
    receive: (raw) => {
      if (closed) return;
      let command: unknown;
      try {
        command = JSON.parse(raw);
      } catch {
        return;
      }
      if (!isCommand(command)) return;
      const initializesPage = !initialized && initialization === undefined && command.sessionId === PAGE_SESSION_ID && command.method === "Page.getFrameTree";
      if (initializesPage) {
        initialization = new Promise<void>((resolve) => (releaseInitialization = resolve));
        initialEvents = [];
      }
      const run = () => (command.sessionId === undefined || sessions.get(command.sessionId) === "browser" ? browserCommand(command) : pageCommand(command));
      const result =
        initialization !== undefined && !initializesPage && command.sessionId === PAGE_SESSION_ID && command.method !== "Inspector.enable"
          ? initialization.then(() => {
              if (closed) throw new Error("The preview relay closed while connecting.");
              return run();
            })
          : run();
      const route = command.sessionId === undefined ? {} : { sessionId: command.sessionId };
      // Replies go out as commands finish, so a slow one can't hold up the rest.
      void result.then(
        (value) => {
          const announce = typeof value === "object" && value !== null && ANNOUNCE in value ? (value as { [ANNOUNCE]: Record<string, unknown> })[ANNOUNCE] : undefined;
          const sent = send({ id: command.id, result: announce ? {} : (value ?? {}), ...route });
          if (initializesPage) {
            if (sent) finishInitialization();
            else if (!closed) closeRelay();
          }
          if (announce) send(announce);
        },
        (cause: unknown) => {
          send({ id: command.id, error: { code: -32000, message: cause instanceof Error ? cause.message : String(cause) }, ...route });
          if (initializesPage && !closed) closeRelay();
        },
      );
    },
    event: (method, params, sessionId) => {
      if (!attached || method.startsWith("Page.download") || method.startsWith("Browser.download")) return;
      // Electron reports the page's own events with an empty session id.
      if (sessionId) {
        send({ method, params, sessionId });
        return;
      }
      for (const [id, kind] of sessions) if (kind === "page") send({ method, params, sessionId: id });
    },
  };
}
