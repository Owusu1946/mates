import type { Step, StepKind } from "./types.ts";

/** How long a group of work took, short: "45s", "2m 05s", "1h 02m". */
export function formatElapsed(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(seconds / 60);
  if (minutes === 0) return `${seconds}s`;
  const hours = Math.floor(minutes / 60);
  if (hours === 0) return `${minutes}m ${String(seconds % 60).padStart(2, "0")}s`;
  return `${hours}h ${String(minutes % 60).padStart(2, "0")}m`;
}

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/** What a group of work did, in plain words: "searched 3 times, edited 2 files, ran 4 commands". */
export function groupSummary(steps: Step[]): string {
  const count = (kind: StepKind) => steps.filter((step) => step.kind === kind).length;
  const parts = [
    count("read") && `read ${plural(count("read"), "file", "files")}`,
    count("search") && `searched ${plural(count("search"), "time", "times")}`,
    count("edit") && `edited ${count("read") ? count("edit") : plural(count("edit"), "file", "files")}`,
    count("command") && `ran ${plural(count("command"), "command", "commands")}`,
  ].filter((part): part is string => Boolean(part));
  return parts.join(", ");
}
