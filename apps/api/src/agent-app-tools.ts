import { measureOperation, toolFlow } from "./performance.js";
import {
  providerFailure,
  providerProblemCopy,
  failedReadTools,
  savedRecovery,
  providerWriteKey,
  runProviderCall,
  type PendingProviderRecovery,
} from "./provider-recovery.js";
import { lookupScopes as captureLookupScopes } from "./lookup-scope.js";
import { getApp, getComposio, type WorkflowCard } from "./integrations.js";
import {
  actionTier,
  batchTier,
  cleanArguments,
  describeAction,
  isReadOnlyComposioCall,
} from "./action-policy.js";
import {
  canAlwaysAllow,
  categoryOf,
  decide,
  grantedKeys,
  markGrantsUsed,
  selfAddresses,
  targetsOf,
  type ActionCategory,
} from "./permissions.js";
import { pushToUser } from "./delivery.js";
import { reviewAction, reviewInput } from "./outbound-check.js";
import { looksLikeSecret } from "@muse-clone/code-core";
import { describeStep } from "./step-labels.js";
import { toolkitOf } from "./plans.js";
import { collectSources } from "./workflow-results.js";
import type { ModelMessage, PendingApproval, ToolCall } from "./agent-types.js";
import type { AgentRuntime } from "./agent-runtime.js";
import type { AgentOutput } from "./agent-output.js";
import type { ToolBatch } from "./agent-native-tools.js";

