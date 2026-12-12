/**
 * Where a project's app preview sits (code/AppPreview.ts): in the chat's side panel, floating in
 * a picture-in-picture window, or out of sight. Sizes and rules from T3 Code's desktop preview
 * (apps/desktop/src/preview/Manager.ts, docs/user/browser.md).
 */

export type PreviewPlace = "panel" | "pip" | "hidden";

/** T3 Code's picture-in-picture window: 480 × 320 to start, never smaller than 240 × 160. */
export const PIP = { width: 480, height: 320, minWidth: 240, minHeight: 160 } as const;

/**
 * A picture-in-picture size with the page's shape and about the current area (T3 Code's
 * `fitPictureInPictureContentSize`), so resizing keeps the page undistorted.
 */
export function fitPip(current: readonly number[], aspectRatio: number): [width: number, height: number] {
  const currentWidth = Math.max(1, current[0] ?? PIP.width);
  const currentHeight = Math.max(1, current[1] ?? PIP.height);
  let width = Math.sqrt(currentWidth * currentHeight * aspectRatio);
  let height = width / aspectRatio;
  const scale = Math.max(1, PIP.minWidth / width, PIP.minHeight / height);
  width *= scale;
  height *= scale;
  return [Math.round(width), Math.round(height)];
}

/**
 * Whether the page must float before the mate acts on it. A page that isn't on screen gets no
 * frames, so a click waits forever; T3 Code keeps an agent's tab on screen the same way (agent
 * tabs float over the chat, and closing the panel floats its tab).
 */
export function mustFloat(place: PreviewPlace, appWindow: { visible: boolean; minimized: boolean } | null): boolean {
  if (place === "pip") return false;
  if (place === "hidden") return true;
  return !appWindow || !appWindow.visible || appWindow.minimized;
}

const RECT_LIMIT = 100_000;

/** A panel slot from the page: whole pixels, inside sane limits, or nothing at all. */
export function slotBounds(raw: unknown): { x: number; y: number; width: number; height: number } {
  const value = (raw ?? {}) as Record<string, unknown>;
  const number = (key: string, min: number) => {
    const found = Number(value[key]);
    return Number.isFinite(found) ? Math.max(min, Math.min(RECT_LIMIT, Math.round(found))) : 0;
  };
  return { x: number("x", 0), y: number("y", 0), width: number("width", 0), height: number("height", 0) };
}
