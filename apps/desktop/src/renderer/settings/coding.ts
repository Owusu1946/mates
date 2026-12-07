import { useSyncExternalStore } from "react";
import { DEFAULT_CODING, parseCoding, type CodingPreference } from "./coding.logic.ts";


const KEY = "mates.coding";
const listeners = new Set<() => void>();

function read() {
  try {
    return parseCoding(localStorage.getItem(KEY));
  } catch {
    return DEFAULT_CODING;
  }
}

let current = read();

function save(next: typeof DEFAULT_CODING) {
  if (next.preference === current.preference && next.engaged === current.engaged) return;
  current = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(current));
  } catch {
  }
  for (const listener of listeners) listener();
}

export const setCodingPreference = (preference: CodingPreference) => save({ ...current, preference });

export const startCoding = (preference: CodingPreference) => save({ preference, engaged: false });

export const markCodingEngaged = () => save({ ...current, engaged: true });

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export function useCoding() {
  return useSyncExternalStore(subscribe, () => current);
}
