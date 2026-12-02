/**
 * What a look at your screen is made of (ScreenCapture.ts): the window you were in, sharp, the
 * whole display, small, and a few facts about them as "Screen details.json". Password managers
 * and private browser windows are never captured at all.
 */

export type Rect = { x: number; y: number; width: number; height: number };
export type FrontWindow = { app: string; process: string; title: string; bounds: Rect; handle: string };

/** The front window, sharp enough to read small text, still a quick upload. */
export const WINDOW_MAX_SIDE = 2048;
/** The whole screen, for where things are around it. */
export const OVERVIEW_WIDTH = 1280;
/** Displays are captured at their real pixels up to this wide (a 5K screen is halved). */
export const FULL_MAX_WIDTH = 4096;
/** A window smaller than this on screen isn't worth its own picture. */
const MIN_CROP = 120;

/** The front window from the helper's answer (FrontWindow.ts), or null when there was none. */
export function parseFrontWindow(line: string | null): FrontWindow | null {
  if (!line) return null;
  let value: Record<string, unknown>;
  try {
    value = JSON.parse(line) as Record<string, unknown>;
  } catch {
    return null;
  }
  const number = (key: string) => (typeof value[key] === "number" && Number.isFinite(value[key]) ? (value[key] as number) : null);
  const [x, y, width, height] = [number("x"), number("y"), number("width"), number("height")];
  if (x === null || y === null || !width || !height || width <= 0 || height <= 0) return null;
  const text = (key: string) => (typeof value[key] === "string" ? (value[key] as string).trim().slice(0, 300) : "");
  const handle = /^\d{1,20}$/.test(text("handle")) ? text("handle") : "";
  return { app: text("app") || text("process"), process: text("process"), title: text("title"), bounds: { x, y, width, height }, handle };
}

const PRIVATE_APPS: [RegExp, string][] = [
  [/1password/i, "1Password"],
  [/bitwarden/i, "Bitwarden"],
  [/keepass/i, "KeePass"],
  [/lastpass/i, "LastPass"],
  [/dashlane/i, "Dashlane"],
  [/keeper/i, "Keeper"],
  [/enpass/i, "Enpass"],
  [/nordpass/i, "NordPass"],
  [/proton ?pass/i, "Proton Pass"],
  [/roboform/i, "RoboForm"],
  [/^keychain access$/i, "Keychain Access"],
  [/^passwords$/i, "Passwords"],
];
const PRIVATE_TITLES = [/\bincognito\b/i, /\binprivate\b/i, /\bprivate browsing\b/i, /\bprivate window\b/i, /\btor browser\b/i];

/** What to call the window if it's one never to capture: a password manager or a private window. */
export function privateWindow(window: Pick<FrontWindow, "app" | "process" | "title">): string | null {
  for (const [pattern, name] of PRIVATE_APPS) if (pattern.test(window.app) || pattern.test(window.process)) return name;
  return PRIVATE_TITLES.some((pattern) => pattern.test(window.title)) ? "a private window" : null;
}

/** The display's capture size: its real pixels, up to FULL_MAX_WIDTH wide. */
export function fullSize(display: { width: number; height: number }, scaleFactor: number): { width: number; height: number } {
  const width = Math.max(1, Math.round(display.width * (scaleFactor || 1)));
  const height = Math.max(1, Math.round(display.height * (scaleFactor || 1)));
  if (width <= FULL_MAX_WIDTH) return { width, height };
  return { width: FULL_MAX_WIDTH, height: Math.round((height * FULL_MAX_WIDTH) / width) };
}

/**
 * Where a rectangle on screen (in points) is in a capture of the display, in the capture's pixels:
 * the part that's on that display, or null when too little of it is.
 */
export function cropOf(rect: Rect, display: Rect, image: { width: number; height: number }, min = MIN_CROP): Rect | null {
  const left = Math.max(rect.x, display.x);
  const top = Math.max(rect.y, display.y);
  const right = Math.min(rect.x + rect.width, display.x + display.width);
  const bottom = Math.min(rect.y + rect.height, display.y + display.height);
  const scale = image.width / display.width;
  const crop = {
    x: Math.round((left - display.x) * scale),
    y: Math.round((top - display.y) * scale),
    width: Math.round((right - left) * scale),
    height: Math.round((bottom - top) * scale),
  };
  crop.width = Math.min(crop.width, image.width - crop.x);
  crop.height = Math.min(crop.height, image.height - crop.y);
  return crop.width >= min && crop.height >= min ? crop : null;
}

/** The longest side down to `max`, keeping the shape. */
export function fitWithin(size: { width: number; height: number }, max: number): { width: number; height: number } {
  const scale = Math.min(1, max / Math.max(size.width, size.height));
  return { width: Math.max(1, Math.round(size.width * scale)), height: Math.max(1, Math.round(size.height * scale)) };
}

/** Whether the window covers nearly the whole display, so one picture is enough. */
export const fillsDisplay = (rect: Rect, display: Rect) => rect.width * rect.height >= display.width * display.height * 0.85;

export type ScreenDetails = {
  app: string | null;
  windowTitle: string | null;
  /** Where the window is on the display, in points from its top left. */
  window: Rect | null;
  display: { width: number; height: number; scale: number };
  images: { name: string; shows: string; width: number; height: number }[];
  capturedAt: string;
};

/** "Screen details.json": what the mate reads before the pictures. */
export function screenDetails(input: { window: FrontWindow | null; display: Rect; scale: number; images: ScreenDetails["images"]; at: Date }): ScreenDetails {
  const { window, display } = input;
  return {
    app: window?.app || null,
    windowTitle: window?.title || null,
    window: window ? { x: Math.round(window.bounds.x - display.x), y: Math.round(window.bounds.y - display.y), width: Math.round(window.bounds.width), height: Math.round(window.bounds.height) } : null,
    display: { width: display.width, height: display.height, scale: input.scale },
    images: input.images,
    capturedAt: input.at.toISOString(),
  };
}

/** The part of a rectangle on a display, in points: what "Front window.jpg" shows of the window. */
export function visiblePart(rect: Rect, display: Rect): Rect | null {
  const x = Math.max(rect.x, display.x);
  const y = Math.max(rect.y, display.y);
  const width = Math.min(rect.x + rect.width, display.x + display.width) - x;
  const height = Math.min(rect.y + rect.height, display.y + display.height) - y;
  return width > 0 && height > 0 ? { x, y, width, height } : null;
}

/** The screen shrunk to this for its fingerprint: one comparison per row, 8 rows. */
export const HASH_SIZE = { width: 9, height: 8 };

/**
 * A look's fingerprint (a difference hash): each pixel of the 9×8 shrunk screen, as BGRA, is
 * compared with the one to its right, so small changes (a clock, the cursor) barely move it.
 */
export function screenHash(bitmap: Uint8Array): string {
  const { width, height } = HASH_SIZE;
  const gray = (x: number, y: number) => {
    const at = (y * width + x) * 4;
    return bitmap[at + 2]! * 0.299 + bitmap[at + 1]! * 0.587 + bitmap[at]! * 0.114;
  };
  let bits = "";
  for (let y = 0; y < height; y++) for (let x = 0; x < width - 1; x++) bits += gray(x, y) > gray(x + 1, y) ? "1" : "0";
  return bits;
}

/** Whether the screen changed between two looks: more than a few of their 64 bits differ. */
export function screenChanged(before: string | null, after: string): boolean | null {
  if (!before || before.length !== after.length) return null;
  let different = 0;
  for (let index = 0; index < after.length; index++) if (before[index] !== after[index]) different++;
  return different > 5;
}
