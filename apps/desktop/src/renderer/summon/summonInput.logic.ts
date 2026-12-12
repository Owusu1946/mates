const MENTION = /(^|\s)@([\p{L}\p{N}_-]*)$/u;

export function mentionQuery(text: string): string | null {
  return MENTION.exec(text)?.[2] ?? null;
}

export function withoutMention(text: string): string {
  return text.replace(MENTION, "$1");
}

export function matchMates<T extends { name: string; role: string }>(mates: T[], query: string): T[] {
  const needle = query.toLowerCase();
  const starts = mates.filter((mate) => mate.name.toLowerCase().startsWith(needle));
  const contains = mates.filter((mate) => !starts.includes(mate) && (mate.name.toLowerCase().includes(needle) || mate.role.toLowerCase().includes(needle)));
  return [...starts, ...contains];
}

export function chatOfMate<C extends { id: string; kind: string; leadId: string }>(chats: readonly C[], mateId: string): C | undefined {
  return chats.find((chat) => chat.kind === "mate" && chat.leadId === mateId);
}

export function defaultMate(mateIds: readonly string[], remembered: string | null, leadId: string | null): string | null {
  if (remembered && mateIds.includes(remembered)) return remembered;
  if (leadId && mateIds.includes(leadId)) return leadId;
  return mateIds[0] ?? null;
}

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

export function wantsScreen(text: string): boolean {
  return /\b(on|of|at) (my|the) screen\b|\bmy screen\b|\bthis (page|screen|window|error|tab|site|code|chart|email|doc|document|form)\b|\bwhat am i (looking at|seeing)\b|\bwhat'?s this\b|\bscreenshot\b/i.test(text);
}

export function screenFiles(look: { shots: { name: string; data: Uint8Array<ArrayBuffer> }[]; details: string }, room: number): File[] {
  const shots = look.shots.length + 1 > room && look.shots.length > 1 ? look.shots.filter((shot) => shot.name !== "Whole screen.jpg") : look.shots;
  return [...shots.map((shot) => new File([shot.data], shot.name, { type: "image/jpeg" })), new File([look.details], "Screen details.json", { type: "application/json" })];
}
