export type Selection = { kind: "chat" | "repo" | "run" | "place"; id: string };

export const JUMP_HINT_DELAY_MS = 200;
export const JUMP_SLOTS = 9;

export const sameSelection = (a: Selection, b: Selection) => a.kind === b.kind && a.id === b.id;

export function jumpTargets(mateChatIds: string[], groupIds: string[], pinnedIds: string[] = []): Selection[] {
  return [...new Set([...pinnedIds, ...mateChatIds, ...groupIds])].slice(0, JUMP_SLOTS).map((id) => ({ kind: "chat", id }));
}

export function jumpNumber(targets: Selection[], row: Selection): number | null {
  const index = targets.findIndex((target) => sameSelection(target, row));
  return index < 0 ? null : index + 1;
}

export function jumpIndexForKey(key: string): number | null {
  return /^[1-9]$/.test(key) ? Number(key) - 1 : null;
}
