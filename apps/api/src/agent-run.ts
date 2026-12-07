import { scopeForToolkit, lookupCardPresentation } from "./lookup-scope.js";
import { and, eq } from "drizzle-orm";
import { getDb } from "./db/client.js";
import { agentRuns, browserSessions } from "./db/schema.js";
import { finishBrowsers, browserCard } from "./browser.js";
import { activityLabel } from "./action-policy.js";
import { sourcesCard } from "./web-search.js";
import { FALLBACK_MODEL } from "./models.js";
import { recoverLeakedCalls } from "./tool-recovery.js";
import { EMPTY_AFTER_TOOLS_NUDGE, emptyReplyFallback } from "./empty-reply.js";
import { PAGE_APP_TOOLS } from "./page-apps.js";
import { RunHandoffRequested } from "./run-handoff.js";
import { hasUsageLeft } from "./usage/gate.js";
import { fallbackItems } from "./workflow-results.js";
import type { ToolCall } from "./agent-types.js";
import type { AgentRuntime } from "./agent-runtime.js";
import { createAgentOutput } from "./agent-output.js";
import { applyApprovedActions } from "./agent-approved-actions.js";
import { restoreActionHistory } from "./agent-runtime.js";
import { requestAgentModel } from "./agent-model-step.js";
import { runNativeTool, type ToolBatch } from "./agent-native-tools.js";
import { runAppTool } from "./agent-app-tools.js";

