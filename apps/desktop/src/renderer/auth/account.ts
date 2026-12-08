import { useAuth as useClerkAuth } from "@clerk/electron/react";
import { createContext, use, useSyncExternalStore } from "react";


export type SavedAccount = { id: string; name: string; email?: string };
const KEY = "mates:account";

export function savedAccount(): SavedAccount | null {
  try {
    const value = JSON.parse(localStorage.getItem(KEY) ?? "null") as SavedAccount | null;
    return value && typeof value.id === "string" ? value : null;
  } catch {
    return null;
  }
}

export function saveAccount(account: SavedAccount) {
  try {
    localStorage.setItem(KEY, JSON.stringify(account));
  } catch {
  }
}

export function forgetAccount() {
  try {
    localStorage.removeItem(KEY);
  } catch {
  }
}

export const OfflineAccountContext = createContext<string | null>(null);

export function useAuth() {
  const clerk = useClerkAuth();
  const offline = use(OfflineAccountContext);
  return { ...clerk, userId: clerk.userId ?? offline };
}

const subscribe = (listener: () => void) => {
  window.addEventListener("online", listener);
  window.addEventListener("offline", listener);
  return () => {
    window.removeEventListener("online", listener);
    window.removeEventListener("offline", listener);
  };
};
export const useOnline = () => useSyncExternalStore(subscribe, () => navigator.onLine);
