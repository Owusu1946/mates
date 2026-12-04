import { createHash, randomUUID } from "node:crypto";
import type { UsageSource } from "../db/schema.js";
import { recordUsage, usdToMicros } from "./record.js";

/** OpenRouter Chat Completions usage. Missing fields mean unknown, not zero. */
export type OpenRouterUsage = {
  prompt_tokens?: number | null;
  completion_tokens?: number | null;
  cost?: number | null;
  is_byok?: boolean | null;
  prompt_tokens_details?: { cached_tokens?: number | null; cache_write_tokens?: number | null } | null;
  completion_tokens_details?: { reasoning_tokens?: number | null } | null;
  cost_details?: { upstream_inference_cost?: number | null } | null;
};

export function metered<T extends Record<string, unknown>>(body: T): T & { usage: { include: true } } {
  return { ...body, usage: { include: true } };
}

/** Billing compatibility: analytics must use readMeasurements for unknown-field coverage. */
export function readUsage(usage: OpenRouterUsage | null | undefined) {
  const usd = (usage?.cost ?? 0) + (usage?.is_byok ? (usage.cost_details?.upstream_inference_cost ?? 0) : 0);
  return {
    costMicros: usdToMicros(usd),
    inputTokens: usage?.prompt_tokens ?? 0,
    cachedTokens: usage?.prompt_tokens_details?.cached_tokens ?? 0,
    outputTokens: usage?.completion_tokens ?? 0,
  };
}

const nonnegative = (value: unknown): number | null => typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
const tokens = (value: unknown) => Number.isInteger(value) ? nonnegative(value) : null;

/** Native token breakdowns overlap; reasoning is part of output, not an additional charge. */
export function readMeasurements(usage: OpenRouterUsage | null | undefined) {
  const routerCostUsd = nonnegative(usage?.cost);
  const upstreamCostUsd = nonnegative(usage?.cost_details?.upstream_inference_cost);
  const byok = typeof usage?.is_byok === "boolean" ? usage.is_byok : null;
  return {
    usageReported: usage != null,
    inputTokens: tokens(usage?.prompt_tokens),
    outputTokens: tokens(usage?.completion_tokens),
    cacheReadTokens: tokens(usage?.prompt_tokens_details?.cached_tokens),
    cacheWriteTokens: tokens(usage?.prompt_tokens_details?.cache_write_tokens),
    reasoningTokens: tokens(usage?.completion_tokens_details?.reasoning_tokens),
    byok,
    routerCostUsd,
    upstreamCostUsd,
    // Billing scope and every required component must be known for a measured total.
    totalCostUsd: byok === null || routerCostUsd === null || (byok === true && upstreamCostUsd === null)
      ? null : routerCostUsd + (byok === true ? upstreamCostUsd! : 0),
  };
}

export type MeterContext = { userId: string | null | undefined; source: UsageSource; ref?: string | null; key?: string };
export type ModelObservation = {
  /** Monotonic performance.now(), immediately before fetch. */
  startedAt?: number;
  firstTokenAt?: number;
  response?: unknown;
  outcome?: "completed" | "interrupted";
};

const hash = (value: string | null | undefined) => value ? createHash("sha256").update(value).digest("hex") : null;
const elapsed = (start: number | undefined, end: number | undefined) => {
  if (start === undefined || end === undefined) return null;
  const ms = nonnegative(end - start);
  return ms === null ? null : Math.round(ms);
};
const label = (value: unknown) => typeof value === "string" && /^[a-zA-Z0-9_./:@ -]{1,160}$/.test(value) ? value : null;

/** Whitelist identity fields: never forward raw response bodies into telemetry. */
export function responseIdentity(response: unknown) {
  const body = response && typeof response === "object" ? response as Record<string, unknown> : {};
  return { resolvedModel: label(body.model), upstreamProvider: label(body.provider) };
}

/** Structured server logs are the nullable measurement source; the ledger retains its billing semantics. */
export async function meterOpenRouter(context: MeterContext, model: string, usage: OpenRouterUsage | null | undefined, observation: ModelObservation = {}) {
  if (!context.userId) return;
  try {
    console.info(JSON.stringify({
      event: "openrouter_measurement",
      version: 1,
      attemptId: randomUUID(),
      userHash: hash(context.userId),
      refHash: hash(context.ref),
      source: context.source,
      requestedModel: model,
      ...responseIdentity(observation.response),
      outcome: observation.outcome ?? "completed",
      durationMs: elapsed(observation.startedAt, performance.now()),
      firstTokenMs: elapsed(observation.startedAt, observation.firstTokenAt),
      ...readMeasurements(usage),
    }));
  } catch {
    // Observability must not prevent recording the charge or delivering the response.
  }
  if (!usage) return;
  await recordUsage({ userId: context.userId, source: context.source, provider: "openrouter", model, ref: context.ref, key: context.key, ...readUsage(usage) });
}

/** Reads at consumer pace, preserving bytes and recording partial usage on error/cancellation. */
export function meterStream(response: Response, context: MeterContext, model: string, startedAt?: number): Response {
  if (!response.ok || !response.body || !context.userId) return response;
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let usage: OpenRouterUsage | undefined;
  let identity: Record<string, unknown> = {};
  let firstTokenAt: number | undefined;
  let finished = false;
  let streamFailed = false;
  const scan = (final: boolean) => {
    const lines = buffer.split(/\r?\n/);
    buffer = final ? "" : (lines.pop() ?? "");
    for (const line of lines) {
      if (!line.startsWith("data:")) continue;
      try {
        const chunk = JSON.parse(line.slice(5).trim());
        if (chunk.error) streamFailed = true;
        if (chunk.usage) usage = chunk.usage;
        if (chunk.model) identity.model = chunk.model;
        if (chunk.provider) identity.provider = chunk.provider;
        const delta = chunk.choices?.[0]?.delta;
        if (firstTokenAt === undefined && (delta?.content || delta?.tool_calls?.length)) firstTokenAt = performance.now();
      } catch {}
    }
  };
  const finish = (outcome: "completed" | "interrupted") => {
    if (finished) return;
    finished = true;
    buffer += decoder.decode();
    scan(true);
    void meterOpenRouter(context, model, usage, { startedAt, firstTokenAt, response: identity, outcome: streamFailed ? "interrupted" : outcome });
  };
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const { done, value } = await reader.read();
        if (finished) return;
        if (done) {
          finish("completed");
          reader.releaseLock();
          controller.close();
        } else {
          buffer += decoder.decode(value, { stream: true });
          scan(false);
          controller.enqueue(value);
        }
      } catch (error) {
        if (finished) return;
        finish("interrupted");
        reader.releaseLock();
        controller.error(error);
      }
    },
    async cancel(reason) {
      finish("interrupted");
      try { await reader.cancel(reason); } finally { reader.releaseLock(); }
    },
  });
  return new Response(body, { status: response.status, statusText: response.statusText, headers: response.headers });
}
