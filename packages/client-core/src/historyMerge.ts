export type HistoryMessage = { id: string };
export type HistoryItem<M extends HistoryMessage = HistoryMessage> = { message: M; parentId: string | null };
export type HistoryRepository<M extends HistoryMessage = HistoryMessage> = { headId?: string | null; messages: HistoryItem<M>[] };

export function canonical(value: unknown): string {
  if (value instanceof Date) return JSON.stringify(value.toISOString());
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>).filter(([, v]) => v !== undefined).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(",")}}`;
  }
  return JSON.stringify(value ?? null);
}

export const sameMessage = (a: unknown, b: unknown) => canonical(a) === canonical(b);

export type MergeOptions = {
  realParents: Map<string, string | null>;
  serverHead?: string | null;
  keepHead?: boolean;
  same?: (a: unknown, b: unknown) => boolean;
};

export function planMerge<M extends HistoryMessage>(current: HistoryRepository<M>, incoming: HistoryItem<M>[], options: MergeOptions): { headId: string | null; messages: HistoryItem<M>[]; changed: string[]; connected: boolean } | null {
  const same = options.same ?? sameMessage;
  const known = new Map(current.messages.map((item) => [item.message.id, item]));
  const incomingIds = new Set(incoming.map((item) => item.message.id));
  const parents = new Map<string, string | null>(current.messages.map((item) => [item.message.id, item.parentId]));
  const accepted = new Set<string>();
  const out = new Map<string, HistoryItem<M>>();
  const ready = (id: string | null) => id === null || known.has(id) || accepted.has(id);

  let pending = incoming.filter((item) => item.message?.id);
  for (let progress = true; pending.length && progress; ) {
    progress = false;
    const next: HistoryItem<M>[] = [];
    for (const item of pending) {
      const id = item.message.id;
      const real = item.parentId ?? null;
      const existing = known.get(id);
      if (!ready(real) && incomingIds.has(real!) && real !== id) {
        next.push(item);
        continue;
      }
      const parent = ready(real) ? real : existing ? existing.parentId : null;
      if (existing) {
        if (!same(existing.message, item.message) || existing.parentId !== parent) {
          out.set(id, { message: item.message, parentId: parent });
          parents.set(id, parent);
        }
      } else {
        accepted.add(id);
        out.set(id, { message: item.message, parentId: parent });
        parents.set(id, parent);
      }
      progress = true;
    }
    pending = next;
  }

  const isAncestor = (ancestor: string, of: string) => {
    for (let id: string | null | undefined = of, n = 0; id && n < 10_000; n++) {
      if (id === ancestor) return true;
      id = parents.get(id);
    }
    return false;
  };

  for (const item of current.messages) {
    const id = item.message.id;
    if ((out.get(id)?.parentId ?? item.parentId) !== null) continue;
    const real = options.realParents.get(id);
    if (!real || real === id || !ready(real) || isAncestor(id, real)) continue;
    out.set(id, { message: out.get(id)?.message ?? item.message, parentId: real });
    parents.set(id, real);
  }

  const currentHead = current.headId ?? current.messages.at(-1)?.message.id ?? null;
  let headId = currentHead;
  const candidate = options.serverHead && (known.has(options.serverHead) || accepted.has(options.serverHead)) ? options.serverHead : null;
  if (!options.keepHead && candidate) {
    if (!currentHead) headId = candidate;
    else if (candidate !== currentHead && isAncestor(currentHead, candidate)) headId = candidate;
  }
  if (!headId && !currentHead) headId = [...accepted].at(-1) ?? null;
  if (!out.size && headId === currentHead) return null;
  const connected = !current.messages.length || incoming.some((item) => item.parentId === null || known.has(item.message.id) || (item.parentId !== null && known.has(item.parentId)));
  const messages = current.messages.map((item) => out.get(item.message.id) ?? item);
  for (const id of accepted) messages.push(out.get(id)!);
  return { headId, messages, changed: [...out.keys()], connected };
}

export function rootPage<M extends HistoryMessage>(items: HistoryItem<M>[]): HistoryItem<M>[] {
  const ids = new Set(items.map((item) => item.message.id));
  return items.map((item) => (item.parentId && !ids.has(item.parentId) ? { ...item, parentId: null } : item));
}
