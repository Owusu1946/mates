import { useEffect, useSyncExternalStore } from "react";

/**
 * Your terminals per project folder, kept here so they outlast the drawer: switch runs or close
 * the drawer and they keep running in the code host (T3 Code's persistent thread terminals). After
 * the window reloads, the ones still open are found again from the host.
 */

export type ShellTab = { id: string; label: string; /** A script to run once the terminal opens. */ command?: string };

const byProject = new Map<string, ShellTab[]>();
const listeners = new Set<() => void>();
const EMPTY: ShellTab[] = [];
const loaded = new Set<string>();

const notify = () => listeners.forEach((listener) => listener());
const set = (projectId: string, tabs: ShellTab[]) => {
  byProject.set(projectId, tabs);
  notify();
};

export function addTerminal(projectId: string, label: string, command?: string): ShellTab {
  const tabs = byProject.get(projectId) ?? [];
  const numbered = label === "Terminal" ? `Terminal ${tabs.filter((tab) => tab.label.startsWith("Terminal")).length + 1}` : label;
  const tab = { id: crypto.randomUUID(), label: numbered, ...(command ? { command } : {}) };
  set(projectId, [...tabs, tab]);
  return tab;
}

export function closeTerminal(projectId: string, id: string) {
  window.mates.terminal.close(id);
  set(projectId, (byProject.get(projectId) ?? []).filter((tab) => tab.id !== id));
}

/** Its script ran: a reattach mustn't run it again. */
export function ranCommand(projectId: string, id: string) {
  set(projectId, (byProject.get(projectId) ?? []).map((tab) => (tab.id === id ? { id: tab.id, label: tab.label } : tab)));
}

export function useProjectTerminals(projectId: string | null): ShellTab[] {
  const tabs = useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => (projectId ? (byProject.get(projectId) ?? EMPTY) : EMPTY),
  );
  useEffect(() => {
    const api = window.mates.terminal as typeof window.mates.terminal | undefined;
    if (!projectId || loaded.has(projectId) || !api) return;
    loaded.add(projectId);
    // After a reload: the terminals the host still has for this folder.
    void api.list(projectId).then((open) => {
      const known = new Set((byProject.get(projectId) ?? []).map((tab) => tab.id));
      const found = open.filter((tab) => !known.has(tab.id));
      if (found.length) set(projectId, [...(byProject.get(projectId) ?? []), ...found]);
    }, () => undefined);
  }, [projectId]);
  return tabs;
}
