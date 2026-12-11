export type Memory = { id: string; text: string; category: string; source: string; mateId: string | null; updatedAt: number };

export const MAX_MEMORY_CHARS = 500;

const SOURCE_LABEL: Record<string, string> = { auto: "Saved automatically", bio: "From what you shared", briefing: "From a briefing", explicit: "You asked" };
const IMPORTED_FROM: Record<string, string> = { chatgpt: "ChatGPT", claude: "Claude", gemini: "Gemini", grok: "Grok" };

export function sourceLabel(source: string): string {
  if (source.startsWith("import:")) return `Imported from ${IMPORTED_FROM[source.slice(7)] ?? "another assistant"}`;
  return SOURCE_LABEL[source] ?? "Saved";
}

export function searchMemories(memories: Memory[], query: string): Memory[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return memories;
  return memories.filter((memory) => {
    const haystack = `${memory.text} ${memory.category}`.toLowerCase();
    return words.every((word) => haystack.includes(word));
  });
}

export type MemorySection = { mateId: string | null; rows: Memory[] };

export function groupMemories(memories: Memory[], mateIds: string[]): MemorySection[] {
  const known = new Set(mateIds);
  const newest = (rows: Memory[]) => [...rows].sort((a, b) => b.updatedAt - a.updatedAt);
  return [
    { mateId: null, rows: newest(memories.filter((memory) => !memory.mateId || !known.has(memory.mateId))) },
    ...mateIds.map((mateId) => ({ mateId, rows: newest(memories.filter((memory) => memory.mateId === mateId)) })),
  ].filter((section) => section.rows.length > 0);
}

export function cleanMemoryText(text: string): string | null {
  const trimmed = text.trim();
  return trimmed.length > 0 && trimmed.length <= MAX_MEMORY_CHARS ? trimmed : null;
}

export function exportMemories(memories: Memory[], mates: { id: string; name: string }[], now: number): { text: string; filename: string } {
  const sections = groupMemories(memories, mates.map((mate) => mate.id));
  const heading = (mateId: string | null) => (mateId ? `${mates.find((mate) => mate.id === mateId)?.name}'s notes` : "Shared with every mate");
  const text = sections.map((section) => [`# ${heading(section.mateId)}`, ...section.rows.map((memory) => `- ${memory.text}`)].join("\n")).join("\n\n");
  const date = new Date(now);
  const day = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  return { text: `What my mates remember\n\n${text}\n`, filename: `mates-memories-${day}.txt` };
}
