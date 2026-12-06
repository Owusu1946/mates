import { createHash, randomUUID } from "node:crypto";
import { actionTier, isReadOnlyComposioCall } from "./action-policy.js";

export type ProviderProblem = "timeout" | "rate_limit" | "unavailable" | "authentication" | "permission" | "invalid_request" | "malformed_response" | "unknown";
export type ProviderOutcome = { slug: string; index: number; result?: unknown; problem?: ProviderProblem };

const record = (v: unknown): Record<string, unknown> | undefined => v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : undefined;

/** Inspect provider envelopes only. Email bodies and other user content are not errors. */
export function providerFailure(value: unknown, depth = 0): boolean {
  const item = record(value);
  if (!item || depth > 8) return false;
  if (item.successful === false || item.success === false || Boolean(item.error)) return true;
  if ([item.status_code, item.statusCode, item.status].some(v => typeof v === "number" && v >= 400)) return true;
  if (Array.isArray(item.results) && item.results.some(v => providerFailure(v, depth + 1))) return true;
  return [item.response, item.response_data, item.data].some(v => providerFailure(v, depth + 1));
}

export function providerProblem(value: unknown): ProviderProblem {
  const codes: number[] = [];
  const words: string[] = [];
  function visit(value: unknown, depth = 0) {
    if (depth > 8) return;
    if (typeof value === "string") { words.push(value.slice(0, 1000)); return; }
    const item = record(value);
    if (!item) return;
    if (value instanceof Error) words.push(value.name, value.message);
    for (const key of ["status", "status_code", "statusCode"]) {
      if (typeof item[key] === "number") codes.push(item[key]);
    }
    for (const key of ["error", "message", "code", "cause", "response", "response_data"]) visit(item[key], depth + 1);
    // data is an envelope only when it declares a failure, not arbitrary app content.
    if (providerFailure(item.data)) visit(item.data, depth + 1);
  }
  visit(value);
  const text = words.join(" ");
  if (codes.includes(401) || /expired.?token|invalid.?token|unauthenticated|unauthorized/i.test(text)) return "authentication";
  if (codes.includes(403) || /forbidden|permission.denied|insufficient.scope/i.test(text)) return "permission";
  if (codes.includes(429) || /rate.?limit|too many requests/i.test(text)) return "rate_limit";
  if (codes.includes(408) || codes.includes(504) || /timed?.?out|ETIMEDOUT|TimeoutError/i.test(text)) return "timeout";
  if (codes.some(c => c >= 500) || /ECONNRESET|ECONNREFUSED|ENOTFOUND|fetch failed|network|offline/i.test(text)) return "unavailable";
  if (codes.includes(400) || codes.includes(422)) return "invalid_request";
  if (value instanceof SyntaxError) return "malformed_response";
  return "unknown";
}

/** Bind batch results by position, checking a returned slug when supplied. Never guess missing successes. */
function confirmsSuccess(value: unknown, depth = 0): boolean {
  const item = record(value);
  if (!item || depth > 8) return false;
  return item.successful === true || item.success === true || [item.response, item.response_data, item.data].some(v => confirmsSuccess(v, depth + 1));
}

export function providerOutcomes(slugs: string[], value: unknown): ProviderOutcome[] {
  const item = record(value);
  const data = record(item?.data);
  const results = Array.isArray(data?.results) ? data.results : Array.isArray(item?.results) ? item.results : undefined;
  return slugs.map((slug, index) => {
    const result = results ? results[index] : slugs.length === 1 ? value : undefined;
    const entry = record(result);
    if (!entry || (results && results.length !== slugs.length) || (typeof entry.tool_slug === "string" && entry.tool_slug !== slug))
      return { slug, index, problem: "malformed_response" };
    if (providerFailure(result)) return { slug, index, result, problem: providerProblem(result) };
    // An overall failure without per-tool results cannot confirm any action.
    if (!results && providerFailure(value)) return { slug, index, result, problem: providerProblem(value) };
    if (!("data" in entry || "response" in entry || "response_data" in entry || entry.successful === true || entry.success === true))
      return { slug, index, result, problem: "malformed_response" };
    if (actionTier(slug) === "write" && !confirmsSuccess(result)) return { slug, index, result, problem: "malformed_response" };
    return { slug, index, result };
  });
}

export function failedReadTools<T extends { tool_slug?: string }>(tools: T[], outcomes: ProviderOutcome[]): T[] {
  return tools.filter((tool, index) => outcomes[index]?.problem && actionTier(tool.tool_slug ?? "") === "read");
}

