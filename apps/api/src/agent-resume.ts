import { accountLabelsFromHistory } from "./agent-accounts.js";
import { recoveryChoice, type PendingProviderRecovery } from "./provider-recovery.js";
import { lookupInstructions } from "./chat-instructions.js";
import { and, eq } from "drizzle-orm";
import { getDb } from "./db/client.js";
import { agentRuns } from "./db/schema.js";
import { browserInstructions, resumeBrowser } from "./browser.js";
import { getApp, getComposio, getIntegrationSession, type WorkflowCard } from "./integrations.js";
import { shoppingInstructions } from "./shopping.js";
import { scheduleContext } from "./scheduling.js";
import { planHash, toolkitOf } from "./plans.js";
import type {
  AgentRequest,
  ModelMessage,
  PendingApproval,
  PendingPlan,
  ToolCall,
} from "./agent-types.js";

export async function initializeAgentSession(
  input: AgentRequest & {
    session: Awaited<ReturnType<typeof getIntegrationSession>>;
    messages: ModelMessage[];
  },
) {
  let { session, messages } = input;
  const { userId, resumeRunId, choice, execution } = input;
  let runId: string;
  let providerResume: { pending: PendingProviderRecovery; retry: boolean } | undefined;
  let browserResume: { id: string; choice: string } | undefined;
  let planResume:
    | { pending: PendingPlan; approved: Set<string> | null; message: ModelMessage }
    | undefined;
  let approvalResume:
    | {
        call: ToolCall;
        choice: "approve" | "always" | "decline";
        message: ModelMessage;
        keys: string[];
        canAlways: boolean;
        card?: WorkflowCard;
      }
    | undefined;
  if (execution?.resumeCheckpoint) {
    const [checkpoint] = await getDb()
      .select()
      .from(agentRuns)
      .where(and(eq(agentRuns.id, execution.runId), eq(agentRuns.clerkUserId, userId)));
    if (!checkpoint || checkpoint.status !== "checkpointed")
      return Response.json(
        { error: "This task has no safe checkpoint to resume." },
        { status: 409 },
      );
    const [claimed] = await getDb()
      .update(agentRuns)
      .set({ status: "running", updatedAt: new Date() })
      .where(and(eq(agentRuns.id, checkpoint.id), eq(agentRuns.status, "checkpointed")))
      .returning({ id: agentRuns.id });
    if (!claimed)
      return Response.json({ error: "This task is already continuing." }, { status: 409 });
    session = await getComposio().use(checkpoint.sessionId);
    messages = checkpoint.messages as unknown as ModelMessage[];
    runId = checkpoint.id;
  } else if (resumeRunId) {
    const [run] = await getDb()
      .select()
      .from(agentRuns)
      .where(and(eq(agentRuns.id, resumeRunId), eq(agentRuns.clerkUserId, userId)));
    if (
      !run ||
      ![
        "waiting",
        "waiting_choice",
        "waiting_browser",
        "waiting_action",
        "waiting_provider",
      ].includes(run.status) ||
      !run.pendingToolkit
    )
      return Response.json({ error: "This task cannot be resumed." }, { status: 409 });
    session = await getComposio().use(run.sessionId);
    let resumeInstruction = "";

    const latestHeld =
      run.status === "waiting_action"
        ? ([...run.messages]
            .reverse()
            .find(
              (m) =>
                m.role === "tool" &&
                typeof m.content === "string" &&
                (m.content.includes('"pendingPlan"') || m.content.includes('"pendingActionCall"')),
            ) as unknown as ModelMessage | undefined)
        : undefined;
    const planMessage =
      typeof latestHeld?.content === "string" && latestHeld.content.includes('"pendingPlan"')
        ? latestHeld
        : undefined;
    if (run.status === "waiting_provider") {
      const held = [...run.messages]
        .reverse()
        .find(
          (m) =>
            m.role === "tool" &&
            typeof m.content === "string" &&
            m.content.includes('"pendingProviderRecovery"'),
        );
      let pending: PendingProviderRecovery | undefined;
      try {
        pending = JSON.parse(String(held?.content)).pendingProviderRecovery;
      } catch {}
      const selected = pending && recoveryChoice(pending, choice);
      if (!pending || pending.id !== run.pendingToolkit || !selected)
        return Response.json(
          {
            error:
              "This recovery choice expired or is not ready. Use the latest card, or ask again.",
          },
          { status: 409 },
        );
      if (selected === "retry" && pending.call?.function.name === "COMPOSIO_MULTI_EXECUTE_TOOL") {
        const tools = JSON.parse(pending.call.function.arguments).tools as { tool_slug: string }[];
        const apps = await Promise.all(
          [...new Set(tools.map((t) => toolkitOf(t.tool_slug)))].map((slug) =>
            getApp(session, slug),
          ),
        );
        if (apps.some((app) => !app?.connected && !app?.noAuth))
          return Response.json(
            { error: "Reconnect the app in Connections, then retry this saved lookup." },
            { status: 409 },
          );
      }
      providerResume = { pending, retry: selected === "retry" };
      resumeInstruction =
        selected === "retry"
          ? "Retry only the saved failed lookup. Successful steps are preserved. Do not repeat writes."
          : "The user chose to continue with confirmed results only. Explain what is missing. Do not call the failed app again, invent missing results, or perform further writes.";
    } else if (planMessage?.content) {
      const approval = /^approve:([A-Za-z0-9_,-]*)$/.exec(choice ?? "");
      if (choice !== "decline" && !approval)
        return Response.json({ error: "Approve or decline the plan." }, { status: 409 });
      const pending = JSON.parse(planMessage.content) as PendingPlan;
      if (new Date(pending.expiresAt).getTime() < Date.now())
        return Response.json(
          { error: "This plan has expired. Ask for it again to get a fresh one." },
          { status: 409 },
        );

      if (planHash(pending.pendingPlan) !== pending.hash)
        return Response.json(
          { error: "This plan changed. Ask for it again to get a fresh one." },
          { status: 409 },
        );
      const known = new Set(pending.pendingPlan.actions.map((a) => a.id));
      const approved = new Set((approval?.[1] ?? "").split(",").filter((id) => known.has(id)));
      planResume = { pending, approved: approved.size ? approved : null, message: planMessage };
      resumeInstruction = approved.size
        ? "The user approved the plan. The approved actions have already run; their results are in the tool history. Report them clearly with any links. Do not run any of them again."
        : "The user declined the plan. Nothing was changed. Ask what they would like instead only if it is useful.";
    } else if (run.status === "waiting_action") {
      if (!["approve", "always", "decline"].includes(choice ?? ""))
        return Response.json({ error: "Allow or decline the saved action." }, { status: 409 });
      const held = [...run.messages]
        .reverse()
        .find(
          (m) =>
            m.role === "tool" &&
            typeof m.content === "string" &&
            m.content.includes('"pendingActionCall"'),
        ) as unknown as ModelMessage | undefined;
      if (!held?.content)
        return Response.json({ error: "This approval has expired." }, { status: 409 });
      const pending = JSON.parse(held.content) as PendingApproval;
      if (new Date(pending.expiresAt).getTime() < Date.now())
        return Response.json(
          { error: "This request expired. Ask again and it will be checked fresh." },
          { status: 409 },
        );
      approvalResume = {
        call: pending.pendingActionCall,
        choice: choice as "approve" | "always" | "decline",
        message: held,
        keys: pending.keys ?? [],
        canAlways: pending.canAlways === true,
        card: pending.card,
      };
      resumeInstruction =
        choice === "decline"
          ? "The user chose not to allow the held action. Nothing was changed. Don't try it another way; say in one short sentence that you left it."
          : "The user allowed the held action. Its actual result is in the tool history. Do not repeat it; report what happened.";
    } else if (run.status === "waiting_browser") {
      if (!["continue", "approve", "decline", "alternative"].includes(choice ?? ""))
        return Response.json({ error: "Choose how to continue the browser." }, { status: 409 });
      browserResume = { id: run.pendingToolkit, choice: choice! };
    } else if (run.status === "waiting_choice") {
      const pending = [...run.messages]
        .reverse()
        .find(
          (m) =>
            m.role === "tool" &&
            typeof m.content === "string" &&
            m.content.includes('"pendingChoice"'),
        );
      const options = pending
        ? (JSON.parse(String(pending.content)).pendingChoice as NonNullable<
            WorkflowCard["options"]
          >)
        : [];
      const selected = options.find((option) => option.id === choice);
      if (!selected)
        return Response.json(
          { error: "Choose one of the offered apps or accounts." },
          { status: 409 },
        );
      if (selected.accountId) {
        const owned = await getComposio().connectedAccounts.list({
          userIds: [userId],
          toolkitSlugs: [selected.toolkit],
          statuses: ["ACTIVE"],
        });
        if (!owned.items.some((account) => account.id === selected.accountId))
          return Response.json(
            {
              error: "This account is no longer connected. Please reconnect it.",
            },
            { status: 409 },
          );
        const previous = run.messages
          .flatMap((m) => {
            try {
              return m.role === "system"
                ? [JSON.parse(String(m.content)).cooperAccounts ?? {}]
                : [];
            } catch {
              return [];
            }
          })
          .reduce((all, item) => ({ ...all, ...item }), {});
        const pinned = { ...previous, [selected.toolkit]: selected.accountId };
        session = await getComposio().create(userId, {
          manageConnections: false,
          connectedAccounts: pinned,
        });
        run.messages.push({
          role: "system",
          content: JSON.stringify({
            cooperAccounts: pinned,
            cooperAccountLabels: {
              ...accountLabelsFromHistory(run.messages),
              [selected.toolkit]:
                owned.items.find((account) => account.id === selected.accountId)?.alias ??
                "Selected connected account",
            },
          }),
        });
      }
      resumeInstruction = `The user selected ${selected.label} (${selected.toolkit}). Use that app/account for the original request. Do not ask them to repeat the task.`;
      if (pending)
        pending.content = JSON.stringify({
          selected: selected.label,
          toolkit: selected.toolkit,
        });
    } else {
      const apps = await Promise.all(
        run.pendingToolkit.split(",").map((slug) => getApp(session, slug)),
      );
      const missing = apps.filter((app) => !app?.connected && !app?.noAuth);
      if (missing.length)
        return Response.json(
          {
            error: `Connect ${missing.map((app) => app?.name ?? "the app").join(" and ")} before continuing.`,
          },
          { status: 409 },
        );
      resumeInstruction = `${apps.map((app) => app!.name).join(" and ")} ${apps.length > 1 ? "are" : "is"} now connected. Continue the original request from the saved tool results.`;
    }
    const claimed = await getDb()
      .update(agentRuns)
      .set({
        status: "running",
        sessionId: session.sessionId,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(agentRuns.id, run.id),
          eq(agentRuns.clerkUserId, userId),
          eq(agentRuns.status, run.status),
          ...(run.status === "waiting_provider"
            ? [eq(agentRuns.pendingToolkit, run.pendingToolkit)]
            : []),
        ),
      )
      .returning({ id: agentRuns.id });
    if (!claimed.length)
      return Response.json({ error: "This task is already continuing." }, { status: 409 });
    if (browserResume) {
      try {
        resumeInstruction = `Browser session ${browserResume.id}: ${await resumeBrowser(browserResume.id, userId, browserResume.choice)}`;
      } catch (error) {
        await getDb()
          .update(agentRuns)
          .set({ status: "failed", updatedAt: new Date() })
          .where(eq(agentRuns.id, run.id));
        return Response.json(
          {
            error: {
              message:
                error instanceof Error
                  ? error.message
                  : "The browser could not continue. Start a new request.",
            },
          },
          { status: 409 },
        );
      }
    }

    messages = run.messages as unknown as ModelMessage[];
    messages.push({
      role: "system",
      content: `${resumeInstruction} Do not repeat completed actions. ${lookupInstructions} ${browserInstructions} ${shoppingInstructions} ${scheduleContext(execution?.timezone)}`,
    });
    runId = run.id;
  } else {
    const [run] = await getDb()
      .insert(agentRuns)
      .values({
        ...(execution ? { id: execution.runId } : {}),
        clerkUserId: userId,
        sessionId: session.sessionId,
        status: "running",
        messages: messages as unknown as Record<string, unknown>[],
      })
      .returning({ id: agentRuns.id });
    runId = run!.id;
  }

  return { session, messages, runId, providerResume, planResume, approvalResume };
}
