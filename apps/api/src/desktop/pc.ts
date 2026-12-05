import type { Desktop, ScreenElement, Screenshot } from "./types.js";

/**
 * The user's own PC as the agent's Desktop: every method is a call over the PC link (pc/pc-call.ts
 * callPc) to the desktop app, which does it with Cua Driver (apps/desktop/src/main/pc/PcDesktop.ts).
 *
 * - One `state` call per step gives both the screenshot and the controls: screenshot() asks for a
 *   fresh one, and elements() reads the same answer.
 * - The screenshot is one window of theirs (at most 1366 px on the long edge). Every x/y the agent
 *   sends is a pixel in that screenshot; the PC maps it back to the window.
 * - Elements carry the driver's token as their id, so a click on a numbered control goes by token.
 * - No shell (exec throws), no files (no readFile), no caption or recording yet: it's their screen.
 */

export type PcCall = (method: string, params: Record<string, unknown>, timeoutMs?: number) => Promise<unknown>;

export type PcWindow = { id: string; title: string; app: string };

/** What the PC's `state` answers (PcDesktop.ts), as far as the agent reads it. */
type PcState = {
  jpegBase64: string;
  width: number;
  height: number;
  window: PcWindow | null;
  elements: (ScreenElement & { secret?: boolean })[];
  windows: (PcWindow & { minimized?: boolean })[];
};

/** A failure on the PC, in words for the user: the goal fails with this message, not a generic one. */
export class PcDesktopError extends Error {
  readonly code: string | undefined;
  constructor(message: string, code?: string) {
    super(message);
    this.name = "PcDesktopError";
    this.code = code;
  }
}

/** The PC link's codes (pc-link.logic.ts PcError, PcDesktop's refusals) as sentences. */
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

/** Errors that end the goal (the PC is gone, paused or not allowed) become PcDesktopError; others stay as they are, for the step's history. */
function rethrow(error: unknown): never {
  const code = codeOf(error);
  const message = pcErrorMessage(code);
  if (message) throw new PcDesktopError(message, code);
  throw error;
}

const STATE_TIMEOUT_MS = 30_000;
const ACT_TIMEOUT_MS = 20_000;
/** Opening an app can take a few seconds for its window to appear. */
const OPEN_TIMEOUT_MS = 30_000;

/**
 * Starts the goal's session on the PC (the mate's named cursor) and returns its Desktop.
 * `end()` closes the session; the agent calls it when the goal ends.
 */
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
    // A failed look isn't kept: the next screenshot() asks again.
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
    // The PC types at its own pace; text is never logged on either side.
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
      // The HUD on the PC comes with PR 3; the user sees the mate's cursor meanwhile.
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
