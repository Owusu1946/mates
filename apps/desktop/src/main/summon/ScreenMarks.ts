import * as Electron from "electron";
import { frontWindow } from "./FrontWindow.ts";
import type { Rect } from "./ScreenContext.logic.ts";
import { type DrawnMark, type Look, MARK_MS, type Mark, marksPage, overlayMarks, placeMark, type Point, stepsPage, windowMoved } from "./ScreenMarks.logic.ts";


export type PointResult = { shown: number; steps: number } | { error: "moved" | "none" };

const PANEL = { width: 560, height: 64 };

function overlayWindow(bounds: Rect, options: Partial<Electron.BrowserWindowConstructorOptions> = {}) {
  const window = new Electron.BrowserWindow({
    ...bounds,
    show: false,
    frame: false,
    transparent: true,
    hasShadow: false,
    focusable: false,
    skipTaskbar: true,
    resizable: false,
    movable: false,
    fullscreenable: false,
    enableLargerThanScreen: true,
    alwaysOnTop: true,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
    ...options,
  });
  window.setContentProtection(true);
  window.setAlwaysOnTop(true, "screen-saver");
  if (process.platform === "darwin") window.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
  return window;
}

export function createScreenMarks() {
  let overlay: Electron.BrowserWindow | null = null;
  let panel: Electron.BrowserWindow | null = null;
  let fadeTimer: ReturnType<typeof setTimeout> | undefined;
  let current = 0;

  const clear = () => {
    current++;
    clearTimeout(fadeTimer);
    for (const window of [overlay, panel]) if (window && !window.isDestroyed()) window.destroy();
    overlay = null;
    panel = null;
  };

  const draw = (marks: DrawnMark[], display: Rect) => overlay && !overlay.isDestroyed() ? overlay.webContents.executeJavaScript(`window.draw(${JSON.stringify(overlayMarks(marks, display))})`).catch(() => undefined) : undefined;

  const walk = async (run: number, point: Point, look: Look, place: (marks: Mark[], moved: { x: number; y: number }) => DrawnMark[], moved: { x: number; y: number }) => {
    let index = 0;
    while (run === current && panel && !panel.isDestroyed()) {
      const step = point.steps[index]!;
      await panel.webContents.executeJavaScript(`window.show(${JSON.stringify({ index, total: point.steps.length, text: step.text })})`).catch(() => undefined);
      const action: unknown = await panel.webContents.executeJavaScript("window.action()").catch(() => "done");
      if (run !== current) return;
      if (action === "done" || (action === "next" && index === point.steps.length - 1)) return clear();
      index = Math.max(0, Math.min(point.steps.length - 1, index + (action === "next" ? 1 : -1)));
      const now = windowMoved(look, await frontWindow()) ?? moved;
      await draw(place(point.steps[index]!.marks, now), look.display);
    }
  };

  return {
    clear,
    async show(point: Point, look: Look, tint: string): Promise<PointResult> {
      clear();
      const run = current;
      const moved = windowMoved(look, await frontWindow());
      if (!moved) return { error: "moved" };
      const place = (marks: Mark[], by: { x: number; y: number }) => marks.flatMap((mark) => placeMark(mark, look, by) ?? []);
      const first = place(point.steps.length ? point.steps[0]!.marks : point.marks, moved);
      if (!first.length && !point.steps.length) return { error: "none" };
      if (run !== current) return { error: "none" };

      overlay = overlayWindow(look.display);
      overlay.setIgnoreMouseEvents(true);
      await overlay.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(marksPage(tint))}`).catch(() => undefined);
      if (run !== current || overlay.isDestroyed()) return { error: "none" };
      overlay.setBounds(look.display);
      overlay.showInactive();
      await draw(first, look.display);
      if (!point.steps.length) {
        fadeTimer = setTimeout(clear, MARK_MS);
        return { shown: first.length, steps: 0 };
      }

      const { x, y, width, height } = look.display;
      panel = overlayWindow({ x: Math.round(x + (width - PANEL.width) / 2), y: Math.round(y + height - PANEL.height - 72), ...PANEL }, { acceptFirstMouse: true });
      await panel.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(stepsPage(tint))}`).catch(() => undefined);
      if (run !== current || panel.isDestroyed()) return { error: "none" };
      panel.showInactive();
      void walk(run, point, look, place, moved);
      return { shown: first.length, steps: point.steps.length };
    },
  };
}
