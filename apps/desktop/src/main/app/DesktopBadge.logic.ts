/**
 * The count on the taskbar and the Dock (DesktopBadge.ts): results that need you, as the sidebar
 * shows on What mates did. The page sends the count; it's checked here.
 */

/** A count from the page, or null when it isn't one. */
export function parseBadgeCount(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 100_000 ? value : null;
}

/** The count the icon shows: none while Settings turns the badge off. */
export const shownCount = (count: number, badgeOn: boolean) => (badgeOn ? count : 0);

/** The Dock's badge: nothing at 0, then the count, capped. */
export const dockBadge = (count: number) => (count <= 0 ? "" : count > 99 ? "99+" : String(count));

/** What a screen reader hears for the taskbar's dot. */
export const overlayLabel = (count: number) => (count === 1 ? "1 needs you" : `${count} need you`);

/** Flash the taskbar button when more need you than before and you're not in the window. */
export const shouldFlash = (before: number, now: number, focused: boolean) => now > before && !focused;

/**
 * The taskbar overlay: a red dot with a thin white ring, `size` pixels square, as BGRA bytes for
 * nativeImage.createFromBitmap. Drawn here so there's no image file to ship.
 */
export function redDot(size = 16): Buffer {
  const pixels = Buffer.alloc(size * size * 4);
  const centre = (size - 1) / 2;
  const outer = size / 2;
  const ring = Math.max(1, size / 16);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const distance = Math.hypot(x - centre, y - centre);
      // Soft edge: one pixel of anti-aliasing.
      const coverage = Math.max(0, Math.min(1, outer - distance));
      if (coverage === 0) continue;
      const white = distance > outer - ring - 0.5;
      const offset = (y * size + x) * 4;
      const alpha = Math.round(coverage * 255);
      // Premultiplied BGRA: #E5484D, or white for the ring.
      const [r, g, b] = white ? [255, 255, 255] : [0xe5, 0x48, 0x4d];
      pixels[offset] = Math.round((b * alpha) / 255);
      pixels[offset + 1] = Math.round((g * alpha) / 255);
      pixels[offset + 2] = Math.round((r * alpha) / 255);
      pixels[offset + 3] = alpha;
    }
  }
  return pixels;
}
