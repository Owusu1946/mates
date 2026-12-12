import { createHash, randomUUID } from "node:crypto";
import { actionTier, isReadOnlyComposioCall } from "./action-policy.js";

export type ProviderProblem = "timeout" | "rate_limit" | "unavailable" | "authentication" | "permission" | "invalid_request" | "malformed_response" | "unknown";
type ProviderIdentity = { slug: string; index: number; result?: unknown };
export type ProviderOutcome = ProviderIdentity & (
  | { status: "confirmed"; problem?: never; entity: Record<string, unknown>; resourceIds: Record<string, string>; lookup: { records?: unknown[]; more: boolean; remote: boolean } }
  | { status: "failed" | "uncertain"; problem: ProviderProblem }
);

const record = (v: unknown): Record<string, unknown> | undefined => v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : undefined;

type ProviderFacts = {
  object: boolean;
  failure: boolean;
  success: boolean;
  envelope: boolean;
  entity: Record<string, unknown>;
  nestedEntity: boolean;
  records?: unknown[];
  more: boolean;
  remote: boolean;
};

function inspectProviderResult(value: unknown, depth = 0): ProviderFacts {
  const item = depth <= 8 ? record(value) : undefined;
  if (!item) return { object: false, failure: false, success: false, envelope: false, entity: {}, nestedEntity: false, records: Array.isArray(value) ? value : undefined, more: false, remote: false };
  const children = [item.response, item.response_data, item.data].map(child => inspectProviderResult(child, depth + 1));
  const entries = Array.isArray(item.results) ? item.results.map(entry => inspectProviderResult(entry, depth + 1)) : [];
  const nested = children.find(child => child.object);
  return {
    object: true,
    failure: item.successful === false || item.success === false || Boolean(item.error)
      || [item.status_code, item.statusCode, item.status].some(code => typeof code === "number" && code >= 400)
      || [...children, ...entries].some(child => child.failure),
    success: item.successful === true || item.success === true || children.some(child => child.success),
    envelope: "data" in item || "response" in item || "response_data" in item || item.successful === true || item.success === true,
    entity: nested?.entity ?? item,
    nestedEntity: Boolean(nested),
    records: ["messages", "emails", "events", "items", "bookings", "places", "results", "documents", "records"].map(key => item[key]).find(Array.isArray)
      ?? children.find(child => child.records !== undefined)?.records,
    more: Boolean(item.nextPageToken || item.next_page_token || item.next_cursor || item.has_more === true || item.hasMore === true) || children.some(child => child.more),
    remote: Boolean(item.remote_file_info) || children.some(child => child.remote),
  };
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
    if (inspectProviderResult(item.data).failure) visit(item.data, depth + 1);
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

export function providerOutcomes(slugs: string[], value: unknown): ProviderOutcome[] {
  const item = record(value);
  const data = record(item?.data);
  const results = Array.isArray(data?.results) ? data.results : Array.isArray(item?.results) ? item.results : undefined;
  return slugs.map((slug, index): ProviderOutcome => {
    const result = results ? results[index] : slugs.length === 1 ? value : undefined;
    const entry = record(result);
    const identity = { slug, index, result };
    if (!entry || (results && results.length !== slugs.length) || (typeof entry.tool_slug === "string" && entry.tool_slug !== slug))
      return { ...identity, status: "uncertain", problem: "malformed_response" };
    const facts = inspectProviderResult(result);
    if (facts.failure) return { ...identity, status: "failed", problem: providerProblem(result) };
    if (!facts.envelope || (actionTier(slug) === "write" && !facts.success))
      return { ...identity, status: "uncertain", problem: "malformed_response" };
    const resourceIds = facts.nestedEntity ? Object.fromEntries(["event_id", "eventId", "draft_id", "draftId", "id"].flatMap(key => {
      const id = facts.entity[key];
      return typeof id === "string" && id ? [[key, id]] : [];
    })) : {};
    return { ...identity, status: "confirmed", entity: facts.entity, resourceIds, lookup: { records: facts.records, more: facts.more, remote: facts.remote } };
  });
}

export function failedReadTools<T extends { tool_slug?: string }>(tools: T[], outcomes: ProviderOutcome[]): T[] {
  return tools.filter((tool, index) => outcomes[index]?.status !== "confirmed" && actionTier(tool.tool_slug ?? "") === "read");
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

export function providerWriteKey(slug: string, args: unknown, sessionId = ""): string {
  const canonical = (value: unknown): unknown => Array.isArray(value) ? value.map(canonical)
    : value && typeof value === "object" ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, canonical(v)])) : value;
  return createHash("sha256").update(JSON.stringify([sessionId, slug, canonical(args)])).digest("hex");
}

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

export async function runProviderCall(call: SavedProviderCall, execute: (call: SavedProviderCall) => Promise<string>) {
  const args = JSON.parse(call.function.arguments) as { tools?: { tool_slug?: string }[] };
  const batch = Array.isArray(args.tools) ? args.tools : [];
  let parsed: unknown;
  let error: unknown;
  try { parsed = JSON.parse(await execute(call)); } catch (caught) { error = caught; }
  const outcomes: ProviderOutcome[] = error
    ? batch.map((tool, index) => ({ slug: tool.tool_slug ?? "", index, status: actionTier(tool.tool_slug ?? "") === "read" ? "failed" : "uncertain", problem: providerProblem(error) }))
    : providerOutcomes(batch.map(tool => tool.tool_slug ?? ""), parsed);
  const failed = Boolean(error) || outcomes.some(outcome => outcome.status !== "confirmed")
    || (!batch.length && (!record(parsed) || inspectProviderResult(parsed).failure));
  const problem = error ? providerProblem(error) : outcomes.find(outcome => outcome.status !== "confirmed")?.problem ?? providerProblem(parsed);
  return { parsed, outcomes, failed, problem, retryDelayMs: providerRetryDelay(error ?? parsed) };
}