const APPROVAL_TTL_MS = 24 * 60 * 60_000;
async function accountChoices(
  userId: string,
  toolkit: string,
  app: { name?: string; logo?: string } | null,
  messages: ModelMessage[],
) {
  const chosen = messages.some(
    (m) =>
      m.role === "system" &&
      m.content?.includes('"cooperAccounts"') &&
      m.content?.includes(`"${toolkit}"`),
  );
  if (chosen) return null;
  const accounts = await getComposio().connectedAccounts.list({
    userIds: [userId],
    toolkitSlugs: [toolkit],
    statuses: ["ACTIVE"],
  });
  if (accounts.items.length <= 1) return null;
  return accounts.items.slice(0, 10).map((account, index) => ({
    id: account.id,
    accountId: account.id,
    toolkit,
    label: account.alias ?? account.wordId ?? `${app?.name ?? toolkit} account ${index + 1}`,
    detail: `Connected ${new Date(account.createdAt).toLocaleDateString("en-GB")}`,
    logo: app?.logo,
  }));
}
export async function runAppTool(
  run: AgentRuntime,
  output: AgentOutput,
  turnState: ToolBatch,
  call: ToolCall,
  args: Record<string, unknown>,
) {
  const batch = Array.isArray(args.tools)
    ? (args.tools as {
        tool_slug?: string;
        arguments?: Record<string, unknown>;
      }[])
    : [];
  const limitFor = (slug: string) =>
    slug === "GMAIL_FETCH_EMAILS" && !run.exhaustive
      ? 2
      : slug === "GMAIL_FETCH_MESSAGE_BY_MESSAGE_ID"
        ? 8
        : 4;
  const overLimit = batch.some(
    (tool) => (run.executions.get(tool.tool_slug ?? "") ?? 0) >= limitFor(tool.tool_slug ?? ""),
  );
  if (overLimit) {
    run.messages.push({
      role: "tool",
      tool_call_id: call.id,
      content:
        "Lookup limit reached. Do not fetch another page. Answer the user's original request now using the successful results already obtained; explain any limitations honestly.",
    });
    run.state.finishWithResults = true;
    return;
  }
  for (const tool of batch) {
    const slug = tool.tool_slug ?? "";
    if (tool.arguments) tool.arguments = cleanArguments(tool.arguments);
    run.executions.set(slug, (run.executions.get(slug) ?? 0) + 1);
    if (slug === "GMAIL_FETCH_EMAILS" && !run.exhaustive && tool.arguments) {
      tool.arguments.max_results = Math.min(Number(tool.arguments.max_results) || 20, 20);
      tool.arguments.include_payload = false;
      tool.arguments.verbose = false;
      delete tool.arguments.page_token;
    }
  }
  call.function.arguments = JSON.stringify(args);
  const toolkit = batch[0]?.tool_slug?.split("_")[0]?.toLowerCase();
  if (toolkit && run.state.lastApp?.slug !== toolkit)
    run.state.lastApp = await getApp(run.session, toolkit).catch(() => null);
  if (toolkit && run.state.lastApp && !run.state.lastApp.connected && !run.state.lastApp.noAuth) {
    turnState.waiting = toolkit;
    output.card(call.id, {
      kind: "connection",
      phase: "waiting",
      label: `Connect ${run.state.lastApp.name}`,
      name: run.state.lastApp.name,
      logo: run.state.lastApp.logo,
      toolkit,
      detail: `${run.mateName} needs ${run.state.lastApp.name} to complete this request.`,
      resumeRunId: run.runId,
    });
    run.messages.push({
      role: "tool",
      tool_call_id: call.id,
      content: `Waiting for the user to connect ${run.state.lastApp.name}. No action has been performed.`,
    });
    return;
  }
  if (toolkit && !(run.providerResume?.retry && turnState.turn === 0)) {
    const options = await accountChoices(run.userId, toolkit, run.state.lastApp, run.messages);
    if (options) {
      turnState.waiting = "__choice__";
      turnState.waitingChoice = true;
      output.card(call.id, {
        kind: "choice",
        phase: "waiting",
        label: `Which ${run.state.lastApp?.name ?? toolkit} account should I use?`,
        options,
        resumeRunId: run.runId,
      });
      run.messages.push({
        role: "tool",
        tool_call_id: call.id,
        content: JSON.stringify({ pendingChoice: options }),
      });
      return;
    }
  }
  const tier =
    call.function.name === "COMPOSIO_MULTI_EXECUTE_TOOL"
      ? batchTier(batch.map((tool) => tool.tool_slug ?? ""))
      : isReadOnlyComposioCall(call.function.name, batch)
        ? "read"
        : "write";
  const mutationKeys =
    tier === "write"
      ? batch.length
        ? batch
            .filter((t) => actionTier(t.tool_slug ?? "") === "write")
            .map((t) =>
              providerWriteKey(t.tool_slug ?? "", t.arguments ?? {}, run.session.sessionId),
            )
        : [providerWriteKey(call.function.name, args, run.session.sessionId)]
      : [];
  if (
    mutationKeys.length &&
    (run.state.uncertainProviderWrite ||
      mutationKeys.length !== new Set(mutationKeys).size ||
      mutationKeys.some((key) => run.writeKeys.has(key)))
  ) {
    run.messages.push({
      role: "tool",
      tool_call_id: call.id,
      content: JSON.stringify({
        blocked: true,
        note: "An earlier write in this task is already confirmed or has an uncertain outcome. Verify it in the app. Do not repeat it or try another write.",
      }),
    });
    run.state.stopProviderTools = true;
    return;
  }

  if (call.function.name === "COMPOSIO_MULTI_EXECUTE_TOOL" && tier === "write") {
    const checks = batch.map((tool) => {
      const slug = tool.tool_slug ?? "";
      const category = categoryOf(slug, tool.arguments ?? {});
      return {
        tool,
        slug,
        category,
        toolkit: slug.split("_")[0]!.toLowerCase(),
        targets: targetsOf(slug, tool.arguments ?? {}),
      };
    });
    const risky = checks.filter((check) =>
      ["send", "share", "delete", "spend"].includes(check.category),
    );
    if (risky.length) {
      const self = risky.some((check) => check.targets.length)
        ? await selfAddresses(run.userId)
        : new Set<string>();
      const firstPass = risky.map((check) => ({
        check,
        ...decide({ ...check, origin: run.origin, self, allowed: run.allowedInTask }),
      }));
      const granted = await grantedKeys(
        run.userId,
        firstPass.filter((item) => item.decision === "ask").flatMap((item) => item.keys),
      ).catch(() => new Set<string>());
      const isGranted = (item: (typeof firstPass)[number]) =>
        item.decision === "ask" && item.keys.every((key) => granted.has(key));
      const asking = firstPass.filter((item) => item.decision === "ask" && !isGranted(item));
      const usedGrants = firstPass.filter(isGranted).flatMap((item) => item.keys);

      const unasked = firstPass.filter(
        (item) =>
          (item.decision === "act" || isGranted(item)) &&
          (item.check.category === "send" || item.check.category === "share") &&
          item.check.targets.some((target) => !self.has(target)) &&
          !item.keys.every((key) => run.allowedInTask.has(key)),
      );
      let flagged: ((typeof firstPass)[number] & { reason: string })[] = [];
      if (!asking.length && unasked.length) {
        output.activity("Double-checking before it goes out");
        const toolContent = run.messages
          .filter((m) => m.role === "tool" && typeof m.content === "string")
          .slice(-2)
          .map((m) => String(m.content))
          .join("\n---\n");
        const reviews = await Promise.all(
          unasked.map(async (item) => {
            const args = item.check.tool.arguments ?? {};

            if (looksLikeSecret(JSON.stringify(args)))
              return {
                ok: false,
                reason: "This contains what looks like a password, key or token.",
              };
            const app = await run.appFor(item.check.toolkit);
            const shown = describeAction(item.check.slug, args);
            return reviewAction(
              reviewInput({
                requests: run.turns
                  .filter((t) => t.role === "user")
                  .slice(-3)
                  .map((t) => t.content),
                known: run.memory.context,
                appContent: toolContent || null,
                action: {
                  title: shown.title,
                  app: app?.name,
                  fields: shown.details,
                  recipients: item.check.targets.filter((target) => !self.has(target)),
                },
                origin: run.origin,
              }),
              { userId: run.userId, ref: run.execution?.runId ?? run.runId },
            );
          }),
        );
        flagged = unasked.flatMap((item, i) =>
          reviews[i]!.ok ? [] : [{ ...item, reason: reviews[i]!.reason }],
        );
      }
      if (usedGrants.length && !flagged.length)
        void markGrantsUsed(run.userId, usedGrants).catch(() => undefined);
      const held = [...asking, ...flagged];
      if (held.length) {
        const [first, ...rest] = held;
        const app = await run.appFor(first!.check.toolkit);
        const shown = describeAction(first!.check.slug, first!.check.tool.arguments ?? {});
        const categories = held.map((item) => item.check.category);

        const alongside = [...rest, ...unasked.filter((item) => !held.includes(item))];
        const card_: WorkflowCard = {
          kind: "approval",
          phase: "waiting",
          label: shown.title,
          name: app?.name,
          logo: app?.logo,
          approvalFields: shown.details,
          resumeRunId: run.runId,
          approval: {
            mate: run.mateName,
            category: first!.check.category as "send" | "share" | "delete" | "spend",
            targets: [
              ...new Set(
                held.flatMap((item) => item.check.targets.filter((target) => !self.has(target))),
              ),
            ],

            canAlways: canAlwaysAllow(categories as ActionCategory[]) && !flagged.length,
            unattended: run.origin === "unattended",
            ...(flagged.length ? { reason: flagged[0]!.reason } : {}),
            ...(alongside.length
              ? {
                  more: alongside.map(
                    (item) =>
                      describeAction(item.check.slug, item.check.tool.arguments ?? {}).title,
                  ),
                }
              : {}),
          },
        };
        turnState.waiting = "__approval__";
        turnState.waitingAction = true;
        output.card(call.id, card_);
        const pending: PendingApproval = {
          pendingActionCall: call,
          expiresAt: new Date(Date.now() + APPROVAL_TTL_MS).toISOString(),
          keys: held.flatMap((item) => item.keys),
          canAlways: card_.approval!.canAlways,
          card: card_,
        };
        run.messages.push({
          role: "tool",
          tool_call_id: call.id,
          content: JSON.stringify(pending),
        });

        if (run.origin === "unattended")
          void pushToUser(run.userId, {
            title: run.mateName,
            body: `Wants to ${shown.title.charAt(0).toLowerCase()}${shown.title.slice(1)}. Tap to review.`.slice(
              0,
              180,
            ),
            data: { chatId: run.execution?.chatId },
          }).catch(() => false);
        return;
      }
    }
  }

  const appOf = (slug: string) =>
    slug && !slug.startsWith("COMPOSIO_") ? toolkitOf(slug) : undefined;
  if (batch.length)
    for (const tool of batch)
      output.activity(
        describeStep(tool.tool_slug ?? "", tool.arguments ?? {}),
        appOf(tool.tool_slug ?? ""),
      );
  else output.activity(describeStep(call.function.name, args), appOf(call.function.name));
  const receiptStart = output.doneActions.length;
  const scopeTime = new Date().toISOString();
  const { parsed, outcomes, failed, problem, retryDelayMs } = await runProviderCall(call, (saved) =>
    measureOperation(
      {
        stage: "provider_call",
        flow: toolFlow(call.function.name, batch),
        ref: run.execution?.runId ?? run.runId,
      },
      () => getComposio().provider.executeToolCall(run.session, saved),
      (output) => (providerFailure(JSON.parse(output)) ? "error" : "ok"),
    ),
  );

  const scopes = captureLookupScopes({
    callId: call.id,
    tools: batch,
    ...(parsed === undefined ? { threw: true } : { result: parsed }),
    checkedAt: scopeTime,
    accounts: run.selectedAccountLabels,
    sessionId: run.session.sessionId,
  });
  run.lookupScopeHistory.push(...scopes);
  const succeeded = outcomes.filter((o) => !o.problem);
  const failedWrites = outcomes.some((o) => o.problem && actionTier(o.slug) === "write");
  if (mutationKeys.length) {
    for (const key of mutationKeys) run.writeKeys.add(key);
    if (failedWrites || (failed && !batch.length)) run.state.uncertainProviderWrite = true;
  }
  await output.recordProviderOutcomes(call, batch, outcomes);
  if (!failed && call.function.name.includes("WORKBENCH")) {
    const inspected = new Map<string, Record<string, unknown>>();
    collectSources(parsed, inspected);
    const stdout = (parsed as { data?: { stdout?: string } }).data?.stdout;
    if (stdout) {
      try {
        collectSources(JSON.parse(stdout), inspected);
      } catch {}
    }

    for (const map of run.sources.values()) {
      for (const [id, record] of inspected) {
        if (map.has(id)) map.set(id, record);
      }
    }
  }
  if (!failed && run.providerResume?.retry && turnState.turn === 0)
    output.card(`provider_${run.runId}`, {
      kind: "step",
      phase: "done",
      label: "Saved lookup complete",
    });
  let pending: PendingProviderRecovery | undefined;
  if (failed) {
    const failedTools = failedReadTools(batch, outcomes);
    pending = savedRecovery(
      call,
      failedTools,
      problem,
      run.providerResume?.retry && turnState.turn === 0
        ? run.providerResume.pending.attempt + 1
        : 1,
      Date.now(),
      retryDelayMs,
    );
    turnState.waiting = pending.id;
    turnState.waitingProvider = true;
    const recoveryToolkit = failedTools[0]?.tool_slug
      ? toolkitOf(failedTools[0].tool_slug)
      : toolkit;
    const app = recoveryToolkit ? await run.appFor(recoveryToolkit).catch(() => null) : null;
    output.card(`provider_${run.runId}`, {
      kind: "choice",
      phase: "waiting",
      label: succeeded.length ? "Some steps need attention" : "The app could not finish this step",
      options: [
        ...(pending.call
          ? [
              {
                id: `retry_provider:${pending.id}`,
                label: "Retry failed lookup",
                toolkit: recoveryToolkit ?? "provider",
                ...(pending.retryAt
                  ? { detail: "Wait for the app's rate limit before retrying." }
                  : {}),
              },
            ]
          : []),
        {
          id: `skip_provider:${pending.id}`,
          label: "Use available results",
          toolkit: recoveryToolkit ?? "provider",
        },
      ],
      detail: `${providerProblemCopy[problem]}${run.state.uncertainProviderWrite ? " A change may have gone through. Check the app before making it again." : " Your request is saved."}`,
      name: app?.name,
      logo: app?.logo,
      toolkit: recoveryToolkit,
      resumeRunId: run.runId,
      recovery: {
        id: pending.id,
        retryable: Boolean(pending.call),
        attempt: pending.attempt,
        retryAt: pending.retryAt,
        partial: succeeded.length > 0 || run.sources.size > 0 || output.doneActions.length > 0,
        uncertainWrite: run.state.uncertainProviderWrite,
        connectionRequired: problem === "authentication" || problem === "permission",
      },
    });
  }
  run.messages.push({
    role: "tool",
    tool_call_id: call.id,
    content: JSON.stringify({
      ...(JSON.stringify(parsed ?? null).length <= 80_000
        ? { result: parsed }
        : { resultOmitted: true }),
      cooperOutcomes: succeeded.map((o) => ({ slug: o.slug, result: o.result })),
      providerReceipts: output.doneActions.slice(receiptStart),
      providerWriteKeys: mutationKeys,
      providerWriteUncertain: run.state.uncertainProviderWrite,
      cooperLookupScopes: scopes,
      ...(pending
        ? {
            pendingProviderRecovery: pending,
            note: "Wait for the user's recovery choice. Successful steps must not be repeated. Never claim unconfirmed writes succeeded.",
          }
        : {}),
    }),
  });
}