export const providerProblemCopy: Record<ProviderProblem, string> = {
  timeout: "The app took too long to respond.",
  rate_limit: "The app is receiving too many requests. Wait a moment before trying again.",
  unavailable: "The app could not be reached. Check your connection or try again later.",
  authentication: "Access to the app has expired. Reconnect it in Connections before trying again.",
  permission: "The connected account does not have permission. Check its access in Connections.",
  invalid_request: "The app could not accept this request. Adjust the request before trying again.",
  malformed_response: "The app returned a response that could not be verified.",
  unknown: "The app did not return a confirmed result.",
};

export type SavedProviderCall = { id: string; type: "function"; function: { name: string; arguments: string } };
export type PendingProviderRecovery = {
  id: string; call?: SavedProviderCall; expiresAt: string; attempt: number; retryAt?: string;
};

export function savedRecovery(call: SavedProviderCall, failedTools: { tool_slug?: string; arguments?: Record<string, unknown> }[], problem: ProviderProblem, attempt: number, now = Date.now(), retryDelayMs = 30_000): PendingProviderRecovery {
  const args = JSON.parse(call.function.arguments) as Record<string, unknown>;
  const retryCall = call.function.name === "COMPOSIO_MULTI_EXECUTE_TOOL" && failedTools.length
    ? { ...call, function: { ...call.function, arguments: JSON.stringify({ ...args, tools: failedTools }) } }
    : isReadOnlyComposioCall(call.function.name, []) ? call : undefined;
  return {
    id: randomUUID(), attempt, expiresAt: new Date(now + 30 * 60_000).toISOString(),
    ...(retryCall && attempt < 3 && problem !== "invalid_request" ? { call: retryCall } : {}),
    ...(problem === "rate_limit" ? { retryAt: new Date(now + Math.max(30_000, retryDelayMs)).toISOString() } : {}),
  };
}

/** The client selects a saved action, never supplies replacement provider arguments. */
export function recoveryChoice(pending: PendingProviderRecovery, choice: string | undefined, now = Date.now()): "retry" | "skip" | undefined {
  if (Date.parse(pending.expiresAt) <= now || !Number.isFinite(Date.parse(pending.expiresAt))) return;
  if (choice === `skip_provider:${pending.id}`) return "skip";
  if (choice !== `retry_provider:${pending.id}` || !pending.call || pending.attempt >= 3 || (pending.retryAt && Date.parse(pending.retryAt) > now)) return;
  try {
    const args = JSON.parse(pending.call.function.arguments);
    if (!isReadOnlyComposioCall(pending.call.function.name, Array.isArray(args.tools) ? args.tools : [])) return;
  } catch { return; }
  return "retry";
}

/** Argument key order must not let a model replay an action in this task. */
export function providerWriteKey(slug: string, args: unknown, sessionId = ""): string {
  const canonical = (value: unknown): unknown => Array.isArray(value) ? value.map(canonical)
    : value && typeof value === "object" ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, canonical(v)])) : value;
  return createHash("sha256").update(JSON.stringify([sessionId, slug, canonical(args)])).digest("hex");
}

/** Respect a supplied Retry-After; absent guidance uses a conservative 30-second wait. */
export function providerRetryDelay(value: unknown, now = Date.now()): number {
  const item = record(value);
  if (!item) return 30_000;
  const headers = item.headers;
  const raw = headers instanceof Headers ? headers.get("retry-after") : record(headers)?.["retry-after"] ?? record(headers)?.["Retry-After"];
  if (typeof raw === "string" || typeof raw === "number") {
    const seconds = Number(raw);
    const delay = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(String(raw)) - now;
    if (Number.isFinite(delay) && delay > 0) return Math.min(delay, 30 * 60_000);
  }
  return 30_000;
}

/** One provider attempt. No internal retries: reads wait for a user choice; writes may have committed. */
export async function runProviderCall(call: SavedProviderCall, execute: (call: SavedProviderCall) => Promise<string>) {
  const args = JSON.parse(call.function.arguments) as { tools?: { tool_slug?: string }[] };
  const batch = Array.isArray(args.tools) ? args.tools : [];
  let parsed: unknown;
  let error: unknown;
  try { parsed = JSON.parse(await execute(call)); } catch (caught) { error = caught; }
  const outcomes: ProviderOutcome[] = batch.length
    ? error ? batch.map((tool, index) => ({ slug: tool.tool_slug ?? "", index, problem: providerProblem(error) }))
      : providerOutcomes(batch.map(tool => tool.tool_slug ?? ""), parsed)
    : [];
  const failed = Boolean(error) || providerFailure(parsed) || outcomes.some(o => o.problem !== undefined) || !parsed || typeof parsed !== "object";
  const problem = error ? providerProblem(error) : outcomes.find(o => o.problem)?.problem ?? providerProblem(parsed);
  return { parsed, outcomes, failed, problem, retryDelayMs: providerRetryDelay(error ?? parsed) };
}