export function createAgentStream(run: AgentRuntime) {
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      const output = createAgentOutput(run, controller);
      try {
        await applyApprovedActions(run, output);
        restoreActionHistory(run);
        for (let turn = 0; turn < 32; turn++) {
          const [paused] = await getDb()
            .select()
            .from(browserSessions)
            .where(
              and(eq(browserSessions.runId, run.runId), eq(browserSessions.status, "user_control")),
            );
          if (paused) {
            output.card(`browser_${paused.id}`, browserCard(paused));
            await getDb()
              .update(agentRuns)
              .set({
                status: "waiting_browser",
                pendingToolkit: paused.id,
                messages: run.messages as unknown as Record<string, unknown>[],
                updatedAt: new Date(),
              })
              .where(eq(agentRuns.id, run.runId));
            return;
          }
          run.signal.throwIfAborted();

          if (turn > 0 && !run.state.outOfUsage && !(await hasUsageLeft(run.userId))) {
            run.state.outOfUsage = true;
            run.messages.push({
              role: "system",
              content:
                "The user has just reached their usage limit. Don't call any more tools. Reply now with what you've found or done so far, and say in one short sentence that you paused here because their usage limit was reached and they can pick this up after it resets.",
            });
          }
          let orderedCalls: ToolCall[];
          let text = "";
          if (run.providerResume?.retry && turn === 0) {
            const saved = run.providerResume.pending.call!;
            orderedCalls = [
              {
                ...saved,
                id: `retry_${run.providerResume.pending.id}`,
                function: { ...saved.function },
              },
            ];
          } else {
            const modelStep = await requestAgentModel(run, output, { turn });
            text = modelStep.text;
            const { calls, answer } = modelStep;
            const leaked = recoverLeakedCalls(text, run.toolNames);
            if (leaked.found) {
              run.state.model = FALLBACK_MODEL;
              text = leaked.text;
              for (const recovered of leaked.calls) calls.set(1_000 + calls.size, recovered);
              if (!calls.size) {
                if (answer.streamed)
                  run.messages.push(
                    { role: "assistant", content: answer.shownText },
                    {
                      role: "system",
                      content:
                        "The user has already seen the reply above. Continue straight on from where it stops, without repeating any of it.",
                    },
                  );
                continue;
              }
            }

            if (
              !calls.size &&
              !text.trim() &&
              !answer.streamed &&
              run.messages.some((message) => message.role === "tool")
            ) {
              if (run.state.emptyAfterTools === 0) {
                run.state.emptyAfterTools++;
                run.messages.push({ role: "system", content: EMPTY_AFTER_TOOLS_NUDGE });
                continue;
              }
              text = emptyReplyFallback(run.messages);
              answer.push(text, false);
            }
            if (calls.size || text.trim() || answer.streamed) answer.finish(calls.size > 0);
            if (!calls.size) {
              if (run.state.searchUnavailable)
                output.card(`web_search_${run.runId}`, {
                  kind: "step",
                  phase: "done",
                  stage: "summary",
                  label: run.sources.get("web")?.size
                    ? "Alternative sources checked"
                    : "Search finished",
                  detail: run.sources.get("web")?.size
                    ? undefined
                    : "The answer explains any remaining limits.",
                });
              const [paused] = await getDb()
                .select()
                .from(browserSessions)
                .where(
                  and(
                    eq(browserSessions.runId, run.runId),
                    eq(browserSessions.status, "user_control"),
                  ),
                );
              if (paused) {
                output.card(`browser_${paused.id}`, browserCard(paused));
                await getDb()
                  .update(agentRuns)
                  .set({
                    status: "waiting_browser",
                    pendingToolkit: paused.id,
                    messages: [
                      ...run.messages,
                      { role: "assistant", content: text },
                    ] as unknown as Record<string, unknown>[],
                    updatedAt: new Date(),
                  })
                  .where(eq(agentRuns.id, run.runId));
                return;
              }
              for (const toolkit of new Set([
                ...run.sources.keys(),
                ...run.lookupScopeHistory.map((scope) => scope.toolkit),
              ])) {
                if (run.shownResultToolkits.has(toolkit)) continue;
                const evidence =
                  run.sources.get(toolkit) ?? new Map<string, Record<string, unknown>>();
                const scopes = scopeForToolkit(run.lookupScopeHistory, toolkit);
                if (toolkit === "web" && run.ledger.size) continue;
                const items = fallbackItems(toolkit, evidence);
                if (!items.length && !run.emptyLookups.has(toolkit) && !scopes.length) continue;
                const app = toolkit === "web" ? null : await run.appFor(toolkit);
                output.card(`results_${run.runId}_${toolkit}`, {
                  kind: "results",
                  phase: "done",
                  ...(scopes.length ? lookupCardPresentation(scopes, items.length) : {}),
                  label: scopes.length
                    ? `${app?.name ?? toolkit} lookup`
                    : items.length
                      ? `${app?.name ?? toolkit} results`
                      : "Nothing found",
                  detail: scopes.length
                    ? lookupCardPresentation(scopes, items.length).detail
                    : items.length
                      ? "From the records checked for this request."
                      : "No matching records were returned for this search.",
                  ...(scopes.length ? { lookupScopes: scopes } : {}),
                  toolkit,
                  name: app?.name,
                  logo: app?.logo,
                  items,
                  followUps: [
                    {
                      label: "Refine search",
                      prompt: `Refine the previous ${app?.name ?? toolkit} search.`,
                    },
                  ],
                });
              }
              if (run.ledger.size)
                output.card(`sources_${run.runId}`, sourcesCard(run.ledger.forAnswer(text)));
              output.finishActivity();
              await getDb()
                .update(agentRuns)
                .set({
                  status: "completed",
                  messages: [
                    ...run.messages,
                    { role: "assistant", content: text },
                  ] as unknown as Record<string, unknown>[],
                  updatedAt: new Date(),
                })
                .where(eq(agentRuns.id, run.runId));
              return;
            }
            orderedCalls = [...calls.values()];
          }
          run.execution?.onToolStep?.();
          run.messages.push({
            role: "assistant",
            content: text || null,
            tool_calls: orderedCalls,
          });
          const batch: ToolBatch = {
            turn,
            viewed: [],
            waitingChoice: false,
            waitingBrowser: false,
            waitingAction: false,
            waitingProvider: false,
          };
          for (const call of orderedCalls) {
            run.signal.throwIfAborted();
            let args: Record<string, unknown>;
            try {
              args = JSON.parse(call.function.arguments || "{}") as Record<string, unknown>;
            } catch {
              run.messages.push({
                role: "tool",
                tool_call_id: call.id,
                content: JSON.stringify({
                  error: "Those tool arguments were invalid. Please try again.",
                }),
              });
              continue;
            }
            if (batch.waiting) {
              run.messages.push({
                role: "tool",
                tool_call_id: call.id,
                content: batch.waitingProvider
                  ? "Deferred until the user chooses how to recover the failed app step."
                  : batch.waiting === "__approval__"
                    ? "Deferred until the user answers the held action."
                    : "Deferred until the requested app is connected.",
              });
              continue;
            }
            if (run.state.rideNeedsClarification) {
              run.messages.push({
                role: "tool",
                tool_call_id: call.id,
                content: "Ask the user for the missing trip information before calling more tools.",
              });
              continue;
            }
            if (
              run.state.stopProviderTools ||
              (run.state.hasResults &&
                run.state.finishWithResults &&
                !PAGE_APP_TOOLS.has(call.function.name))
            ) {
              run.messages.push({
                role: "tool",
                tool_call_id: call.id,
                content:
                  "Results have already been displayed. End this response and wait for the user's next request.",
              });
              continue;
            }
            await run.execution?.checkpoint(
              { id: call.id, name: call.function.name },
              run.messages as unknown as Record<string, unknown>[],
            );
            if (["cooper_recall", "cooper_view_attachment"].includes(call.function.name))
              output.activity(activityLabel(call.function.name));
            if (!(await runNativeTool(run, output, batch, call, args)))
              await runAppTool(run, output, batch, call, args);
          }
          // Tool results cannot carry images, so re-opened files ride in a following turn.
          if (batch.viewed.length)
            run.messages.push({
              role: "user",
              content: "[Re-opened attachment(s) to inspect.]",
              attachments: batch.viewed.map((id) => ({ id })),
              full: true,
            });
          await run.execution?.checkpoint(
            null,
            run.messages as unknown as Record<string, unknown>[],
          );
          if (batch.directRideReply && orderedCalls.length === 1) {
            run.messages.push({ role: "assistant", content: batch.directRideReply });
            output.send({ choices: [{ delta: { content: batch.directRideReply } }] });
            output.finishActivity();
            await getDb()
              .update(agentRuns)
              .set({
                status: "completed",
                messages: run.messages as unknown as Record<string, unknown>[],
                updatedAt: new Date(),
              })
              .where(eq(agentRuns.id, run.runId));
            return;
          }
          await getDb()
            .update(agentRuns)
            .set({
              status: batch.waiting
                ? batch.waitingProvider
                  ? "waiting_provider"
                  : batch.waitingAction
                    ? "waiting_action"
                    : batch.waitingBrowser
                      ? "waiting_browser"
                      : batch.waitingChoice
                        ? "waiting_choice"
                        : "waiting"
                : "running",
              pendingToolkit: batch.waiting ?? null,
              messages: run.messages as unknown as Record<string, unknown>[],
              updatedAt: new Date(),
            })
            .where(eq(agentRuns.id, run.runId));
          if (batch.waiting) {
            output.finishActivity("waiting");
            return;
          }
        }
        output.send({
          error: {
            message: `This request needs more steps. Ask ${run.mateName} to continue.`,
          },
        });
        await getDb()
          .update(agentRuns)
          .set({ status: "failed", updatedAt: new Date() })
          .where(eq(agentRuns.id, run.runId));
      } catch (error) {
        if (error instanceof RunHandoffRequested) {
          run.state.handoffRequested = true;
          output.send({ handoff: { reason: error.reason } });
        } else {
          const reason = error instanceof Error ? error.message : String(error);
          if (!run.signal.aborted)
            console.error("agent_run_failed", { runId: run.runId, message: reason });
          output.finishActivity(
            run.signal.aborted &&
              run.signal.reason instanceof Error &&
              run.signal.reason.message === "User cancelled"
              ? "cancelled"
              : "failed",
          );
          if (!run.signal.aborted)
            output.send({
              error: {
                message: `${run.mateName} couldn’t finish this request. Please try again.`,
              },
            });
          await getDb()
            .update(agentRuns)
            .set({
              status: run.signal.aborted ? "cancelled" : "failed",
              updatedAt: new Date(),
            })
            .where(eq(agentRuns.id, run.runId));
        }
      } finally {
        const [saved] = await getDb()
          .select({ status: agentRuns.status })
          .from(agentRuns)
          .where(eq(agentRuns.id, run.runId))
          .catch(() => []);
        if (
          !run.state.handoffRequested &&
          (run.signal.aborted || !saved?.status.startsWith("waiting"))
        )
          await finishBrowsers(
            run.runId,
            run.userId,
            run.signal.aborted || saved?.status === "failed" ? "cancelled" : "completed",
            output.card,
          ).catch(() => {});
        if (!run.state.cancelled) controller.close();
      }
    },
    cancel() {
      run.state.cancelled = true;
    },
  });
  return new Response(body, {
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache",
    },
  });
}
