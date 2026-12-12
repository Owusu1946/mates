export const PANEL = { defaultWidth: 540, minWidth: 360, maxFraction: 0.7, chatMinWidth: 360 } as const;
export const DRAWER = { defaultHeight: 260, minHeight: 180, maxFraction: 0.75, threadMinHeight: 160 } as const;

export function panelMaxWidth(windowWidth: number, rowWidth?: number): number {
  const fractionCap = Math.floor(windowWidth * PANEL.maxFraction);
  const rowCap = rowWidth === undefined ? Infinity : Math.floor(rowWidth) - PANEL.chatMinWidth;
  return Math.max(PANEL.minWidth, Math.min(fractionCap, rowCap));
}

export function drawerMaxHeight(columnHeight: number): number {
  const fractionCap = Math.floor(columnHeight * DRAWER.maxFraction);
  return Math.max(DRAWER.minHeight, Math.min(fractionCap, columnHeight - DRAWER.threadMinHeight));
}

export function clampSize(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return Math.min(Math.max(fallback, min), max);
  return Math.min(Math.max(Math.round(value), min), max);
}

export function parseSavedSize(saved: string | null): number | null {
  if (saved === null) return null;
  const value = Number(saved);
  return Number.isFinite(value) && value > 0 ? value : null;
}
