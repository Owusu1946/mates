import { measureOperation, toolFlow } from "./performance.js";
import { providerFailure, providerWriteKey, runProviderCall } from "./provider-recovery.js";
import { getComposio, type WorkflowCard } from "./integrations.js";
import { actionTier, cleanArguments } from "./action-policy.js";
import { saveGrants } from "./permissions.js";
import { executePlan, planCard } from "./plans.js";
import type { AgentRuntime } from "./agent-runtime.js";
import type { AgentOutput } from "./agent-output.js";

export async function applyApprovedActions(run: AgentRuntime, output: AgentOutput) {
  if (run.providerResume)
    output.card(`provider_${run.runId}`, {
      kind: "step",
      phase: run.providerResume.retry ? "running" : "done",
      label: run.providerResume.retry ? "Retrying the saved lookup" : "Using confirmed results",
    });

  if (run.planResume) {
    const { pending, approved, message } = run.planResume;
    const apps = new Map(pending.apps);
    if (!approved) {
      output.card(pending.cardId, planCard(pending.pendingPlan, apps, [], undefined, true));
      message.content = JSON.stringify({
        declined: true,
        note: "The user declined this plan. Do not perform any of its actions.",
      });
    } else {
      const results = await executePlan({
        plan: pending.pendingPlan,
        approved,
        session: run.session,
        userId: run.userId,
        chatId: run.execution?.chatId ?? null,
        timezone: run.execution?.timezone,
        onProgress: (done, running) =>
          output.card(pending.cardId, planCard(pending.pendingPlan, apps, done, running)),
      });
      message.content = JSON.stringify({
        planExecuted: true,
        providerWriteUncertain: results.some((result) => result.status === "failed"),
        providerWriteKeys: pending.pendingPlan.actions
          .filter((action) => action.kind === "app" && approved.has(action.id))
          .map((action) =>
            action.kind === "app"
              ? providerWriteKey(
                  action.tool_slug,
                  cleanArguments(action.arguments),
                  run.session.sessionId,
                )
              : "",
          ),
        results: results.map((r) => ({
          ...r,
          title: pending.pendingPlan.actions.find((a) => a.id === r.id)?.title,
        })),
      });
    }
    await run.execution?.checkpoint(null, run.messages as unknown as Record<string, unknown>[]);
  }

  if (run.approvalResume) {
    const { call, choice, message, keys, canAlways, card: shown } = run.approvalResume;
    const always = choice === "always" && canAlways;
    const answered = (phase: WorkflowCard["phase"], picked: "allow" | "always" | "decline") =>
      shown?.approval &&
      output.card(call.id, { ...shown, phase, approval: { ...shown.approval, choice: picked } });
    if (choice === "decline") {
      message.content = JSON.stringify({
        declined: true,
        note: "The user chose not to allow this exact action. Do not execute it through any tool.",
      });
      answered("done", "decline");
    } else {
      if (always)
        await saveGrants(run.userId, keys).catch(() =>
          console.warn("grant_save_failed", { runId: run.runId }),
        );
      await run.execution?.checkpoint({ id: call.id, name: call.function.name, approved: true });
      const receiptStart = output.doneActions.length;
      const approvedBatch = (JSON.parse(call.function.arguments).tools ?? []) as {
        tool_slug?: string;
        arguments?: Record<string, unknown>;
      }[];
      let recorded = false;
      try {
        const {
          parsed,
          failed: callFailed,
          outcomes,
        } = await runProviderCall(call, (saved) =>
          measureOperation(
            {
              stage: "provider_call",
              flow: toolFlow(call.function.name),
              ref: run.execution?.runId ?? run.runId,
            },
            () => getComposio().provider.executeToolCall(run.session, saved),
            (output) => (providerFailure(JSON.parse(output)) ? "error" : "ok"),
          ),
        );
        const args = JSON.parse(call.function.arguments);
        await output.recordProviderOutcomes(
          call,
          Array.isArray(args.tools) ? args.tools : [],
          outcomes,
        );
        recorded = true;
        const failed =
          callFailed ||
          output.doneActions.slice(receiptStart).some((receipt) => receipt.status === "failed");
        message.content = JSON.stringify({
          result: parsed,
          cooperOutcomes: outcomes
            .filter((o) => !o.problem)
            .map((o) => ({ slug: o.slug, result: o.result })),
          providerReceipts: output.doneActions.slice(receiptStart),
          approvedActionExecuted: !failed,
          approvedKeys: keys,
          providerWriteUncertain: failed,
          providerWriteKeys: (() => {
            const args = JSON.parse(call.function.arguments);
            return Array.isArray(args.tools)
              ? args.tools
                  .filter((t: { tool_slug?: string }) => actionTier(t.tool_slug ?? "") === "write")
                  .map((t: { tool_slug?: string; arguments?: unknown }) =>
                    providerWriteKey(t.tool_slug ?? "", t.arguments ?? {}, run.session.sessionId),
                  )
              : [providerWriteKey(call.function.name, args, run.session.sessionId)];
          })(),
        });
        answered(failed ? "error" : "done", always ? "always" : "allow");
      } catch {
        if (!recorded) await output.recordProviderOutcomes(call, approvedBatch, []);
        message.content = JSON.stringify({
          providerReceipts: output.doneActions.slice(receiptStart),
          outcomeUnknown: true,
          approvedKeys: keys,
          note: "The approved request failed or timed out. Verify the external outcome before retrying. Do not automatically repeat this action.",
        });
        answered("error", always ? "always" : "allow");
      }
    }
    await run.execution?.checkpoint(null, run.messages as unknown as Record<string, unknown>[]);
  }
  // Who is asking: the user in chat, or a routine, watch, habit or mission while they're away.
}
