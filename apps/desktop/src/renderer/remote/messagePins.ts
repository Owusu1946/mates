import { useSyncExternalStore } from "react";


type Pins = Record<string, string[]>;
const keyOf = (userId: string) => `mates.message-pins.${userId}`;
const listeners = new Set<() => void>();
let current: { userId: string; pins: Pins } | null = null;

function load(userId: string): Pins {
  if (current?.userId === userId) return current.pins;
  let pins: Pins = {};
  try {
    const value = JSON.parse(localStorage.getItem(keyOf(userId)) ?? "{}") as unknown;
    if (value && typeof value === "object") pins = Object.fromEntries(Object.entries(value).filter((entry): entry is [string, string[]] => Array.isArray(entry[1]) && entry[1].every((id) => typeof id === "string")));
  } catch {
  }
  current = { userId, pins };
  return pins;
}

export function toggleMessagePin(userId: string, chatId: string, messageId: string) {
  const pins = load(userId);
  const chat = pins[chatId] ?? [];
  const next = chat.includes(messageId) ? chat.filter((id) => id !== messageId) : [...chat, messageId];
  const updated = { ...pins, [chatId]: next };
  current = { userId, pins: updated };
  try {
    localStorage.setItem(keyOf(userId), JSON.stringify(updated));
  } catch {
  }
  for (const listener of listeners) listener();
}

export function forgetMessagePins(userId: string) {
  try {
    localStorage.removeItem(keyOf(userId));
  } catch {
  }
  if (current?.userId === userId) current = null;
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

const NONE: string[] = [];

export function useMessagePins(userId: string | null | undefined, chatId: string): string[] {
  return useSyncExternalStore(subscribe, () => (userId ? (load(userId)[chatId] ?? NONE) : NONE));
}
