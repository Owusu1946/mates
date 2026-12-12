export const MAX_PINS = 8;

export type PinPlace = "before" | "after";

export function togglePin(pins: string[], id: string): string[] {
  if (pins.includes(id)) return pins.filter((pinned) => pinned !== id);
  return pins.length >= MAX_PINS ? pins : [...pins, id];
}

export const isShelfFull = (pins: string[]) => pins.length >= MAX_PINS;

export function reorderPins(pins: string[], moved: string, target: string, place: PinPlace): string[] {
  if (moved === target || !pins.includes(moved) || !pins.includes(target)) return pins;
  const rest = pins.filter((pinned) => pinned !== moved);
  const at = rest.indexOf(target) + (place === "after" ? 1 : 0);
  return [...rest.slice(0, at), moved, ...rest.slice(at)];
}

export const dropPlace = (pointerX: number, left: number, width: number): PinPlace => (pointerX < left + width / 2 ? "before" : "after");

export function pinnedChats<T extends { id: string }>(chats: T[], pins: string[]): T[] {
  return pins.flatMap((id) => chats.filter((chat) => chat.id === id));
}

export function parsePins(saved: string | null): string[] {
  try {
    const value: unknown = saved ? JSON.parse(saved) : [];
    return Array.isArray(value) ? [...new Set(value.filter((id): id is string => typeof id === "string"))].slice(0, MAX_PINS) : [];
  } catch {
    return [];
  }
}
