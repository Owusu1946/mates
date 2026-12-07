import { runProviderCall } from "./provider-recovery.js";
import { activityCard } from "./run-activity.js";
import { type WorkflowCard } from "./integrations.js";
import { actionTier, describeAction, undoFor } from "./action-policy.js";
import { saveUndo } from "./undo.js";
import { pageCard } from "./pages.js";
import { partialField, saveDraft } from "./page-drafts.js";
import { ownedApp, pageAppsEnabled } from "./page-apps.js";
import { doneCard, extractLinks, toolkitOf } from "./plans.js";
import { collectSources, isEmptyLookup } from "./workflow-results.js";
import type { ToolCall } from "./agent-types.js";
import type { AgentRuntime } from "./agent-runtime.js";

export function createAgentOutput(
  run: AgentRuntime,
  controller: ReadableStreamDefaultController<Uint8Array>,
) {
  const send = (data: unknown) => {
    if (!run.state.cancelled && !run.signal.aborted)
      controller.enqueue(run.encoder.encode(`data: ${JSON.stringify(data)}\n\n`));
  };
  const card = (id: string, state: WorkflowCard) => {
    send({ cooper: { type: "tool", id, state } });
  };
  const pageCards = new Map<string, string>();
  const drafts = new Map<string, { at: number; saving: Promise<void> }>();
  const draftIdOf = (callId: string) => `${run.runId}_${callId}`;
  const editing = new Set<string>();
  const draftPage = (call: ToolCall) => {
    if (!call.id || !pageAppsEnabled()) return;
    if (call.function.name === "cooper_update_html") {
      const pageId = partialField(call.function.arguments, "pageId");
      if (!pageId || !/^[0-9a-f-]{36}$/.test(pageId) || editing.has(pageId)) return;
      editing.add(pageId);
      void ownedApp(run.userId, pageId).then(
        (row) => {
          if (row)
            card(pageCards.get(pageId) ?? `page_${pageId}`, {
              ...pageCard(row),
              phase: "running",
              page: { ...pageCard(row).page!, status: "editing" },
            });
        },
        () => undefined,
      );
      return;
    }
    if (call.function.name !== "cooper_show_html") return;
    const state = drafts.get(call.id) ?? { at: 0, saving: Promise.resolve() };
    if (Date.now() - state.at < 700) return;
    const html = partialField(call.function.arguments, "html");
    if (!html) return;
    state.at = Date.now();
    drafts.set(call.id, state);
    const title = partialField(call.function.arguments, "title")?.slice(0, 80) || "New page";
    const draftId = draftIdOf(call.id);
    state.saving = state.saving
      .then(() => saveDraft(draftId, run.userId, title, html))
      .then(
        () =>
          card(`page_call_${call.id}`, {
            kind: "page",
            phase: "running",
            label: title,
            page: {
              pageId: "",
              title,
              emoji: null,
              status: "writing",
              built: html.length,
              total: 0,
              version: 0,
              sections: [],
              shared: false,
              format: "app",
              draftId,
              updatedAt: new Date().toISOString(),
            },
          }),
        () => undefined,
      );
  };
  const activitySteps: NonNullable<WorkflowCard["activity"]> = [];
  const startedAt = new Date().toISOString();
  const activity = (label: string, app?: string) => {
    const last = activitySteps.at(-1);
    if (last?.label === label && last.state === "running") return;
    if (last) last.state = "observed";
    activitySteps.push({
      label,
      state: "running",
      startedAt: new Date().toISOString(),
      ...(app ? { app } : {}),
    });
    card(run.progressId, {
      kind: "step",
      phase: "running",
      activityStatus: "running",
      label,
      activity: activitySteps.map((s) => ({ ...s })),
      startedAt,
    });
  };
  const finishActivity = (
    status: "completed" | "waiting" | "failed" | "cancelled" = "completed",
  ) => {
    card(
      run.progressId,
      activityCard(
        {
          kind: "step",
          phase: "running",
          label: activitySteps.at(-1)?.label ?? "Working on your request",
          activity: activitySteps.map((step) => ({ ...step })),
          startedAt,
        },
        status,
        new Date().toISOString(),
      ),
    );
  };
  const doneActions: NonNullable<WorkflowCard["plan"]>["actions"] = run.messages.flatMap(
    (message) => {
      if (message.role !== "tool" || !message.content) return [];
      try {
        return JSON.parse(message.content).providerReceipts ?? [];
      } catch {
        return [];
      }
    },
  );
  const recordDone = (action: (typeof doneActions)[number]) => {
    doneActions.push(action);
    card(`done_${run.runId}`, doneCard(doneActions));
  };
  const recordProviderSuccesses = async (
    call: ToolCall,
    batch: { tool_slug?: string; arguments?: Record<string, unknown> }[],
    outcomes: Awaited<ReturnType<typeof runProviderCall>>["outcomes"],
  ) => {
    for (const [i, tool] of batch.entries()) {
      const slug = tool.tool_slug ?? "";
      if (actionTier(slug) !== "write") continue;
      const outcome = outcomes[i];
      if (!outcome || outcome.problem) continue;
      const result = outcome.result;
      const inverse = undoFor(slug, tool.arguments ?? {}, result);
      const undoId = inverse
        ? await saveUndo(run.userId, run.session.sessionId, inverse).catch(() => null)
        : null;
      const app = await run.appFor(slug.split("_")[0]!.toLowerCase());
      recordDone({
        id: `${call.id}_${i}`,
        kind: "app",
        ...describeAction(slug, tool.arguments ?? {}, true),
        app: app?.name,
        logo: app?.logo,
        status: "done",
        links: [...extractLinks(result)].map(([label, url]) => ({ label, url })),
        ...(undoId ? { undo: { kind: "app" as const, id: undoId } } : {}),
      });
    }
    for (const outcome of outcomes.filter((o) => !o.problem)) {
      const slug = toolkitOf(outcome.slug);
      const map = run.sources.get(slug) ?? new Map();
      collectSources(outcome.result, map);
      run.sources.set(slug, map);
      if (isEmptyLookup(outcome.result)) run.emptyLookups.add(slug);
    }
  };

  return {
    send,
    card,
    pageCards,
    drafts,
    draftIdOf,
    draftPage,
    activity,
    finishActivity,
    doneActions,
    recordDone,
    recordProviderSuccesses,
  };
}

export type AgentOutput = ReturnType<typeof createAgentOutput>;
