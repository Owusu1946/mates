import * as Electron from "electron";
import { CAPTURE_MAX_BYTES, captureSize, JPEG_QUALITIES, mayCapture, SHRINK_STEPS } from "./ScreenCapture.logic.ts";
import { createScreenGlow } from "./ScreenGlow.ts";
import { parseGlow } from "./ScreenGlow.logic.ts";

/**
 * "Look at my screen" from the summon bar or the notch: the display the bar is on, captured the
 * moment you send with the eye on, as a JPEG under the API's 4 MB limit. The bars themselves are
 * left out of every capture (setContentProtection in their windows), so the mate sees your screen,
 * not the bar. Only those two pages may ask; on a Mac, only once Screen Recording is allowed.
 */

export type ScreenCapture = { data: Uint8Array; width: number; height: number } | { error: "permission" | "failed" };

/** Where Mates gets Screen Recording on a Mac. */
const SCREEN_SETTINGS = "x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture";

function jpegUnderLimit(image: Electron.NativeImage): { data: Buffer; size: Electron.Size } | null {
  for (const scale of [1, ...SHRINK_STEPS]) {
    const sized = scale === 1 ? image : image.resize({ width: Math.round(image.getSize().width * scale), quality: "good" });
    for (const quality of JPEG_QUALITIES) {
      const data = sized.toJPEG(quality);
      if (data.length <= CAPTURE_MAX_BYTES) return { data, size: sized.getSize() };
    }
  }
  return null;
}

export function installScreenCapture(appOrigins: string[]) {
  const allowed = (event: Electron.IpcMainInvokeEvent | Electron.IpcMainEvent) => mayCapture(event.senderFrame?.url, appOrigins);
  const glow = createScreenGlow();

  // While the eye is on, your screen's edges glow in the mate's colour, so you know it can look.
  Electron.ipcMain.on("mates:screen-glow", (event, value: unknown) => {
    const request = allowed(event) ? parseGlow(value) : null;
    if (request) glow.set(request.state, Electron.BrowserWindow.fromWebContents(event.sender), request.tint, request.name);
  });

  /** On a Mac: granted, denied or not asked yet; elsewhere always granted. */
  Electron.ipcMain.handle("mates:screen-permission", (event) => {
    if (!allowed(event)) return "denied";
    return process.platform === "darwin" ? Electron.systemPreferences.getMediaAccessStatus("screen") : "granted";
  });

  Electron.ipcMain.handle("mates:screen-capture", async (event): Promise<ScreenCapture> => {
    if (!allowed(event)) return { error: "failed" };
    if (process.platform === "darwin" && Electron.systemPreferences.getMediaAccessStatus("screen") === "denied") return { error: "permission" };
    const window = Electron.BrowserWindow.fromWebContents(event.sender);
    const display = window ? Electron.screen.getDisplayMatching(window.getBounds()) : Electron.screen.getPrimaryDisplay();
    try {
      // The first ask on a Mac shows the system's Screen Recording prompt.
      const sources = await Electron.desktopCapturer.getSources({ types: ["screen"], thumbnailSize: captureSize(display.size, display.scaleFactor) });
      const source = sources.find((candidate) => candidate.display_id === String(display.id)) ?? sources[0];
      if (!source || source.thumbnail.isEmpty()) return { error: process.platform === "darwin" ? "permission" : "failed" };
      const jpeg = jpegUnderLimit(source.thumbnail);
      // The edges brighten for a moment: it looked.
      if (jpeg) glow.captured();
      return jpeg ? { data: new Uint8Array(jpeg.data), width: jpeg.size.width, height: jpeg.size.height } : { error: "failed" };
    } catch {
      return { error: "failed" };
    }
  });

  Electron.ipcMain.on("mates:screen-settings", (event) => {
    if (allowed(event) && process.platform === "darwin") void Electron.shell.openExternal(SCREEN_SETTINGS);
  });
}
