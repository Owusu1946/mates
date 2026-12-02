import * as Electron from "electron";
import { pickArea } from "./AreaPicker.ts";
import { MIN_AREA } from "./AreaPicker.logic.ts";
import { frontWindow, warmFrontWindow } from "./FrontWindow.ts";
import { CAPTURE_MAX_BYTES, JPEG_QUALITIES, mayCapture, SHRINK_STEPS } from "./ScreenCapture.logic.ts";
import { cropOf, fillsDisplay, fitWithin, fullSize, OVERVIEW_WIDTH, privateWindow, type Rect, screenChanged, screenDetails, screenHash, HASH_SIZE, visiblePart, WINDOW_MAX_SIDE } from "./ScreenContext.logic.ts";
import { createScreenGlow } from "./ScreenGlow.ts";
import { createScreenMarks, type PointResult } from "./ScreenMarks.ts";
import { type Look, parsePoint } from "./ScreenMarks.logic.ts";
import { readScreenText } from "./ScreenText.ts";
import { screenElements, screenTextDetails } from "./ScreenText.logic.ts";
import { parseGlow } from "./ScreenGlow.logic.ts";

/**
 * "Look at my screen" from the summon bar or the notch, the moment you send with the eye on:
 * the window you were working in, sharp, the whole display it's on, small, and what they are
 * ("Screen details.json": the app, the window's title and where it sits, plus its exact text, what
 * you've selected and its controls, read through the system's accessibility). A password manager or
 * a private browser window in front is never captured. "Area" captures just a part you drag over.
 * The bars themselves are left out of every capture (setContentProtection in their windows), so
 * the mate sees your screen, not the bar. Only those two pages may ask; on a Mac, only once Screen
 * Recording is allowed.
 */

export type ScreenShot = { name: string; data: Uint8Array; width: number; height: number };
export type ScreenLook = { shots: ScreenShot[]; details: string } | { error: "permission" | "failed" } | { error: "private"; app: string };
export type ScreenArea = { shot: ScreenShot } | { cancelled: true } | { error: "permission" | "failed" };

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

function shot(name: string, image: Electron.NativeImage, maxSide: number): ScreenShot | null {
  const size = image.getSize();
  const fit = fitWithin(size, maxSide);
  const jpeg = jpegUnderLimit(fit.width === size.width ? image : image.resize({ ...fit, quality: "best" }));
  return jpeg && { name, data: new Uint8Array(jpeg.data), width: jpeg.size.width, height: jpeg.size.height };
}

const denied = () => process.platform === "darwin" && Electron.systemPreferences.getMediaAccessStatus("screen") === "denied";

/** The display at its real pixels (the first ask on a Mac shows the Screen Recording prompt). */
async function displayImage(display: Electron.Display): Promise<Electron.NativeImage | { error: "permission" | "failed" }> {
  try {
    const sources = await Electron.desktopCapturer.getSources({ types: ["screen"], thumbnailSize: fullSize(display.size, display.scaleFactor) });
    const source = sources.find((candidate) => candidate.display_id === String(display.id)) ?? sources[0];
    if (!source || source.thumbnail.isEmpty()) return { error: process.platform === "darwin" ? "permission" : "failed" };
    return source.thumbnail;
  } catch {
    return { error: "failed" };
  }
}

function cropped(image: Electron.NativeImage, rect: Rect, display: Electron.Display, min?: number) {
  const crop = cropOf(rect, display.bounds, image.getSize(), min);
  return crop && image.crop(crop);
}

