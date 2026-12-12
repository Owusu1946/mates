export type Inline = { text: string; code?: true; bold?: true };
export type Block = { type: "p"; text: string } | { type: "ol" | "ul"; items: string[] };

const HEADING = /^\s*\*\*([^*\r\n]+)\*\*[ \t]*\r?(?:\n|$)/;

export function splitThought(text: string): { heading: string | null; body: string } {
  const match = HEADING.exec(text);
  return match ? { heading: match[1]!.trim(), body: text.slice(match[0].length).trim() } : { heading: null, body: text.trim() };
}

export function thoughtLine(text: string): string {
  const { heading, body } = splitThought(text);
  const plain = (heading ?? body)
    .replace(/^[ \t]*(?:[-*+]|\d+\.)[ \t]+/gm, "")
    .replace(/`+|\*\*/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (heading !== null) return plain;
  const end = /[.?!:](?=\s)/.exec(plain);
  return end ? plain.slice(0, end.index + 1) : plain;
}

export function thoughtBlocks(body: string): Block[] {
  const blocks: Block[] = [];
  for (const chunk of body.split(/\n\s*\n/)) {
    const lines = chunk.split("\n").filter((line) => line.trim());
    let paragraph: string[] = [];
    const flush = () => {
      if (paragraph.length) blocks.push({ type: "p", text: paragraph.join(" ") });
      paragraph = [];
    };
    for (const line of lines) {
      const item = /^\s*(\d+\.|[-*])\s+(.*)$/.exec(line);
      if (!item) {
        paragraph.push(line.trim());
        continue;
      }
      flush();
      const type = item[1]!.endsWith(".") ? "ol" : "ul";
      const last = blocks.at(-1);
      if (last && last.type === type) last.items.push(item[2]!);
      else blocks.push({ type, items: [item[2]!] });
    }
    flush();
  }
  return blocks;
}

export function inlineParts(text: string): Inline[] {
  const parts: Inline[] = [];
  let last = 0;
  for (const match of text.matchAll(/`([^`]+)`|\*\*([^*]+)\*\*/g)) {
    if (match.index > last) parts.push({ text: text.slice(last, match.index) });
    parts.push(match[1] !== undefined ? { text: match[1], code: true } : { text: match[2]!, bold: true });
    last = match.index + match[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last) });
  return parts;
}

const pieces = (text: string) => text.split(/(\s+)/).filter(Boolean);

export const wordCount = (text: string) => pieces(text).filter((piece) => !/^\s+$/.test(piece)).length;

export function revealWords(text: string, words: number): string {
  let seen = 0;
  let out = "";
  for (const piece of pieces(text)) {
    const isWord = !/^\s+$/.test(piece);
    if (isWord && seen === words) break;
    if (isWord) seen++;
    out += piece;
  }
  return out.trimEnd();
}
