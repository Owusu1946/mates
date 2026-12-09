import assert from "node:assert/strict";
import { test } from "node:test";
import { mergeCodeItems, readCodeRunUpdates } from "./codeRunStream.ts";

const streamOf = (chunks: string[]) =>
  new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(new TextEncoder().encode(chunk));
      controller.close();
    },
  });

test("items events come through whole, even split across chunks, and keep-alives don't", async () => {
  const first = `event: items\ndata: ${JSON.stringify({ items: [{ id: "a", text: "hi" }], status: "coding" })}\n\n`;
  const updates = [];
  for await (const update of readCodeRunUpdates(streamOf([first.slice(0, 20), first.slice(20), ": keep-alive\n\n", `event: items\ndata: ${JSON.stringify({ items: [], status: "done" })}\n\n`]))) updates.push(update);
  assert.deepEqual(updates, [
    { items: [{ id: "a", text: "hi" }], status: "coding" },
    { items: [], status: "done" },
  ]);
});

test("an update replaces the item with its id where it was, and adds new ones at the end", () => {
  const current = [{ id: "a", v: 1 }, { id: "b", v: 1 }];
  assert.deepEqual(mergeCodeItems(current, [{ id: "c", v: 1 }, { id: "a", v: 2 }]), [{ id: "a", v: 2 }, { id: "b", v: 1 }, { id: "c", v: 1 }]);
  assert.equal(mergeCodeItems(current, []), current);
});
