import { useSyncExternalStore } from "react";

const compact = window.matchMedia("(max-width: 700px)");
const subscribe = (listener: () => void) => {
  compact.addEventListener("change", listener);
  return () => compact.removeEventListener("change", listener);
};

/** Shared breakpoint for the navigation drawer, settings tabs and full-width side panels. */
export function useCompactLayout() {
  return useSyncExternalStore(subscribe, () => compact.matches);
}
