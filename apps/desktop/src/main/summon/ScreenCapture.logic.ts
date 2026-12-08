export const CAPTURE_MAX_BYTES = 4 * 1024 * 1024;

export const JPEG_QUALITIES = [82, 70, 58] as const;
export const SHRINK_STEPS = [0.75, 0.5] as const;

export function mayCapture(frameUrl: string | undefined, appOrigins: readonly string[]): boolean {
  if (!frameUrl) return false;
  try {
    const url = new URL(frameUrl);
    return appOrigins.includes(`${url.protocol}//${url.host}`) && /\/(summon|notch)\.html$/.test(url.pathname);
  } catch {
    return false;
  }
}
