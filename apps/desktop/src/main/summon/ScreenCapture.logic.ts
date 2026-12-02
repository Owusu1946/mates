/**
 * Asking a mate about your screen, from the summon bar or the notch: what's captured and how it's
 * squeezed to fit (ScreenCapture.ts). Only the display the bar is on, and only when you send with
 * the eye on.
 */

/** Wide enough to read a page's text, small enough to upload in a moment. */
export const CAPTURE_MAX_WIDTH = 1920;
/** The API's limit for an attachment. */
export const CAPTURE_MAX_BYTES = 4 * 1024 * 1024;

/** The capture's size: the display at its real pixels, scaled down to at most CAPTURE_MAX_WIDTH wide. */
export function captureSize(display: { width: number; height: number }, scaleFactor: number): { width: number; height: number } {
  const width = Math.max(1, Math.round(display.width * (scaleFactor || 1)));
  const height = Math.max(1, Math.round(display.height * (scaleFactor || 1)));
  if (width <= CAPTURE_MAX_WIDTH) return { width, height };
  return { width: CAPTURE_MAX_WIDTH, height: Math.round((height * CAPTURE_MAX_WIDTH) / width) };
}

/** JPEG qualities to try in turn, then smaller sizes, until the image fits the limit. */
export const JPEG_QUALITIES = [82, 70, 58] as const;
export const SHRINK_STEPS = [0.75, 0.5] as const;

/** Only the summon bar's and the notch's own pages may capture, never a page they show. */
export function mayCapture(frameUrl: string | undefined, appOrigins: readonly string[]): boolean {
  if (!frameUrl) return false;
  try {
    const url = new URL(frameUrl);
    // A custom scheme (mates://app) has no origin of its own in URL, so compare scheme and host.
    return appOrigins.includes(`${url.protocol}//${url.host}`) && /\/(summon|notch)\.html$/.test(url.pathname);
  } catch {
    return false;
  }
}
