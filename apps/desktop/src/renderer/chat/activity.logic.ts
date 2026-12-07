import { formatElapsed } from "../code/workGroup.logic.ts";


export type ActivityIcon = "search" | "eye" | "wrench";

export function activityIcon(label: string): ActivityIcon {
  if (/^searching\b/i.test(label)) return "search";
  if (/^reading\b/i.test(label)) return "eye";
  return "wrench";
}

export function activitySummary(steps: readonly { label: string }[]): string {
  const searches = steps.filter((step) => /^searching for\b/i.test(step.label)).length;
  const read = steps.reduce((total, step) => total + Number(step.label.match(/^reading (\d+) sources?\b/i)?.[1] ?? 0), 0);
  return [searches ? (searches === 1 ? "searched once" : `searched ${searches} times`) : "", read ? `read ${read === 1 ? "1 source" : `${read} sources`}` : ""].filter(Boolean).join(" · ");
}

export function workedFor(startedAt: string | undefined, finishedAt: string | undefined): string | null {
  const start = Date.parse(startedAt ?? "");
  const end = Date.parse(finishedAt ?? "");
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
  return formatElapsed(Math.max(1000, end - start));
}
