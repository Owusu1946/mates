import { APP_PROTOCOL_VERSION } from "./helper.js";
import { APP_LIMITS, utf8Bytes, type AppAppUse, type AppUse } from "./input.js";

/**
 * The host side of an app's bridge (MCP Apps, io.modelcontextprotocol/ui): what the desktop, the
 * phone and a shared link's page each run for one app frame. It never touches a window: the
 * platform hands it each message from the frame (only ones whose source is that frame) and an
 * adapter for the rest, so the same rules hold everywhere and are tested once.
 *
 * Read-only (a shared link): send and setContext resolve and do nothing, and apps are never called.
 * Shared data and questions to the mate still work there, when the page asked for them.
 */

export const BRIDGE_LIMITS = {
  messageBytes: 1_000_000,
  minHeight: 48,
  maxHeight: 720,
  linkChars: 2_048,
  stateKey: 200,
  stateValueBytes: 64 * 1024,
  /** A question to the mate, and what a selection or a pick may carry. */
  askChars: 4_000,
  quoteChars: 1_000,
  /** [window ms, max calls]: every window must have room. */
  rates: {
    message: [[3_000, 1], [600_000, 10]],
    openLink: [[2_000, 1]],
    rpc: [[10_000, 10], [600_000, 120]],
    ask: [[10_000, 1], [3_600_000, 30]],
  },
} as const;

export const RPC = { notFound: -32601, invalidParams: -32602, refused: -32000 } as const;

type Rate = keyof typeof BRIDGE_LIMITS.rates;
type Json = Record<string, unknown>;

export type BridgeAdapter = {
  /** To the frame. */
  post(message: Json): void;
  send(text: string): Promise<void>;
  open(url: string): Promise<void> | void;
  setContext(text: string): Promise<void> | void;
  state: { get(key: string): Promise<unknown>; set(key: string, value: unknown): Promise<void>; keys(): Promise<string[]> };
  /** The same data for everyone with the page; append adds to a list without overwriting anyone. */
  shared: { get(key: string): Promise<unknown>; set(key: string, value: unknown): Promise<void>; keys(): Promise<string[]>; append(key: string, item: unknown): Promise<void> };
  /** A question to the mate; its short answer. */
  ask(prompt: string): Promise<string>;
  /** A snapshot the mate saved for the page, by name. */
  data(name: string): Promise<unknown>;
  callApp(app: string, tool: string, args: Json): Promise<unknown>;
  /** Text the person selected in the page (empty when they let go), and a part they picked in Point mode. */
  selected?(text: string): void;
  pointed?(part: { tag: string; text: string; selector: string }): void;
  pointEnded?(): void;
  resize(height: number): void;
  /** The host's own word that the person clicked or typed in the frame just now; never the page's. */
  engaged(): boolean;
  now(): number;
};

export type BridgeOptions = {
  adapter: BridgeAdapter;
  theme: "light" | "dark";
  platform: "desktop" | "mobile" | "web";
  readOnly: boolean;
  uses: AppUse[];
  apps: AppAppUse[];
  maxHeight?: number;
};

export type AppBridge = {
  handle(data: unknown): void;
  setTheme(theme: "light" | "dark"): void;
  /** Point mode: the person picks parts of the page to talk about. */
  point(on: boolean): void;
  readonly initialized: boolean;
};

const record = (value: unknown): value is Json => Boolean(value) && typeof value === "object" && !Array.isArray(value);

/** Text from MCP content blocks ({type: "text", text}), joined; null when there's none. */
function textOf(params: Json): string | null {
  const content = Array.isArray(params.content) ? params.content : [];
  const text = content.map((part) => (record(part) && part.type === "text" && typeof part.text === "string" ? part.text : "")).join("\n").trim();
  return text || null;
}

function jsonBytes(value: unknown): number | null {
  try {
    const text = JSON.stringify(value);
    if (text === undefined) return null;
    // A third of the limit in UTF-16 units is under it in bytes.
    return text.length * 3 <= BRIDGE_LIMITS.messageBytes ? text.length : utf8Bytes(text);
  } catch {
    return null;
  }
}

