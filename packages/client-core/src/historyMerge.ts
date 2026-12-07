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

type HistoryMerge<M extends HistoryMessage> = {
  currentById: Map<string, HistoryItem<M>>;
  incomingIds: Set<string>;
  parentById: Map<string, string | null>;
  addedIds: Set<string>;
  replacementsById: Map<string, HistoryItem<M>>;
  same: (a: unknown, b: unknown) => boolean;
};

function hasLoadedMessage<M extends HistoryMessage>(merge: HistoryMerge<M>, id: string) {
  return merge.currentById.has(id) || merge.addedIds.has(id);
}

function hasLoadedParent<M extends HistoryMessage>(merge: HistoryMerge<M>, parentId: string | null) {
  return parentId === null || hasLoadedMessage(merge, parentId);
}

function replaceItem<M extends HistoryMessage>(merge: HistoryMerge<M>, message: M, parentId: string | null) {
  merge.replacementsById.set(message.id, { message, parentId });
  merge.parentById.set(message.id, parentId);
}

function mergeIncomingMessages<M extends HistoryMessage>(merge: HistoryMerge<M>, incoming: HistoryItem<M>[]) {
  let pending = incoming.filter((item) => item.message?.id);
  let attachedAny = true;
  while (pending.length && attachedAny) {
    attachedAny = false;
    const waitingForParent: HistoryItem<M>[] = [];
    for (const item of pending) {
      const id = item.message.id;
      const reportedParentId = item.parentId ?? null;
      const existing = merge.currentById.get(id);
      const parentIsLoaded = hasLoadedParent(merge, reportedParentId);
      const parentIsArriving = reportedParentId !== null && merge.incomingIds.has(reportedParentId);
      if (!parentIsLoaded && parentIsArriving && reportedParentId !== id) {
        waitingForParent.push(item);
        continue;
      }
      let resolvedParentId = reportedParentId;
      if (!parentIsLoaded) resolvedParentId = existing ? existing.parentId : null;
      if (!existing) {
        merge.addedIds.add(id);
        replaceItem(merge, item.message, resolvedParentId);
      } else if (!merge.same(existing.message, item.message) || existing.parentId !== resolvedParentId) {
        replaceItem(merge, item.message, resolvedParentId);
      }
      attachedAny = true;
    }
    pending = waitingForParent;
  }
}

function isAncestor(parentById: Map<string, string | null>, ancestorId: string, descendantId: string) {
  const maxParentHops = 10_000;
  let id: string | null | undefined = descendantId;
  for (let hops = 0; id && hops < maxParentHops; hops++) {
    if (id === ancestorId) return true;
    id = parentById.get(id);
  }
  return false;
}

function restoreLoadedParents<M extends HistoryMessage>(merge: HistoryMerge<M>, current: HistoryItem<M>[], realParents: MergeOptions["realParents"]) {
  for (const item of current) {
    const id = item.message.id;
    const replacement = merge.replacementsById.get(id);
    if ((replacement?.parentId ?? item.parentId) !== null) continue;
    const reportedParentId = realParents.get(id);
    if (!reportedParentId || reportedParentId === id || !hasLoadedParent(merge, reportedParentId)) continue;
    if (isAncestor(merge.parentById, id, reportedParentId)) continue;
    replaceItem(merge, replacement?.message ?? item.message, reportedParentId);
  }
}

function selectMergedHead<M extends HistoryMessage>(merge: HistoryMerge<M>, currentHead: string | null, options: MergeOptions) {
  const serverHead = options.serverHead && hasLoadedMessage(merge, options.serverHead) ? options.serverHead : null;
  if (!options.keepHead && serverHead) {
    if (!currentHead) return serverHead;
    if (serverHead !== currentHead && isAncestor(merge.parentById, currentHead, serverHead)) return serverHead;
  }
  return currentHead || [...merge.addedIds].at(-1) || null;
}

export function planMerge<M extends HistoryMessage>(current: HistoryRepository<M>, incoming: HistoryItem<M>[], options: MergeOptions) {
  const merge: HistoryMerge<M> = {
    currentById: new Map(current.messages.map((item) => [item.message.id, item])),
    incomingIds: new Set(incoming.map((item) => item.message.id)),
    parentById: new Map(current.messages.map((item) => [item.message.id, item.parentId])),
    addedIds: new Set(),
    replacementsById: new Map(),
    same: options.same ?? sameMessage,
  };
  mergeIncomingMessages(merge, incoming);
  restoreLoadedParents(merge, current.messages, options.realParents);

  const currentHead = current.headId ?? current.messages.at(-1)?.message.id ?? null;
  const headId = selectMergedHead(merge, currentHead, options);
  if (!merge.replacementsById.size && headId === currentHead) return null;

  const connected = !current.messages.length || incoming.some((item) =>
    item.parentId === null || merge.currentById.has(item.message.id) || (item.parentId !== null && merge.currentById.has(item.parentId)),
  );
  const messages = current.messages.map((item) => merge.replacementsById.get(item.message.id) ?? item);
  for (const id of merge.addedIds) messages.push(merge.replacementsById.get(id)!);
  return { headId, messages, changed: [...merge.replacementsById.keys()], connected };
}

export function rootPage<M extends HistoryMessage>(items: HistoryItem<M>[]): HistoryItem<M>[] {
  const ids = new Set(items.map((item) => item.message.id));
  return items.map((item) => (item.parentId && !ids.has(item.parentId) ? { ...item, parentId: null } : item));
}
