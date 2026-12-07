import { accountLabelsFromHistory } from "./agent-accounts.js";
import { type LookupScope } from "./lookup-scope.js";
import { getApp } from "./integrations.js";
import { type Origin } from "./permissions.js";
import { SourceLedger, type WebSource } from "./web-search.js";
import { CHAT_MODEL } from "./models.js";
import { toolkitOf } from "./plans.js";
import { attachmentCache as createAttachmentCache } from "./attachments.js";
import { collectSources, appSourceGroups, isEmptyLookup } from "./workflow-results.js";
import type { PreparedAgentRun } from "./agent-setup.js";
type RunState = {
  model: string;
  lastApp: Awaited<ReturnType<typeof getApp>>;
  searchUnavailable: boolean;
  finishWithResults: boolean;
  stopProviderTools: boolean;
  rideNeedsClarification: boolean;
  outOfUsage: boolean;
  hasResults: boolean;
  cancelled: boolean;
  handoffRequested: boolean;
  modelStartObserved: boolean;
  firstTokenObserved: boolean;
  uncertainProviderWrite: boolean;
  emptyAfterTools: number;
};

export function createAgentRuntime(prepared: PreparedAgentRun) {
  const { messages, runId, turns, providerResume, session } = prepared;
  const sources = new Map<string, Map<string, Record<string, unknown>>>();
  const emptyLookups = new Set<string>();
  const lookupScopeHistory: LookupScope[] = [];
  const shownResultToolkits = new Set<string>();
  const selectedAccountLabels = accountLabelsFromHistory(messages);

  const ledger = new SourceLedger(
    messages.flatMap((message) => {
      if (message.role !== "tool" || !message.content?.includes('"cooperToolkit":"web"')) return [];
      try {
        const saved = JSON.parse(message.content) as {
          results?: {
            id: string;
            url: string;
            title: string;
            published: string | null;
            excerpts: string[];
          }[];
        };
        return (saved.results ?? [])
          .filter((r) => r.id && r.url)
          .map((r): WebSource => ({
            id: r.id,
            url: r.url,
            title: r.title,
            domain: new URL(r.url).hostname.replace(/^www\./, ""),
            publishedAt: r.published,
            excerpts: r.excerpts ?? [],
          }));
      } catch {
        return [];
      }
    }),
  );
  const webCalls = { web_search: 0, web_read: 0 };
  for (const message of messages)
    if (message.role === "tool" && message.content) {
      try {
        const saved = JSON.parse(message.content);
        if (Array.isArray(saved.cooperLookupScopes))
          lookupScopeHistory.push(...saved.cooperLookupScopes);
        const groups = Array.isArray(saved.cooperOutcomes)
          ? saved.cooperOutcomes.map((o: { slug: string; result: unknown }) => ({
              toolkit: toolkitOf(o.slug),
              result: o.result,
            }))
          : Array.isArray(saved.cooperTools)
            ? appSourceGroups(saved.cooperTools, saved.result)
            : saved.cooperToolkit
              ? [{ toolkit: saved.cooperToolkit, result: saved.result }]
              : [];
        for (const { toolkit, result: data } of groups) {
          const map = sources.get(toolkit) ?? new Map();
          collectSources(data, map);
          sources.set(toolkit, map);
          if (toolkit === "web") {
            if (
              data &&
              typeof data === "object" &&
              (data as { verifiedEmpty?: boolean }).verifiedEmpty === true
            )
              emptyLookups.add(toolkit);
            else if (map.size) emptyLookups.delete(toolkit);
          } else if (isEmptyLookup(data)) emptyLookups.add(toolkit);
        }
      } catch {}
    }
  const encoder = new TextEncoder();

  const attachmentCache = createAttachmentCache();
  const progressId = `workflow_${runId}`;
  const exhaustive = /\b(all|every|entire|exhaustive)\b/i.test(
    turns.filter((t) => t.role === "user").at(-1)?.content ?? "",
  );
  const executions = new Map<string, number>();
  const browserExecutions = new Map<string, number>();
  const state: RunState = {
    model: CHAT_MODEL,
    lastApp: null,
    searchUnavailable: messages.some(
      (m) => m.role === "tool" && m.content?.includes('"searchUnavailable":true'),
    ),
    finishWithResults: providerResume?.retry === false,
    stopProviderTools: providerResume?.retry === false,
    rideNeedsClarification: false,
    outOfUsage: false,
    hasResults: false,
    cancelled: false,
    handoffRequested: false,
    modelStartObserved: false,
    firstTokenObserved: false,
    uncertainProviderWrite: false,
    emptyAfterTools: 0,
  };
  const appsByToolkit = new Map<string, Promise<Awaited<ReturnType<typeof getApp>>>>();
  const appFor = (toolkit: string) => {
    if (state.lastApp?.slug === toolkit) return Promise.resolve(state.lastApp);
    if (!appsByToolkit.has(toolkit))
      appsByToolkit.set(
        toolkit,
        getApp(session, toolkit).catch(() => null),
      );
    return appsByToolkit.get(toolkit)!;
  };
  const origin: Origin = prepared.execution?.live === false ? "unattended" : "chat";
  return {
    ...prepared,
    state,
    sources,
    emptyLookups,
    ledger,
    webCalls,
    encoder,
    attachmentCache,
    progressId,
    exhaustive,
    executions,
    browserExecutions,
    appFor,
    lookupScopeHistory,
    shownResultToolkits,
    selectedAccountLabels,
    origin,
    allowedInTask: new Set<string>(),
    writeKeys: new Set<string>(),
  };
}

export type AgentRuntime = ReturnType<typeof createAgentRuntime>;

export function restoreActionHistory(run: AgentRuntime) {
  for (const key of run.messages.flatMap((m) => {
    if (m.role !== "tool" || typeof m.content !== "string" || !m.content.includes('"approvedKeys"'))
      return [];
    try {
      return (JSON.parse(m.content) as { approvedKeys?: string[] }).approvedKeys ?? [];
    } catch {
      return [];
    }
  }))
    run.allowedInTask.add(key);
  for (const message of run.messages) {
    if (message.role !== "tool" || !message.content) continue;
    try {
      const saved = JSON.parse(message.content);
      for (const key of saved.providerWriteKeys ?? []) run.writeKeys.add(key);
      if (saved.providerWriteUncertain || saved.outcomeUnknown)
        run.state.uncertainProviderWrite = true;
    } catch {}
  }
}