export function createAppBridge(options: BridgeOptions): AppBridge {
  const { adapter } = options;
  const calls: Record<Rate, number[]> = { message: [], openLink: [], rpc: [], ask: [] };
  let theme = options.theme;
  let initialized = false;

  const allowed = (rate: Rate) => {
    const now = adapter.now();
    const windows = BRIDGE_LIMITS.rates[rate];
    const longest = Math.max(...windows.map(([ms]) => ms));
    const recent = calls[rate].filter((at) => now - at < longest);
    if (windows.some(([ms, max]) => recent.filter((at) => now - at < ms).length >= max)) {
      calls[rate] = recent;
      return false;
    }
    calls[rate] = [...recent, now];
    return true;
  };

  const answer = (id: unknown, result: Json) => adapter.post({ jsonrpc: "2.0", id, result });
  const refuse = (id: unknown, code: number, message: string) => adapter.post({ jsonrpc: "2.0", id, error: { code, message } });
  const settle = (id: unknown, work: () => Promise<Json>) =>
    work().then(
      (result) => answer(id, result),
      (error: unknown) => refuse(id, RPC.refused, error instanceof Error ? error.message.slice(0, 300) : "That didn’t work."),
    );

  const capabilities = () => ({
    openLinks: {},
    logging: {},
    ...(options.readOnly ? {} : { message: { text: {} }, updateModelContext: { text: {} } }),
  });

  function request(id: unknown, method: string, params: Json) {
    switch (method) {
      case "ui/initialize":
        return answer(id, {
          protocolVersion: APP_PROTOCOL_VERSION,
          hostInfo: { name: "Mates", version: "1" },
          hostCapabilities: capabilities(),
          hostContext: { theme, platform: options.platform, displayMode: "inline", containerDimensions: { maxHeight: options.maxHeight ?? BRIDGE_LIMITS.maxHeight } },
        });
      case "ui/message": {
        const text = textOf(params);
        if (!text || text.length > APP_LIMITS.messageText) return refuse(id, RPC.invalidParams, `A message is 1 to ${APP_LIMITS.messageText} characters.`);
        if (options.readOnly) return answer(id, {});
        if (!allowed("message")) return refuse(id, RPC.refused, "The page is sending messages too fast.");
        return settle(id, async () => (await adapter.send(text), {}));
      }
      case "ui/open-link": {
        const url = typeof params.url === "string" && params.url.length <= BRIDGE_LIMITS.linkChars ? params.url : "";
        if (!/^(https?:\/\/|mailto:)/i.test(url)) return refuse(id, RPC.invalidParams, "Only web and email links open.");
        if (!allowed("openLink")) return refuse(id, RPC.refused, "One link at a time.");
        return settle(id, async () => (await adapter.open(url), {}));
      }
      case "ui/update-model-context": {
        const text = textOf(params);
        if (text && text.length > APP_LIMITS.contextText) return refuse(id, RPC.invalidParams, `Context is at most ${APP_LIMITS.contextText} characters.`);
        if (options.readOnly) return answer(id, {});
        return settle(id, async () => (await adapter.setContext(text ?? ""), {}));
      }
      case "mates/state/get":
      case "mates/state/set":
      case "mates/state/keys": {
        if (!options.uses.includes("state")) return refuse(id, RPC.refused, "This page didn’t ask to save state.");
        if (!allowed("rpc")) return refuse(id, RPC.refused, "Too many calls; slow down.");
        if (method === "mates/state/keys") return settle(id, async () => ({ keys: await adapter.state.keys() }));
        const key = typeof params.key === "string" ? params.key : "";
        if (!key || key.length > BRIDGE_LIMITS.stateKey) return refuse(id, RPC.invalidParams, `A key is 1 to ${BRIDGE_LIMITS.stateKey} characters.`);
        if (method === "mates/state/get") return settle(id, async () => ({ value: await adapter.state.get(key) }));
        const bytes = "value" in params ? jsonBytes(params.value) : 0;
        if (bytes === null || bytes > BRIDGE_LIMITS.stateValueBytes) return refuse(id, RPC.invalidParams, `A value is JSON, at most ${BRIDGE_LIMITS.stateValueBytes} bytes.`);
        return settle(id, async () => (await adapter.state.set(key, params.value), {}));
      }
      case "mates/shared/get":
      case "mates/shared/set":
      case "mates/shared/keys":
      case "mates/shared/append": {
        if (!options.uses.includes("shared")) return refuse(id, RPC.refused, "This page didn’t ask to share data.");
        if (!allowed("rpc")) return refuse(id, RPC.refused, "Too many calls; slow down.");
        if (method === "mates/shared/keys") return settle(id, async () => ({ keys: await adapter.shared.keys() }));
        const key = typeof params.key === "string" ? params.key : "";
        if (!key || key.length > BRIDGE_LIMITS.stateKey) return refuse(id, RPC.invalidParams, `A key is 1 to ${BRIDGE_LIMITS.stateKey} characters.`);
        if (method === "mates/shared/get") return settle(id, async () => ({ value: await adapter.shared.get(key) }));
        const field = method === "mates/shared/append" ? "item" : "value";
        const bytes = field in params ? jsonBytes(params[field]) : 0;
        if (bytes === null || bytes > BRIDGE_LIMITS.stateValueBytes) return refuse(id, RPC.invalidParams, `A value is JSON, at most ${BRIDGE_LIMITS.stateValueBytes} bytes.`);
        if (method === "mates/shared/append") {
          if (!("item" in params)) return refuse(id, RPC.invalidParams, "Send the item to add.");
          return settle(id, async () => (await adapter.shared.append(key, params.item), {}));
        }
        return settle(id, async () => (await adapter.shared.set(key, params.value), {}));
      }
      case "mates/ask": {
        if (!options.uses.includes("ask")) return refuse(id, RPC.refused, "This page didn’t ask to talk to the mate.");
        const prompt = typeof params.prompt === "string" ? params.prompt.trim() : "";
        if (!prompt || prompt.length > BRIDGE_LIMITS.askChars) return refuse(id, RPC.invalidParams, `A question is 1 to ${BRIDGE_LIMITS.askChars} characters.`);
        if (!allowed("ask")) return refuse(id, RPC.refused, "One question at a time; try again in a moment.");
        return settle(id, async () => ({ text: await adapter.ask(prompt) }));
      }
      case "mates/data/get": {
        if (!options.uses.includes("data")) return refuse(id, RPC.refused, "This page didn’t ask for saved data.");
        const name = typeof params.name === "string" ? params.name : "";
        if (!/^[a-z0-9_-]{1,60}$/i.test(name)) return refuse(id, RPC.invalidParams, "A snapshot's name is 1 to 60 letters, digits, - or _.");
        if (!allowed("rpc")) return refuse(id, RPC.refused, "Too many calls; slow down.");
        return settle(id, async () => ({ value: await adapter.data(name) }));
      }
      case "mates/apps/call": {
        if (options.readOnly) return refuse(id, RPC.refused, "Shared pages can’t use your apps.");
        const app = typeof params.app === "string" ? params.app : "";
        const tool = typeof params.tool === "string" ? params.tool : "";
        const declared = options.apps.find((entry) => entry.app === app);
        if (!declared || !declared.tools.includes(tool)) return refuse(id, RPC.refused, `This page didn’t ask to use ${tool || "that"} in ${app || "an app"}.`);
        if (!adapter.engaged()) return refuse(id, RPC.refused, "Apps answer only after you click in the page.");
        if (!allowed("rpc")) return refuse(id, RPC.refused, "Too many calls; slow down.");
        const args = record(params.arguments) ? params.arguments : {};
        return settle(id, async () => ({ result: await adapter.callApp(app, tool, args) }));
      }
      default:
        return refuse(id, RPC.notFound, `${method} isn’t something this host does.`);
    }
  }

  function notification(method: string, params: Json) {
    if (method === "ui/notifications/initialized") {
      initialized = true;
      return;
    }
    if (method === "ui/notifications/size-changed" && typeof params.height === "number" && Number.isFinite(params.height)) {
      adapter.resize(Math.round(Math.min(options.maxHeight ?? BRIDGE_LIMITS.maxHeight, Math.max(BRIDGE_LIMITS.minHeight, params.height))));
    }
    // What the page says the person selected or picked is the page's word: clipped, and only ever quoted.
    const clip = (value: unknown, max: number) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "");
    if (method === "mates/notifications/selection") adapter.selected?.(clip(params.text, BRIDGE_LIMITS.quoteChars));
    if (method === "mates/pointed") {
      const text = clip(params.text, BRIDGE_LIMITS.quoteChars);
      if (text) adapter.pointed?.({ tag: clip(params.tag, 20).toLowerCase(), text, selector: clip(params.selector, 300) });
    }
    if (method === "mates/point-ended") adapter.pointEnded?.();
  }

  return {
    handle(data) {
      if (!record(data) || data.jsonrpc !== "2.0" || typeof data.method !== "string") return;
      const bytes = jsonBytes(data);
      if (bytes === null || bytes > BRIDGE_LIMITS.messageBytes) return;
      const params = record(data.params) ? data.params : {};
      const id = data.id;
      if (typeof id === "string" || (typeof id === "number" && Number.isFinite(id))) request(id, data.method, params);
      else notification(data.method, params);
    },
    point(on) {
      if (initialized) adapter.post({ jsonrpc: "2.0", method: "mates/point", params: { on } });
    },
    setTheme(next) {
      theme = next;
      if (initialized) adapter.post({ jsonrpc: "2.0", method: "ui/notifications/host-context-changed", params: { theme } });
    },
    get initialized() {
      return initialized;
    },
  };
}
