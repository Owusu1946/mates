export const PAGE_PARTITION = "persist:mates-pages";

export function pageUrl(raw: unknown): string | null {
  if (typeof raw !== "string" || raw.length > 4096) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    if (url.username || url.password) return null;
    return url.href;
  } catch {
    return null;
  }
}

export type PageBounds = { x: number; y: number; width: number; height: number };

export function pageBounds(raw: unknown): PageBounds {
  const value = (raw ?? {}) as Partial<Record<keyof PageBounds, unknown>>;
  const whole = (n: unknown) => (typeof n === "number" && Number.isFinite(n) ? Math.max(0, Math.round(n)) : 0);
  return { x: whole(value.x), y: whole(value.y), width: whole(value.width), height: whole(value.height) };
}

export type PageAction = "back" | "forward" | "reload" | "stop";
const ACTIONS: readonly PageAction[] = ["back", "forward", "reload", "stop"];
export const pageAction = (raw: unknown): PageAction | null => (ACTIONS.includes(raw as PageAction) ? (raw as PageAction) : null);
