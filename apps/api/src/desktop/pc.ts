import type { Desktop, ScreenElement, Screenshot } from "./types.js";


export type PcCall = (method: string, params: Record<string, unknown>, timeoutMs?: number) => Promise<unknown>;

export type PcWindow = { id: string; title: string; app: string };

type PcState = {
  jpegBase64: string;
  width: number;
  height: number;
  window: PcWindow | null;
  elements: (ScreenElement & { secret?: boolean })[];
  windows: (PcWindow & { minimized?: boolean })[];
};

export class PcDesktopError extends Error {
  readonly code: string | undefined;
  constructor(message: string, code?: string) {
    super(message);
    this.name = "PcDesktopError";
    this.code = code;
  }
}

export function pcErrorMessage(code: string | undefined): string | null {
  switch (code) {
    case "PC_OFFLINE": return "Your PC went offline. Open Mates on your PC and try again.";
    case "PC_PAUSED": return "Your PC is paused. Resume it in Mates on your PC to carry on.";
    case "PC_TIMEOUT": return "Your PC stopped answering.";
    case "NOT_YOURS": return "That PC is linked to another account.";
    case "SCREEN_NOT_ALLOWED": return "Your PC hasn't allowed screen use. Turn on See the screen in Mates on your PC.";
    case "PC_UNSUPPORTED": return "Mates on this PC can't use its screen yet (Windows only for now).";
    case "PC_DRIVER_UNAVAILABLE": return "Mates couldn't start screen control on your PC. Restart the app and try again.";
    default: return null;
  }
}

const codeOf = (error: unknown) => (error && typeof error === "object" && "code" in error ? String((error as { code: unknown }).code) : undefined);

function rethrow(error: unknown): never {
  const code = codeOf(error);
  const message = pcErrorMessage(code);
  if (message) throw new PcDesktopError(message, code);
  throw error;
}

const STATE_TIMEOUT_MS = 30_000;
const ACT_TIMEOUT_MS = 20_000;
const OPEN_TIMEOUT_MS = 30_000;

export async function connectPcDesktop(options: { deviceId: string; goalId: string; mateName: string; call: PcCall }): Promise<Desktop> {
  const { goalId, call } = options;
  const send = (method: string, params: Record<string, unknown> = {}, timeoutMs = ACT_TIMEOUT_MS) => call(method, { goalId, ...params }, timeoutMs).catch(rethrow);
  await send("pc.session.start", { mateName: options.mateName });

  let latest: Promise<PcState> | null = null;
  let windows: PcWindow[] = [];
  const look = () => {
    const pending = (send("state", {}, STATE_TIMEOUT_MS) as Promise<PcState>).then((state) => {
      windows = (state.windows ?? []).map(({ id, title, app }) => ({ id, title, app }));
      return state;
    });
    latest = pending;
    pending.catch(() => {
      if (latest === pending) latest = null;
    });
    return pending;
  };

  return {
    id: `pc:${options.deviceId}`,
    async screenshot(): Promise<Screenshot> {
      const state = await look();
      return { jpegBase64: state.jpegBase64, width: state.width, height: state.height };
    },
    async elements(limit = 150) {
      const state = await (latest ?? look());
      return (state.elements ?? []).slice(0, limit).map((element) => ({
        id: element.id, role: element.role, name: element.name, bounds: element.bounds, focused: element.focused === true, secret: element.secret === true,
      }));
    },
    async windows() {
      if (latest) await latest.catch(() => undefined);
      return windows;
    },
    async move(x, y) {
      await send("move", { x, y });
    },
    async click(x, y, clickOptions) {
      await send("click", clickOptions?.element
        ? { element: clickOptions.element, button: clickOptions.button ?? "left", double: clickOptions.double === true }
        : { x, y, button: clickOptions?.button ?? "left", double: clickOptions?.double === true });
    },
    async drag(fromX, fromY, toX, toY) {
      await send("drag", { fx: fromX, fy: fromY, tx: toX, ty: toY });
    },
    async scroll(x, y, direction, amount = 3) {
      await send("scroll", { x, y, direction, amount });
    },
    async type(text) {
      await send("type", { text });
    },
    async press(key, modifiers) {
      await send("press", { key, modifiers: modifiers ?? [] });
    },
    async hotkey(keys) {
      await send("hotkey", { keys });
    },
    async exec() {
      throw new Error("No shell on your PC");
    },
    async openApp(name) {
      const result = (await send("app.open", { name }, OPEN_TIMEOUT_MS)) as { window?: PcWindow | null } | null;
      return result?.window ? `opened ${result.window.app || name}: "${result.window.title}"` : `asked Windows to open ${name}; its window hasn't appeared yet`;
    },
    async focusWindow(id) {
      const result = (await send("window.focus", { id })) as { window?: PcWindow } | null;
      return result?.window ? `now working in "${result.window.title}" (${result.window.app})` : "switched";
    },
    async caption() {
    },
    async startRecording() {
      return null;
    },
    async stopRecording() {
      return null;
    },
    async end() {
      await call("pc.session.end", { goalId }, 5_000).catch(() => undefined);
    },
  };
}
