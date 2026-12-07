import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";

export const performanceStages = ["provider_call", "rides_lookup", "reminder_write", "document_build", "run_execution", "client_first_text", "send_first_useful", "send_terminal", "navigation_layout"] as const;
export const performanceFlows = ["chat", "email", "calendar", "places", "document", "task", "rides", "reminder", "navigation", "discovery", "other"] as const;
export const performanceSchema = z.object({
  event: z.literal("app_performance"), version: z.literal(1),
  sampleId: z.string().uuid(), layer: z.enum(["server", "client"]),
  stage: z.enum(performanceStages), flow: z.enum(performanceFlows),
  outcome: z.enum(["ok", "error", "cancelled", "waiting", "unknown"]),
  durationMs: z.number().finite().nonnegative().max(86_400_000).nullable(),
  refHash: z.string().regex(/^[a-f0-9]{64}$/).nullable(),
  cohort: z.enum(["local_stub", "development", "release", "unknown"]),
}).strict();
export type PerformanceEvent = z.infer<typeof performanceSchema>;
export type PerformanceStage = PerformanceEvent["stage"];
export type PerformanceFlow = PerformanceEvent["flow"];
export type PerformanceOutcome = PerformanceEvent["outcome"];
type Context = { stage: PerformanceStage; flow: PerformanceFlow; ref?: string; cohort?: PerformanceEvent["cohort"]; enabled?: boolean };

export const performanceEnabled = () => process.env.PERFORMANCE_LOGS === "1";
export function durationMs(start: number, end: number) {
  const elapsed = end - start;
  return Number.isFinite(elapsed) && elapsed >= 0 && elapsed <= 86_400_000 ? Math.round(elapsed * 100) / 100 : null;
}

/** Construct a fresh whitelist object. Never spread caller context, request bodies or errors into logs. */
export function performanceEvent(context: Context, duration: number | null, outcome: PerformanceOutcome): PerformanceEvent {
  return performanceSchema.parse({
    event: "app_performance", version: 1, sampleId: randomUUID(), layer: "server",
    stage: context.stage, flow: context.flow, outcome, durationMs: duration,
    refHash: context.ref ? createHash("sha256").update(context.ref).digest("hex") : null,
    cohort: context.cohort ?? (process.env.PERFORMANCE_COHORT === "development" ? "development" : process.env.PERFORMANCE_COHORT === "release" ? "release" : "unknown"),
  });
}

export function startMeasurement(context: Context, options: { now?: () => number; emit?: (event: PerformanceEvent) => void } = {}) {
  const enabled = context.enabled ?? performanceEnabled();
  if (!enabled) return (_outcome: PerformanceOutcome = "ok") => {};
  const now = options.now ?? (() => performance.now());
  const started = now();
  let finished = false;
  return (outcome: PerformanceOutcome = "ok") => {
    if (finished) return;
    finished = true;
    try {
      const event = performanceEvent(context, durationMs(started, now()), outcome);
      if (options.emit) options.emit(event); else console.info(JSON.stringify(event));
    } catch { /* Measurements must not change execution or expose error text. */ }
  };
}

export async function measureOperation<T>(context: Context, operation: () => Promise<T>, classify?: (result: T) => PerformanceOutcome): Promise<T> {
  if (!(context.enabled ?? performanceEnabled())) return operation();
  const finish = startMeasurement(context);
  try {
    const result = await operation();
    let outcome: PerformanceOutcome = "ok";
    try { if (classify) outcome = classify(result); } catch { outcome = "unknown"; }
    finish(outcome);
    return result;
  } catch (error) {
    finish(error instanceof Error && error.name === "AbortError" ? "cancelled" : "error");
    throw error;
  }
}

/** Fixed categories only: arbitrary model tool names and user arguments never become dimensions. */
export function toolFlow(name: string, tools: { tool_slug?: string }[] = []): PerformanceFlow {
  const slug = name === "COMPOSIO_MULTI_EXECUTE_TOOL" && tools.length === 1 ? tools[0]?.tool_slug ?? "" : name;
  if (/^COMPOSIO_(SEARCH_TOOLS|GET_TOOL_SCHEMAS)$/.test(slug)) return "discovery";
  if (/^(GMAIL|OUTLOOK)_/.test(slug)) return "email";
  if (/^(GOOGLECALENDAR|CALCOM)_/.test(slug)) return "calendar";
  if (/^(GOOGLEMAPS|GOOGLEPLACES)_/.test(slug)) return "places";
  if (/^(GOOGLEDRIVE|GOOGLEDOCS|GOOGLESHEETS|NOTION)_/.test(slug)) return "document";
  if (/^(TODOIST|ASANA|TRELLO)_/.test(slug)) return "task";
  return "other";
}
