/**
 * Picking a mate in the summon bar by typing `@`, as the plan describes: "@es" at the end of what
 * you're typing lists the mates whose names start with "es"; choosing one takes the mention out
 * of the text and makes it the mate you're asking.
 */

const MENTION = /(^|\s)@([\p{L}\p{N}_-]*)$/u;

/** What follows the `@` you're typing, or null when you aren't typing a mention. */
export function mentionQuery(text: string): string | null {
  return MENTION.exec(text)?.[2] ?? null;
}

/** The text with the mention you were typing taken out. */
export function withoutMention(text: string): string {
  return text.replace(MENTION, "$1");
}

/** Mates whose names start with the query, then those that contain it. */
export function matchMates<T extends { name: string; role: string }>(mates: T[], query: string): T[] {
  const needle = query.toLowerCase();
  const starts = mates.filter((mate) => mate.name.toLowerCase().startsWith(needle));
  const contains = mates.filter((mate) => !starts.includes(mate) && (mate.name.toLowerCase().includes(needle) || mate.role.toLowerCase().includes(needle)));
  return [...starts, ...contains];
}

/** The mate's own chat, where an ask from the bar goes (so Open in Mates is just that chat). */
export function chatOfMate<C extends { id: string; kind: string; leadId: string }>(chats: readonly C[], mateId: string): C | undefined {
  return chats.find((chat) => chat.kind === "mate" && chat.leadId === mateId);
}

/** Who the bar asks: the mate you asked last, while they're still in your crew; otherwise your lead. */
export function defaultMate(mateIds: readonly string[], remembered: string | null, leadId: string | null): string | null {
  if (remembered && mateIds.includes(remembered)) return remembered;
  if (leadId && mateIds.includes(leadId)) return leadId;
  return mateIds[0] ?? null;
}

/**
 * What the bar shows: your latest question from it and everything the mate has said since, from the
 * chat itself, so it streams in as the chat does. Nothing until you've asked from the bar.
 */
export function latestExchange<R extends { author: string; text: string }>(rows: readonly R[], asked: string | null): { question: R; replies: R[] } | null {
  if (asked === null) return null;
  let at = -1;
  for (let index = rows.length - 1; index >= 0; index--) {
    if (rows[index]!.author === "me" && rows[index]!.text.trim() === asked.trim()) {
      at = index;
      break;
    }
  }
  if (at === -1) return null;
  const replies: R[] = [];
  for (const row of rows.slice(at + 1)) {
    if (row.author === "me") break;
    replies.push(row);
  }
  return { question: rows[at]!, replies };
}

/**
 * Whether a question is about what's on your screen, so the bar's eye switches on by itself (you
 * can switch it back off). Only clear asks: "my screen", "this page", "what am I looking at",
 * "this error", "what's this".
 */
export function wantsScreen(text: string): boolean {
  return /\b(on|of|at) (my|the) screen\b|\bmy screen\b|\bthis (page|screen|window|error|tab|site|code|chart|email|doc|document|form)\b|\bwhat am i (looking at|seeing)\b|\bwhat'?s this\b|\bscreenshot\b/i.test(text);
}

/**
 * A look at your screen as files to send: its pictures, then "Screen details.json". With room for
 * fewer, the whole screen is left out and the front window kept.
 */
export function screenFiles(look: { shots: { name: string; data: Uint8Array<ArrayBuffer> }[]; details: string }, room: number): File[] {
  const shots = look.shots.length + 1 > room && look.shots.length > 1 ? look.shots.filter((shot) => shot.name !== "Whole screen.jpg") : look.shots;
  return [...shots.map((shot) => new File([shot.data], shot.name, { type: "image/jpeg" })), new File([look.details], "Screen details.json", { type: "application/json" })];
}
