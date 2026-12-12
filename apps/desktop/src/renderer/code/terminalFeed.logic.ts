/**
 * The mate's commands in the terminal drawer, as they happen: each command is an entry whose text
 * grows while it runs, and only what's new is written. A running command's output is a rolling
 * tail (opencode's shell tool keeps the latest part), so "new" can't always be "what comes after
 * what we had": it's found by where the old text and the new one overlap.
 */

export type FeedEntry = { id: string; text: string };

/** How far back to look for the overlap: a tail longer than this is treated as having jumped. */
const OVERLAP_WINDOW = 4_000;
/** Written where output was skipped: what was printed in between is no longer in the tail. */
export const SKIPPED = "\r\n\x1b[2m…\x1b[0m\r\n";

/** What to write to go from `before` to `after` on screen. */
export function outputDelta(before: string, after: string): string {
  if (after === before) return "";
  if (after.startsWith(before)) return after.slice(before.length);
  // The tail moved on: the new text starts somewhere inside the old one's end.
  const tail = before.slice(-OVERLAP_WINDOW);
  for (let length = Math.min(tail.length, after.length); length > 0; length--) {
    if (tail.endsWith(after.slice(0, length))) return after.slice(length);
  }
  return SKIPPED + after;
}

/** The writes that bring the screen from `written` (by entry) to `entries`, in order, and the new state. */
export function feedWrites(written: ReadonlyMap<string, string>, entries: FeedEntry[]) {
  const next = new Map(written);
  const writes: string[] = [];
  for (const entry of entries) {
    const delta = outputDelta(written.get(entry.id) ?? "", entry.text);
    if (delta) writes.push(delta);
    next.set(entry.id, entry.text);
  }
  return { writes, next };
}

/** A command as the terminal shows it: dim `$ command`, then what it printed, ended once it's done. */
export function commandText(input: string, output: string, done: boolean): string {
  const printed = output.replace(/\r?\n/g, "\r\n");
  return `\x1b[2m$ ${input}\x1b[0m\r\n${printed}${done && printed && !printed.endsWith("\r\n") ? "\r\n" : ""}${done ? "\r\n" : ""}`;
}
