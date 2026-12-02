import * as Electron from "electron";
import { areaPage, parsePicked } from "./AreaPicker.logic.ts";
import type { Rect } from "./ScreenContext.logic.ts";

/**
 * Lets you drag a box over part of a display (AreaPicker.logic.ts): a dimmed, see-through window
 * over it that takes the mouse until you let go or press Esc, and is left out of the capture.
 * Resolves with the box in screen points, or null when you cancel.
 */
export async function pickArea(display: Electron.Display, tint: string): Promise<Rect | null> {
  const picker = new Electron.BrowserWindow({
    ...display.bounds,
    show: false,
    frame: false,
    transparent: true,
    hasShadow: false,
    skipTaskbar: true,
    resizable: false,
    movable: false,
    fullscreenable: false,
    enableLargerThanScreen: true,
    alwaysOnTop: true,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  picker.setContentProtection(true);
  picker.setAlwaysOnTop(true, "screen-saver");
  if (process.platform === "darwin") picker.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
  try {
    await picker.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(areaPage(tint, process.platform === "darwin" ? 10 : 0))}`);
    picker.setBounds(display.bounds);
    picker.show();
    picker.focus();
    const closed = new Promise<null>((resolve) => picker.once("closed", () => resolve(null)));
    const picked: unknown = await Promise.race([picker.webContents.executeJavaScript("window.picked"), closed]);
    const area = parsePicked(picked, display.bounds);
    return area && { x: display.bounds.x + area.x, y: display.bounds.y + area.y, width: area.width, height: area.height };
  } catch {
    return null;
  } finally {
    if (!picker.isDestroyed()) picker.destroy();
  }
}
