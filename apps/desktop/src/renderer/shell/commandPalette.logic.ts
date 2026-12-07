export type CommandGroup = "Go to" | "Runs" | "Actions";

export type Command = {
  id: string;
  label: string;
  group: CommandGroup;
  hint?: string;
  keywords?: string[];
};

export const GROUP_ORDER: CommandGroup[] = ["Go to", "Runs", "Actions"];

export function matchScore(text: string, query: string): number {
  const hay = text.toLowerCase();
  const needle = query.trim().toLowerCase();
  if (!needle) return 1;
  if (hay.startsWith(needle)) return 3;
  if (hay.split(/[\s/·-]+/).some((word) => word.startsWith(needle))) return 2;
  if (hay.includes(needle)) return 1;
  let at = 0;
  for (const char of hay) if (char === needle[at]) at++;
  return at === needle.length ? 0.5 : 0;
}

export function rankCommands<T extends Command>(commands: T[], query: string): T[] {
  const scored = commands
    .map((command, index) => ({ command, index, score: Math.max(matchScore(command.label, query), ...(command.keywords ?? []).map((word) => matchScore(word, query) * 0.9)) }))
    .filter((entry) => entry.score > 0);
  return GROUP_ORDER.flatMap((group) =>
    scored
      .filter((entry) => entry.command.group === group)
      .sort((a, b) => b.score - a.score || a.index - b.index)
      .map((entry) => entry.command),
  );
}

export function moveActive(active: number, count: number, step: 1 | -1): number {
  if (count === 0) return 0;
  return (active + step + count) % count;
}
