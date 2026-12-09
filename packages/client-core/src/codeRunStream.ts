/**
 * A coding run's live updates (the API's GET /v1/code-runs/:id/stream): each `items` event holds
 * the items added or changed since the last one, and the run's status. An item keeps its id as it
 * changes, so an update replaces the row with the same id (T3 Code's turn items work the same way).
 */

export type CodeRunUpdate<Item extends { id: string }> = { items: Item[]; status: string };

/** Reads the stream's `items` events, skipping keep-alives and anything else. */
export async function* readCodeRunUpdates<Item extends { id: string }>(stream: ReadableStream<Uint8Array>, signal?: AbortSignal): AsyncGenerator<CodeRunUpdate<Item>> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  const cancel = () => void reader.cancel().catch(() => {});
  signal?.addEventListener("abort", cancel, { once: true });
  try {
    while (true) {
      const { done, value } = await reader.read();
      buffer += decoder.decode(value, { stream: !done });
      const frames = buffer.split(/\r?\n\r?\n/);
      buffer = done ? "" : frames.pop()!;
      for (const frame of frames) {
        const update = parseFrame<Item>(frame);
        if (update) yield update;
      }
      if (done) break;
    }
  } finally {
    signal?.removeEventListener("abort", cancel);
    reader.releaseLock();
  }
}

function parseFrame<Item extends { id: string }>(frame: string): CodeRunUpdate<Item> | null {
  let event = "message";
  let data = "";
  for (const line of frame.split(/\r?\n/)) {
    if (!line || line.startsWith(":")) continue;
    const separator = line.indexOf(":");
    const field = separator < 0 ? line : line.slice(0, separator);
    const value = separator < 0 ? "" : line.slice(separator + 1).replace(/^ /, "");
    if (field === "event") event = value;
    if (field === "data") data += `${data ? "\n" : ""}${value}`;
  }
  if (event !== "items" || !data) return null;
  const parsed = JSON.parse(data) as Partial<CodeRunUpdate<Item>>;
  if (!Array.isArray(parsed.items) || typeof parsed.status !== "string") return null;
  return { items: parsed.items.filter((item) => typeof item?.id === "string"), status: parsed.status };
}

/** The run's items with an update's applied: changed ones in place, new ones at the end. */
export function mergeCodeItems<Item extends { id: string }>(current: readonly Item[], updates: readonly Item[]): Item[] {
  if (!updates.length) return current as Item[];
  const byId = new Map(updates.map((item) => [item.id, item]));
  const merged = current.map((item) => {
    const update = byId.get(item.id);
    if (!update) return item;
    byId.delete(item.id);
    return update;
  });
  return [...merged, ...byId.values()];
}
