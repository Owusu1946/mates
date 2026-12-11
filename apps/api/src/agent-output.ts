import type { ActivityOperation } from "@muse-clone/client-core";
import { runProviderCall } from "./provider-recovery.js";
import {
  actionConfirmation,
  appActionReceipt,
  receiptResourceIdentifiers,
} from "./action-receipts.js";
import { activityCard } from "./run-activity.js";
import { type WorkflowCard } from "./integrations.js";
import { actionTier, undoFor } from "./action-policy.js";
import { saveUndoWithExpiry } from "./undo.js";
import { pageCard } from "./pages.js";
import { partialField, saveDraft } from "./page-drafts.js";
import { ownedApp, pageAppsEnabled } from "./page-apps.js";
import { doneCard, toolkitOf } from "./plans.js";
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
  const activity = (label: string, app?: string, operation?: ActivityOperation) => {
    const last = activitySteps.at(-1);
    if (last?.label === label && last.state === "running") return;
    if (last) last.state = "observed";
    activitySteps.push({
      label,
      state: "running",
      startedAt: new Date().toISOString(),
      ...(app ? { app } : {}),
      ...(operation ? { operation } : {}),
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
  const recordAction = (action: (typeof doneActions)[number]) => {
    doneActions.push(action);
    card(`done_${run.runId}`, doneCard(doneActions));
  };

  const recordProviderOutcomes = async (
    call: ToolCall,
    batch: { tool_slug?: string; arguments?: Record<string, unknown> }[],
    outcomes: Awaited<ReturnType<typeof runProviderCall>>["outcomes"],
  ) => {
    for (const [index, tool] of batch.entries()) {
      const slug = tool.tool_slug ?? "";
      if (actionTier(slug) !== "write") continue;
      const outcome = outcomes[index];

      const result = !outcome
        ? undefined
        : !outcome.problem
          ? outcome.result
          : actionConfirmation(outcome.result) === "failed"
            ? outcome.result
            : undefined;
      const app = await run.appFor(toolkitOf(slug));
      const receipt = appActionReceipt({
        id: `${call.id}_${index}`,
        slug,
        args: tool.arguments ?? {},
        result,
        app: app?.name,
        logo: app?.logo,
      });
      if (receipt.status === "done") {
        const inverse = undoFor(slug, tool.arguments ?? {}, receiptResourceIdentifiers(result));
        const undo = inverse
          ? await saveUndoWithExpiry(run.userId, run.session.sessionId, inverse).catch(() => null)
          : null;
        if (undo) receipt.undo = { kind: "app", ...undo };
      }
      recordAction(receipt);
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
    recordAction,
    recordProviderOutcomes,
  };
}

export type AgentOutput = ReturnType<typeof createAgentOutput>;
