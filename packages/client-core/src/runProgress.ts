import { RUN_SETTLED } from "./runRequest.ts";
import type { RunStreamEvent } from "./runStream.ts";


export type RunProgress = {
  cursor: number;
  content: unknown[];
  status: string;
  error: string | null;
  settled: boolean;
};

export const startProgress = (): RunProgress => ({ cursor: 0, content: [], status: "queued", error: null, settled: false });

export function applyRunEvent(progress: RunProgress, event: RunStreamEvent): RunProgress {
  if (event.sequence <= progress.cursor) return progress;
  const payload = event.payload as { content?: unknown; status?: unknown; error?: unknown };
  const status = typeof payload.status === "string" ? payload.status : progress.status;
  return {
    cursor: event.sequence,
    content: Array.isArray(payload.content) && payload.content.length ? payload.content : progress.content,
    status,
    error: typeof payload.error === "string" ? payload.error : progress.error,
    settled: RUN_SETTLED.has(status),
  };
}

export function applyRunSnapshot(progress: RunProgress, run: { sequence: number; content: unknown[]; status: string; error: string | null }): RunProgress {
  if (run.sequence < progress.cursor) return progress;
  return {
    cursor: run.sequence,
    content: run.content.length ? run.content : progress.content,
    status: run.status,
    error: run.error ?? progress.error,
    settled: RUN_SETTLED.has(run.status),
  };
}

export function settledContent(progress: RunProgress): unknown[] {
  if (progress.status !== "failed") return progress.content;
  return [...progress.content, { type: "text", text: progress.error ?? "This task couldn’t finish. Earlier findings are saved." }];
}

export function retryDelay(attempt: number, { base = 500, cap = 10_000, random = Math.random }: { base?: number; cap?: number; random?: () => number } = {}): number {
  const ceiling = Math.min(cap, base * 2 ** Math.max(0, attempt));
  return Math.round(ceiling / 2 + (ceiling / 2) * random());
}