export function installScreenCapture(appOrigins: string[]) {
  const allowed = (event: Electron.IpcMainInvokeEvent | Electron.IpcMainEvent) => mayCapture(event.senderFrame?.url, appOrigins);
  const glow = createScreenGlow();
  const marks = createScreenMarks();
  let tint = "#0a84ff";
  // What the last look saw and the last area picked, for placing a mate's marks on them.
  let lastLook: Look | null = null;
  let lastArea: { display: Rect; rect: Rect } | null = null;
  // The last look's fingerprint, so the next can say whether anything changed.
  let lastHash: string | null = null;

  // While the eye is on, your screen's edges glow in the mate's colour, so you know it can look.
  Electron.ipcMain.on("mates:screen-glow", (event, value: unknown) => {
    const request = allowed(event) ? parseGlow(value) : null;
    if (!request) return;
    tint = request.tint;
    // The eye is on: have the front window's lookup ready for when you send.
    if (request.state === "armed") warmFrontWindow();
    glow.set(request.state, Electron.BrowserWindow.fromWebContents(event.sender), request.tint, request.name);
  });

  /** On a Mac: granted, denied or not asked yet; elsewhere always granted. */
  Electron.ipcMain.handle("mates:screen-permission", (event) => {
    if (!allowed(event)) return "denied";
    return process.platform === "darwin" ? Electron.systemPreferences.getMediaAccessStatus("screen") : "granted";
  });

  Electron.ipcMain.handle("mates:screen-capture", async (event): Promise<ScreenLook> => {
    if (!allowed(event)) return { error: "failed" };
    if (denied()) return { error: "permission" };
    const bar = Electron.BrowserWindow.fromWebContents(event.sender);
    const front = await frontWindow();
    const secret = front && privateWindow(front);
    if (secret) return { error: "private", app: secret };
    const display = front ? Electron.screen.getDisplayMatching(front.bounds) : bar ? Electron.screen.getDisplayMatching(bar.getBounds()) : Electron.screen.getPrimaryDisplay();
    // The window's exact text is read while the screen is captured.
    const [image, read] = await Promise.all([displayImage(display), front ? readScreenText(front) : null]);
    if ("error" in image) return image;
    // The window alone when it's only part of the screen, and the screen around it, smaller.
    const window = front && !fillsDisplay(front.bounds, display.bounds) ? cropped(image, front.bounds, display) : null;
    const shots = (window ? [shot("Front window.jpg", window, WINDOW_MAX_SIDE), shot("Whole screen.jpg", image, OVERVIEW_WIDTH)] : [shot("Whole screen.jpg", image, WINDOW_MAX_SIDE)]).filter((one) => one !== null);
    if (!shots.length) return { error: "failed" };
    // The edges brighten for a moment: it looked.
    glow.captured();
    const details = screenDetails({
      window: front,
      display: display.bounds,
      scale: display.scaleFactor,
      images: shots.map((one) => ({ name: one.name, shows: one.name === "Front window.jpg" ? "the front window" : "the whole display", width: one.width, height: one.height })),
      at: new Date(),
    });
    const text = front && read ? screenTextDetails(read, front.bounds, display.bounds) : null;
    const elements = front && read && !("unavailable" in read) ? screenElements(read.items, front.bounds, display.bounds) : [];
    const seen = front && window ? visiblePart(front.bounds, display.bounds) : null;
    lastLook = {
      display: display.bounds,
      window: front?.bounds ?? null,
      handle: front?.handle ?? "",
      images: { "Whole screen.jpg": display.bounds, ...(seen ? { "Front window.jpg": seen } : {}) },
      elements: Object.fromEntries(elements.map((element) => [element.id, { ...element.rect, x: element.rect.x + display.bounds.x, y: element.rect.y + display.bounds.y }])),
    };
    const hash = screenHash(image.resize({ ...HASH_SIZE, quality: "good" }).toBitmap());
    const changedSinceLastLook = screenChanged(lastHash, hash);
    lastHash = hash;
    return { shots, details: JSON.stringify({ ...details, changedSinceLastLook, ...text }, null, 2) };
  });

  // "Area": drag over part of the screen; it's captured sharp, then the bar comes back.
  Electron.ipcMain.handle("mates:screen-area", async (event): Promise<ScreenArea> => {
    if (!allowed(event)) return { error: "failed" };
    if (denied()) return { error: "permission" };
    const bar = Electron.BrowserWindow.fromWebContents(event.sender);
    const display = Electron.screen.getDisplayNearestPoint(Electron.screen.getCursorScreenPoint());
    const area = await pickArea(display, tint);
    try {
      if (!area) return { cancelled: true };
      const image = await displayImage(display);
      if ("error" in image) return image;
      const part = cropped(image, area, display, MIN_AREA);
      const picture = part && shot("Selected area.jpg", part, WINDOW_MAX_SIDE);
      if (!picture) return { error: "failed" };
      glow.captured();
      lastArea = { display: display.bounds, rect: area };
      return { shot: picture };
    } finally {
      if (bar && !bar.isDestroyed()) {
        bar.show();
        bar.focus();
      }
    }
  });

  // A mate pointing at your screen: its card's marks, placed on what it looked at.
  Electron.ipcMain.handle("mates:screen-point", async (event, value: unknown): Promise<PointResult> => {
    const point = allowed(event) ? parsePoint(value) : null;
    const base = lastLook ?? (lastArea && { display: lastArea.display, window: null, handle: "", images: {}, elements: {} });
    if (!point || !base) return { error: "none" };
    const look: Look = lastArea ? { ...base, images: { ...base.images, "Selected area.jpg": lastArea.rect } } : base;
    return marks.show(point, look, tint);
  });
  Electron.ipcMain.on("mates:screen-point-clear", (event) => {
    if (allowed(event)) marks.clear();
  });

  Electron.ipcMain.on("mates:screen-settings", (event) => {
    if (allowed(event) && process.platform === "darwin") void Electron.shell.openExternal(SCREEN_SETTINGS);
  });
}
