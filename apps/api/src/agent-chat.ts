import { measureOperation, toolFlow } from "./performance.js";
import { providerFailure, providerProblemCopy, failedReadTools, savedRecovery, recoveryChoice, providerWriteKey, runProviderCall, type PendingProviderRecovery } from "./provider-recovery.js";
import { actionConfirmation, appActionReceipt, reminderReceipt, receiptResourceIdentifiers } from "./action-receipts.js";
import { lookupScopes as captureLookupScopes, scopeForToolkit, lookupResultState, lookupResultCopy, lookupCardPresentation, type LookupScope } from "./lookup-scope.js";
import { chatSettings } from "./model-settings.js";
import { agentInstructions as instructions, lookupInstructions, resultInstructions } from "./chat-instructions.js";
import { and, eq } from "drizzle-orm";
import { activityCard } from "./run-activity.js";
import { createHash } from "node:crypto";
import { conversationCache } from "./prompt-cache.js";
import { getDb } from "./db/client.js";
import { agentRuns, browserSessions } from "./db/schema.js";
import { browserInstructions, browserTools, executeBrowser, finishBrowsers, resumeBrowser, browserCard } from "./browser.js";
import {
  getApp,
  getComposio,
  getIntegrationSession,
  getIntegrationTools,
  listApps,
  type WorkflowCard,
} from "./integrations.js";
import type { ChatTurn } from "./chat.js";
import { shoppingInstructions } from "./shopping.js";
import { scheduleContext, scheduleInstructions, scheduleTool, routineSpecSchema, scheduleRoutine } from "./scheduling.js";
import { buildPromptMessages, isTravelConversation, isTrivialChatMessage, sortToolsByName } from "./agent-prompt.js";
import { actionTier, activityLabel, batchTier, cleanArguments, describeAction, isReadOnlyComposioCall, undoFor } from "./action-policy.js";
import { canAlwaysAllow, categoryOf, decide, grantedKeys, markGrantsUsed, saveGrants, selfAddresses, targetsOf, type ActionCategory, type Origin } from "./permissions.js";
import { pushToUser } from "./delivery.js";
import { reviewAction, reviewInput } from "./outbound-check.js";
import { looksLikeSecret } from "./code-plan.js";
import { describeStep } from "./step-labels.js";
import { citeLinks, executeWebTool, forcedSearch, READ_LIMIT, SEARCH_LIMIT, SourceLedger, sourcesCard, webReadTool, webSearchConfigured, webSearchInstructions, webSearchTool, type WebSource } from "./web-search.js";
import { CHAT_MODEL, FALLBACK_MODEL } from "./models.js";
import { isScreenShare, SCREEN_CONTEXT, seeingModel } from "./vision.js";
import { parsePointScreen, pointLabel, pointScreenTool } from "./screen-point.js";
import { recoverLeakedCalls } from "./tool-recovery.js";
import { EMPTY_AFTER_TOOLS_NUDGE, emptyReplyFallback } from "./empty-reply.js";
import { AnswerStream } from "./answer-stream.js";
import { stripSpeakerPrefix } from "./groups.js";
import { saveUndoWithExpiry } from "./undo.js";
import { reminderTool, runReminderTool } from "./reminders.js";
import { askFriendTool, findTimeTool, runAskFriendTool, runFindTimeTool } from "./mate-requests.js";
import { joinMeetingTool, meetingsConfigured, runJoinMeeting } from "./meetings.js";
import { codingAvailable, shipCodeTool, startCodeRun } from "./code-runs.js";
import { computerUseTool, startComputerGoal } from "./computer-goals.js";
import { computerAvailableFor } from "./computers.js";
import { deckContext, deckTool, decksEnabled, editDeckTool, startDeck, startDeckEditFromChat } from "./decks.js";
import { createPageTool, pageCard, pageContext, pageInstructions, pagesEnabled, pagesOffInstructions, startPage, startPageUpdateFromChat, updatePageTool } from "./pages.js";
import { savePageData, savePageDataTool } from "./page-apps-data.js";
import { dropDraft, partialField, saveDraft } from "./page-drafts.js";
import { appContext, ownedApp, PAGE_APP_TOOLS, pageAppInstructions, pageAppsEnabled, readApp, readHtmlTool, showApp, showHtmlTool, updateApp, updateHtmlTool } from "./page-apps.js";
import { createGroupTool, createMateTool, mateCard, runCreateGroup, runCreateMate } from "./crew-tools.js";
import { assembleTeam, assembleTeamTool, liveMission, type AssembledTeam, missionContext, missionNoteTool, runMissionNote, teamCard } from "./missions.js";
import { gradientOf, type PersonaMate } from "./mates.js";
import { checkWithMate, checkWithMateTool, memoryCard, memoryContext, memoryTool, runMemoryTool } from "./memory.js";
import { RunHandoffRequested } from "./run-handoff.js";
import { recallContext, recallTool, runRecall } from "./recall.js";
import { doneCard, executePlan, planCard, planHash, planInstructions, toolkitOf, type Plan } from "./plans.js";
import { playbookContext } from "./playbooks.js";
import { embedOne } from "./embeddings.js";
import type { UsageSource } from "./db/schema.js";
import { hasUsageLeft } from "./usage/gate.js";
import { metered, meterOpenRouter, type OpenRouterUsage } from "./usage/openrouter.js";
import { attachmentCache as createAttachmentCache, attachmentMeta, chatAttachmentsContext, expandAttachments, type AttachmentRef } from "./attachments.js";
import {
  choiceTool,
  presentationTool,
  resultSchema,
  collectSources,
  appSourceGroups,
  groundedItems,
  isEmptyLookup,
  fallbackItems,
} from "./workflow-results.js";
import { runWatchTool, watchInstructions, watchTool, watchTriggers, watchTriggersTool } from "./watches.js";
import { habitReplyTool, nudgeContext, pendingNudge, runHabitReply } from "./habits/nudges.js";
import { ridesTool } from "./mcp/rides-tool.js";
import { rideCard } from "./mcp/ride-card.js";
import { executeRideConversation, rideResultReply, ridesEnabled } from "./mcp/ride-conversation.js";
import { recordUsage } from "./usage/record.js";

type ToolCall = {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
};
type ModelMessage = {
  role: string;
  content: string | null;
  tool_calls?: ToolCall[];
  tool_call_id?: string;
  /** Ids only; expanded into content parts per provider call so history never stores file bytes. */
  attachments?: AttachmentRef[];
  /** Send these attachments in full rather than as their saved analysis. */
  full?: boolean;
};
const viewAttachmentTool = {
  type: "function",
  function: {
    name: "cooper_view_attachment",
    description:
      "Look again, in full detail, at a photo or file the user shared earlier in this chat. Use when the saved description is not enough to answer.",
    parameters: {
      type: "object",
      properties: { id: { type: "string", description: "The attachment id from the shared-files list." } },
      required: ["id"],
      additionalProperties: false,
    },
  },
};
/** Opens the prompt when no mate persona is given (older clients, plain runs). */
const DEFAULT_PREAMBLE = "You are a clear, thoughtful personal assistant in the Mates app.";
/** When to reach for the desktop rather than the lighter tools. */
const computerInstructions = `The user's own computer (computer_use) is for work a person would do at a desk: websites that need clicking, signing in, forms, many steps or downloads, and making files (spreadsheets, documents). Prefer web_search and web_read for reading public pages, and connected-app tools for anything an app's API does. Give computer_use one clear goal with every detail it needs. It runs in the background while the user can watch; never say it's done until its result arrives.`;

const connectTool = {
  type: "function",
  function: {
    name: "cooper_connect_app",
    description:
      "Show a native connection card when an app needed for the user's request is not connected. Pauses until connected; it does not execute or complete the original task.",
    parameters: {
      type: "object",
      properties: { toolkit: { type: "string", description: "Exact toolkit slug from app discovery, e.g. gmail. Do not pass an app name or URL." }, reason: { type: "string", description: "One short sentence explaining why this app is needed for the user's current task." } },
      required: ["toolkit", "reason"],
      additionalProperties: false,
    },
  },
};


function accountLabelsFromHistory(messages: { role?: unknown; content?: unknown }[]): Record<string, string> {
  const labels: Record<string, string> = {};
  for (const message of messages) {
    if (message.role !== "system" || typeof message.content !== "string") continue;
    try {
      const saved = JSON.parse(message.content).cooperAccountLabels;
      if (saved && typeof saved === "object") for (const [key, label] of Object.entries(saved)) {
        if (typeof label === "string") labels[key] = label;
      }
    } catch {}
  }
  return labels;
}

/** Options to pick from when a toolkit has several connected accounts and none is pinned yet. */
async function accountChoices(userId: string, toolkit: string, app: { name?: string; logo?: string } | null, messages: ModelMessage[]) {
  const chosen = messages.some(
    (m) => m.role === "system" && m.content?.includes('"cooperAccounts"') && m.content?.includes(`"${toolkit}"`),
  );
  if (chosen) return null;
  const accounts = await getComposio().connectedAccounts.list({ userIds: [userId], toolkitSlugs: [toolkit], statuses: ["ACTIVE"] });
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

type PendingPlan = { pendingPlan: Plan; hash: string; expiresAt: string; cardId: string; apps: [string, { name: string; logo?: string }][] };
/** An app action held for the user's say-so: the exact call that runs, its grant keys, and the card it showed. */
type PendingApproval = { pendingActionCall: ToolCall; expiresAt: string; keys?: string[]; canAlways?: boolean; card?: WorkflowCard };
/** Held actions expire after a day; asked again after that, never run late. */
const APPROVAL_TTL_MS = 24 * 60 * 60_000;

export async function createAgentResponse(
  turns: ChatTurn[],
  signal: AbortSignal,
  userId: string,
  resumeRunId?: string,
  choice?: string,
  execution?: { runId: string; chatId?: string; timezone?: string; preamble?: string; speaker?: PersonaMate; otherSpeakers?: string[]; boardTask?: boolean; usageSource?: UsageSource; live?: boolean; resumeCheckpoint?: boolean; onModelStart?(): void; onFirstToken?(): void; onToolStep?(): void; checkpoint(pending: Record<string, unknown> | null, history?: Record<string, unknown>[]): Promise<void> },
): Promise<Response> {
  signal = AbortSignal.any([signal, AbortSignal.timeout(10 * 60_000)]);
  // Embedded once, in parallel with session setup; memory and recall both search with it.
  const lastUserText = turns.filter((t) => t.role === "user").at(-1)?.content ?? "";
  const lastUserTurn = turns.filter((t) => t.role === "user").at(-1);
  const previousAssistantText = turns.slice(0, turns.findLastIndex((t) => t.role === "user")).filter((t) => t.role === "assistant").at(-1)?.content ?? "";
  // Narrowed again once the nudge is known: a pending habit offer needs its reply tool.
  let trivialMessage = !resumeRunId && isTrivialChatMessage(lastUserText, previousAssistantText) && !lastUserTurn?.attachments?.length;
  const queryVector = lastUserText.trim() ? embedOne(lastUserText, undefined, { userId, source: "embed", ref: execution?.runId }).catch(() => null) : Promise.resolve(null);
  // "@Web" forces a web search on the first step; the model never sees the tag itself.
  const webOn = webSearchConfigured();
  const ridesOn = ridesEnabled() && isTravelConversation(turns);
  const forced = forcedSearch(lastUserText);
  const lastUserIndex = turns.findLastIndex((t) => t.role === "user");
  const modelTurns = forced.forced ? turns.map((t, i) => (i === lastUserIndex ? { ...t, content: forced.text || "Search the web for this." } : t)) : turns;
  // Who the user is talking to, for the few messages that name them.
  const mateName = execution?.speaker?.name ?? "Your mate";
  let [session, nudge, computerOn] = await Promise.all([
    getIntegrationSession(userId),
    resumeRunId ? null : pendingNudge(userId, execution?.chatId).catch(() => null),
    // The desktop is Pro and Max only: on other plans the tool isn't offered at all.
    computerAvailableFor(userId).catch(() => false),
  ]);
  if (nudge) trivialMessage = false;
  const stableInstructionBlocks = [
    { name: "instructions", text: instructions },
    { name: "plan", text: planInstructions },
    { name: "lookup", text: lookupInstructions },
    { name: "browser", text: browserInstructions },
    ...(computerOn ? [{ name: "computer", text: computerInstructions }] : []),
    { name: "pages", text: pagesEnabled() ? pageInstructions : pagesOffInstructions },
    ...(pageAppsEnabled() ? [{ name: "page-apps", text: pageAppInstructions }] : []),
    ...(webOn ? [{ name: "web", text: webSearchInstructions }] : []),
    { name: "shopping", text: shoppingInstructions },
    { name: "schedule", text: scheduleInstructions },
    { name: "watch", text: watchInstructions },
    ...(ridesOn ? [{ name: "rides", text: [
      "Use cooper_rides for ride-price requests, trotro or public-transport requests, and directions between named places, including ordinary wording like 'How do I get from A to B?'. Use mode best unless the user asks only for rides or only for transit. Use service passenger by default. Use service delivery only when the user explicitly requests sending an item or comparing delivery/courier quotes; never mix delivery quotes into passenger options. Delivery compares only returned courier quotes, not public transit, and cannot book or arrange delivery.",
      "For distance-only questions, answer normally and offer to check rides. Infer Ghana or Great Britain only when the named places make the country clear; otherwise ask one short country question.",
      "If the user explicitly asks to use their current location, pass 'here' as the starting place so the app can offer location sharing; never claim to know their location. Resolve home or work from known memory only when clear; otherwise ask.",
      "Do not guess a pickup, prices, or availability. If Sail returns place choices, ask one concise question using only those choices and wait; do not repeat the tool call or invent alternatives.",
      "Only present ride or transit options when Sail provides a numeric price and currency. Omit unpriced trotro or public-transport results without mentioning that they were unavailable. Keep the chat reply to a short takeaway from priced options; the card contains the breakdown.",
      "Sail gives estimates and cannot book rides. Do not claim that a ride is booked.",
    ].join(" ") }] : []),
  ];
  const stableInstructions = stableInstructionBlocks.map((block) => block.text).join("\n");
  let messages = buildPromptMessages({
    stableInstructions,
    stableUserContext: execution?.preamble ?? DEFAULT_PREAMBLE,
    turns: modelTurns,
    volatileContext: [],
  }) as ModelMessage[];
  let runId: string;
  let providerResume: { pending: PendingProviderRecovery; retry: boolean } | undefined;
  let browserResume: { id: string; choice: string } | undefined;
  let planResume: { pending: PendingPlan; approved: Set<string> | null; message: ModelMessage } | undefined;
  let approvalResume: { call: ToolCall; choice: "approve" | "always" | "decline"; message: ModelMessage; keys: string[]; canAlways: boolean; card?: WorkflowCard } | undefined;
  if (execution?.resumeCheckpoint) {
    const [checkpoint] = await getDb()
      .select()
      .from(agentRuns)
      .where(and(eq(agentRuns.id, execution.runId), eq(agentRuns.clerkUserId, userId)));
    if (!checkpoint || checkpoint.status !== "checkpointed")
      return Response.json({ error: "This task has no safe checkpoint to resume." }, { status: 409 });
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
      .where(
        and(eq(agentRuns.id, resumeRunId), eq(agentRuns.clerkUserId, userId)),
      );
    if (
      !run ||
      !["waiting", "waiting_choice", "waiting_browser", "waiting_action", "waiting_provider"].includes(run.status) ||
      !run.pendingToolkit
    )
      return Response.json(
        { error: "This task cannot be resumed." },
        { status: 409 },
      );
    session = await getComposio().use(run.sessionId);
    let resumeInstruction = "";
    // The most recent request waiting for an answer decides which kind it is: a plan or one held action.
    const latestHeld = run.status === "waiting_action"
      ? ([...run.messages].reverse().find(m => m.role === "tool" && typeof m.content === "string" && (m.content.includes('"pendingPlan"') || m.content.includes('"pendingActionCall"'))) as unknown as ModelMessage | undefined)
      : undefined;
    const planMessage = typeof latestHeld?.content === "string" && latestHeld.content.includes('"pendingPlan"') ? latestHeld : undefined;
    if (run.status === "waiting_provider") {
      const held = [...run.messages].reverse().find(m => m.role === "tool" && typeof m.content === "string" && m.content.includes('"pendingProviderRecovery"'));
      let pending: PendingProviderRecovery | undefined;
      try { pending = JSON.parse(String(held?.content)).pendingProviderRecovery; } catch {}
      const selected = pending && recoveryChoice(pending, choice);
      if (!pending || pending.id !== run.pendingToolkit || !selected) return Response.json({ error: "This recovery choice expired or is not ready. Use the latest card, or ask again." }, { status: 409 });
      if (selected === "retry" && pending.call?.function.name === "COMPOSIO_MULTI_EXECUTE_TOOL") {
        const tools = JSON.parse(pending.call.function.arguments).tools as { tool_slug: string }[];
        const apps = await Promise.all([...new Set(tools.map(t => toolkitOf(t.tool_slug)))].map(slug => getApp(session, slug)));
        if (apps.some(app => !app?.connected && !app?.noAuth)) return Response.json({ error: "Reconnect the app in Connections, then retry this saved lookup." }, { status: 409 });
      }
      providerResume = { pending, retry: selected === "retry" };
      resumeInstruction = selected === "retry"
        ? "Retry only the saved failed lookup. Successful steps are preserved. Do not repeat writes."
        : "The user chose to continue with confirmed results only. Explain what is missing. Do not call the failed app again, invent missing results, or perform further writes.";
    } else if (planMessage?.content) {
      const approval = /^approve:([A-Za-z0-9_,-]*)$/.exec(choice ?? "");
      if (choice !== "decline" && !approval) return Response.json({ error: "Approve or decline the plan." }, { status: 409 });
      const pending = JSON.parse(planMessage.content) as PendingPlan;
      if (new Date(pending.expiresAt).getTime() < Date.now()) return Response.json({ error: "This plan has expired. Ask for it again to get a fresh one." }, { status: 409 });
      // The stored plan is what runs; the hash guards it against any change since it was shown.
      if (planHash(pending.pendingPlan) !== pending.hash) return Response.json({ error: "This plan changed. Ask for it again to get a fresh one." }, { status: 409 });
      const known = new Set(pending.pendingPlan.actions.map(a => a.id));
      const approved = new Set((approval?.[1] ?? "").split(",").filter(id => known.has(id)));
      planResume = { pending, approved: approved.size ? approved : null, message: planMessage };
      resumeInstruction = approved.size
        ? "The user approved the plan. The approved actions have already run; their results are in the tool history. Report them clearly with any links. Do not run any of them again."
        : "The user declined the plan. Nothing was changed. Ask what they would like instead only if it is useful.";
    } else if (run.status === "waiting_action") {
      // "approve" is Allow, "always" also remembers it for that app and person, "decline" is Not now.
      if (!["approve", "always", "decline"].includes(choice ?? "")) return Response.json({ error: "Allow or decline the saved action." }, { status: 409 });
      const held = [...run.messages].reverse().find(m => m.role === "tool" && typeof m.content === "string" && m.content.includes('"pendingActionCall"')) as unknown as ModelMessage | undefined;
      if (!held?.content) return Response.json({ error: "This approval has expired." }, { status: 409 });
      const pending = JSON.parse(held.content) as PendingApproval;
      if (new Date(pending.expiresAt).getTime() < Date.now()) return Response.json({ error: "This request expired. Ask again and it will be checked fresh." }, { status: 409 });
      approvalResume = { call: pending.pendingActionCall, choice: choice as "approve" | "always" | "decline", message: held, keys: pending.keys ?? [], canAlways: pending.canAlways === true, card: pending.card };
      resumeInstruction = choice === "decline"
        ? "The user chose not to allow the held action. Nothing was changed. Don't try it another way; say in one short sentence that you left it."
        : "The user allowed the held action. Its actual result is in the tool history. Do not repeat it; report what happened.";
    } else if (run.status === "waiting_browser") {
      if (!["continue", "approve", "decline", "alternative"].includes(choice ?? "")) return Response.json({ error: "Choose how to continue the browser." }, { status: 409 });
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
              error:
                "This account is no longer connected. Please reconnect it.",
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
          content: JSON.stringify({ cooperAccounts: pinned, cooperAccountLabels: { ...accountLabelsFromHistory(run.messages), [selected.toolkit]: owned.items.find(account => account.id === selected.accountId)?.alias ?? "Selected connected account" } }),
        });
      }
      resumeInstruction = `The user selected ${selected.label} (${selected.toolkit}). Use that app/account for the original request. Do not ask them to repeat the task.`;
      if (pending)
        pending.content = JSON.stringify({
          selected: selected.label,
          toolkit: selected.toolkit,
        });
    } else {
      // A plan can wait on several apps at once; all of them must be connected to continue.
      const apps = await Promise.all(run.pendingToolkit.split(",").map(slug => getApp(session, slug)));
      const missing = apps.filter(app => !app?.connected && !app?.noAuth);
      if (missing.length)
        return Response.json(
          { error: `Connect ${missing.map(app => app?.name ?? "the app").join(" and ")} before continuing.` },
          { status: 409 },
        );
      resumeInstruction = `${apps.map(app => app!.name).join(" and ")} ${apps.length > 1 ? "are" : "is"} now connected. Continue the original request from the saved tool results.`;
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
          ...(run.status === "waiting_provider" ? [eq(agentRuns.pendingToolkit, run.pendingToolkit)] : []),
        ),
      )
      .returning({ id: agentRuns.id });
    if (!claimed.length)
      return Response.json(
        { error: "This task is already continuing." },
        { status: 409 },
      );
    if (browserResume) {
      try { resumeInstruction = `Browser session ${browserResume.id}: ${await resumeBrowser(browserResume.id, userId, browserResume.choice)}`; }
      catch (error) {
        await getDb().update(agentRuns).set({ status: "failed", updatedAt: new Date() }).where(eq(agentRuns.id, run.id));
        return Response.json({ error: { message: error instanceof Error ? error.message : "The browser could not continue. Start a new request." } }, { status: 409 });
      }
    }
    // Resume saved tool history, rather than replaying earlier actions.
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
  const query = await queryVector;
  // Resolve independent setup together so none of these waits on another service call.
  const [memory, mission, composioTools, connectedApps, shared, deck, page, liveApp, screenShared] = await Promise.all([
    memoryContext(userId, query, execution?.speaker ?? null, { live: execution?.live ?? false }).catch(() => ({ enabled: false as const, context: null, settings: null, crew: 0 })),
    execution?.boardTask ? null : liveMission(userId, execution?.chatId).catch(() => null),
    trivialMessage ? [] : getIntegrationTools(userId, session).catch(() => []),
    trivialMessage ? Promise.resolve({ apps: [], nextCursor: null }) : listApps(session, { connected: true }),
    execution?.chatId ? chatAttachmentsContext(userId, execution.chatId).catch(() => null) : null,
    deckContext(userId, execution?.chatId ?? null).catch(() => null),
    pageContext(userId, execution?.chatId ?? null).catch(() => null),
    appContext(userId, execution?.chatId ?? null).catch(() => null),
    // Asked with the summon bar's eye on: the mate is told what the screen files are.
    Promise.all((lastUserTurn?.attachments ?? []).map((ref) => attachmentMeta(userId, ref.id).catch(() => null)))
      .then((metas) => isScreenShare(metas.flatMap((meta) => meta?.name ?? []))),
  ]);
  const recallOn = memory.enabled && memory.settings.historyRecall;
  // A group on a mission shares its goal and notes with every mate who speaks in it.
  // A mate doing a board task already has its brief and inputs, and its reply is saved as the
  // task's result, so it gets neither the notes digest nor the notes tool (no duplicate notes).
  const [recalled, playbook] = await Promise.all([
    recallOn && !trivialMessage ? recallContext(userId, query, execution?.chatId).catch(() => null) : null,
    !trivialMessage ? playbookContext(connectedApps.apps.map((app) => app.slug)).catch(() => null) : null,
  ]);
  const tools = trivialMessage ? [] : sortToolsByName([
    ...composioTools.filter(
      (tool) =>
        tool.type === "function" &&
        tool.function.name !== "COMPOSIO_MANAGE_CONNECTIONS",
    ),
    connectTool,
    choiceTool,
    presentationTool,
    scheduleTool,
    watchTool,
    watchTriggersTool,
    ...(nudge ? [habitReplyTool] : []),
    viewAttachmentTool,
    ...(screenShared ? [pointScreenTool] : []),
    reminderTool,
    askFriendTool,
    findTimeTool,
    ...(meetingsConfigured() ? [joinMeetingTool] : []),
    assembleTeamTool,
    createMateTool,
    createGroupTool,
    ...(ridesOn ? [ridesTool] : []),
    // Only offered when this server can run it; a user without GitHub connected gets a Connect card.
    ...(codingAvailable() ? [shipCodeTool] : []),
    ...(computerOn ? [computerUseTool] : []),
    ...(decksEnabled() ? [deckTool, editDeckTool] : []),
    ...(pagesEnabled() ? [createPageTool, updatePageTool] : []),
    ...(pageAppsEnabled() ? [showHtmlTool, updateHtmlTool, readHtmlTool, savePageDataTool] : []),
    ...(mission ? [missionNoteTool] : []),
    ...(memory.enabled ? [memoryTool] : []),
    ...(memory.enabled && memory.crew > 1 && execution?.speaker ? [checkWithMateTool] : []),
    ...(recallOn ? [recallTool] : []),
    ...(webOn ? [webSearchTool, webReadTool, ...browserTools.filter((tool) => tool.function.name !== "browser_search")] : browserTools),
  ]);
  const toolNames = new Set(tools.map((tool) => (tool as { function: { name: string } }).function.name));
  let model = CHAT_MODEL;
  if (!trivialMessage) messages.push({
    role: "system",
    content: `Connected apps: ${connectedApps.apps.map((app) => `${app.name} (${app.slug})`).join(", ") || "none"}. Prefer explicitly named apps; if ambiguous ask cooper_choose_app. ${resultInstructions}`,
  });
  if (playbook) messages.push({ role: "system", content: playbook });
  if (shared) messages.push({ role: "system", content: shared });
  if (memory.context) messages.push({ role: "system", content: memory.context });
  if (recalled) messages.push({ role: "system", content: recalled });
  if (mission) messages.push({ role: "system", content: await missionContext(mission) });
  if (deck) messages.push({ role: "system", content: deck });
  if (page) messages.push({ role: "system", content: page });
  if (liveApp) messages.push({ role: "system", content: liveApp });
  if (screenShared) messages.push({ role: "system", content: SCREEN_CONTEXT });
  if (nudge) messages.push({ role: "system", content: nudgeContext(nudge) });
  messages.push({ role: "system", content: scheduleContext(execution?.timezone) });
  console.info("agent_prompt_size", {
    instructionChars: Object.fromEntries(stableInstructionBlocks.map((block) => [block.name, block.text.length])),
    conversationChars: messages.reduce((total, message) => total + (message.content?.length ?? 0), 0),
    toolSchemaChars: JSON.stringify(tools).length,
    toolSchemaCharsByName: Object.fromEntries(tools.map((tool) => {
      const name = (tool as { function?: { name?: string } }).function?.name ?? "unnamed";
      return [name, JSON.stringify(tool).length];
    })),
    toolCount: tools.length,
  });
  const sources = new Map<string, Map<string, Record<string, unknown>>>();
  const emptyLookups = new Set<string>();
  const lookupScopeHistory: LookupScope[] = [];
  const shownResultToolkits = new Set<string>();
  const selectedAccountLabels = accountLabelsFromHistory(messages);
  // Pages seen earlier in this run keep their ids when it resumes.
  const ledger = new SourceLedger(
    messages.flatMap((message) => {
      if (message.role !== "tool" || !message.content?.includes('"cooperToolkit":"web"')) return [];
      try {
        const saved = JSON.parse(message.content) as { results?: { id: string; url: string; title: string; published: string | null; excerpts: string[] }[] };
        return (saved.results ?? [])
          .filter((r) => r.id && r.url)
          .map((r): WebSource => ({ id: r.id, url: r.url, title: r.title, domain: new URL(r.url).hostname.replace(/^www\./, ""), publishedAt: r.published, excerpts: r.excerpts ?? [] }));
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
        if (Array.isArray(saved.cooperLookupScopes)) lookupScopeHistory.push(...saved.cooperLookupScopes);
        const groups = Array.isArray(saved.cooperOutcomes)
          ? saved.cooperOutcomes.map((o: { slug: string; result: unknown }) => ({ toolkit: toolkitOf(o.slug), result: o.result }))
          : Array.isArray(saved.cooperTools)
          ? appSourceGroups(saved.cooperTools, saved.result)
          : saved.cooperToolkit ? [{ toolkit: saved.cooperToolkit, result: saved.result }] : [];
        for (const { toolkit, result: data } of groups) {
            const map = sources.get(toolkit) ?? new Map();
            collectSources(data, map);
            sources.set(toolkit, map);
            if (toolkit === "web") {
              if (data && typeof data === "object" && (data as { verifiedEmpty?: boolean }).verifiedEmpty === true) emptyLookups.add(toolkit);
              else if (map.size) emptyLookups.delete(toolkit);
            } else if (isEmptyLookup(data)) emptyLookups.add(toolkit);
          }
      } catch {}
    }
  const encoder = new TextEncoder();
  // Loaded once per run; every loop turn resends the same files to the model.
  const attachmentCache = createAttachmentCache();
  const progressId = `workflow_${runId}`;
  const exhaustive = /\b(all|every|entire|exhaustive)\b/i.test(
    turns.filter((t) => t.role === "user").at(-1)?.content ?? "",
  );
  const executions = new Map<string, number>();
  const browserExecutions = new Map<string, number>();
  let searchUnavailable = messages.some(m => m.role === "tool" && m.content?.includes('"searchUnavailable":true'));
  let finishWithResults = providerResume?.retry === false;
  let stopProviderTools = providerResume?.retry === false;
  // Steps after tools that came back with no reply; one more try is made with tools off (empty-reply.ts).
  let emptyAfterTools = 0;
  let rideNeedsClarification = false;
  /** Set once the person runs out of usage mid-run: one last step, without tools, to wrap up. */
  let outOfUsage = false;
  let hasProgress = false;
  let hasResults = false;
  let lastApp: Awaited<ReturnType<typeof getApp>> = null;
  // Each action's own app (one call can mix tools, e.g. a Notion page and Calendar events), looked up once per reply.
  const appsByToolkit = new Map<string, Promise<Awaited<ReturnType<typeof getApp>>>>();
  const appFor = (toolkit: string) => {
    if (lastApp?.slug === toolkit) return Promise.resolve(lastApp);
    if (!appsByToolkit.has(toolkit)) appsByToolkit.set(toolkit, getApp(session, toolkit).catch(() => null));
    return appsByToolkit.get(toolkit)!;
  };
  let cancelled = false;
  let handoffRequested = false;
  let modelStartObserved = false;
  let firstTokenObserved = false;
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (data: unknown) => {
        if (!cancelled && !signal.aborted)
          controller.enqueue(
            encoder.encode(`data: ${JSON.stringify(data)}\n\n`),
          );
      };
      const card = (id: string, state: WorkflowCard) => {
        if (id === progressId) hasProgress = true;
        send({ cooper: { type: "tool", id, state } });
      };
      // A live page drawn in the chat as it's written (page-drafts.ts): about every 700ms its draft is
      // saved and its card says "writing"; once saved, the same card becomes the page. A change to a
      // page marks its card "updating" as soon as the page is named.
      const pageCards = new Map<string, string>();
      const drafts = new Map<string, { at: number; saving: Promise<void> }>();
      const draftIdOf = (callId: string) => `${runId}_${callId}`;
      const editing = new Set<string>();
      const draftPage = (call: ToolCall) => {
        if (!call.id || !pageAppsEnabled()) return;
        if (call.function.name === "cooper_update_html") {
          const pageId = partialField(call.function.arguments, "pageId");
          if (!pageId || !/^[0-9a-f-]{36}$/.test(pageId) || editing.has(pageId)) return;
          editing.add(pageId);
          void ownedApp(userId, pageId).then((row) => {
            if (row) card(pageCards.get(pageId) ?? `page_${pageId}`, { ...pageCard(row), phase: "running", page: { ...pageCard(row).page!, status: "editing" } });
          }, () => undefined);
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
          .then(() => saveDraft(draftId, userId, title, html))
          .then(
            () => card(`page_call_${call.id}`, { kind: "page", phase: "running", label: title, page: { pageId: "", title, emoji: null, status: "writing", built: html.length, total: 0, version: 0, sections: [], shared: false, format: "app", draftId, updatedAt: new Date().toISOString() } }),
            () => undefined,
          );
      };
      // One status line while working ("Checking your calendar…"), "Worked for 12s" after.
      const activitySteps: NonNullable<WorkflowCard["activity"]> = [];
      const startedAt = new Date().toISOString();
      const activity = (label: string, app?: string) => {
        const last = activitySteps.at(-1);
        if (last?.label === label && last.state === "running") return;
        if (last) last.state = "observed"; // A later stage does not prove this provider call succeeded.
        activitySteps.push({ label, state: "running", startedAt: new Date().toISOString(), ...(app ? { app } : {}) });
        card(progressId, { kind: "step", phase: "running", activityStatus: "running", label, activity: activitySteps.map((s) => ({ ...s })), startedAt });
      };
      const finishActivity = (status: "completed" | "waiting" | "failed" | "cancelled" = "completed") => {
        card(progressId, activityCard({ kind: "step", phase: "running", label: activitySteps.at(-1)?.label ?? "Working on your request", activity: activitySteps.map((step) => ({ ...step })), startedAt }, status, new Date().toISOString()));
      };
      // What Cooper did without asking, each with its links and Undo.
      const doneActions: NonNullable<WorkflowCard["plan"]>["actions"] = messages.flatMap(message => {
        if (message.role !== "tool" || !message.content) return [];
        try { return JSON.parse(message.content).providerReceipts ?? []; } catch { return []; }
      });
      const recordAction = (action: (typeof doneActions)[number]) => {
        doneActions.push(action);
        card(`done_${runId}`, doneCard(doneActions));
      };
      /** A receipt for every write: confirmed ones from #241's checked outcomes, the rest as failed or unconfirmed. */
      const recordProviderOutcomes = async (call: ToolCall, batch: { tool_slug?: string; arguments?: Record<string, unknown> }[], outcomes: Awaited<ReturnType<typeof runProviderCall>>["outcomes"]) => {
        for (const [index, tool] of batch.entries()) {
          const slug = tool.tool_slug ?? "";
          if (actionTier(slug) !== "write") continue;
          const outcome = outcomes[index];
          // A problem outcome never yields a "done" receipt, whatever its envelope says.
          const result = !outcome ? undefined : !outcome.problem ? outcome.result : actionConfirmation(outcome.result) === "failed" ? outcome.result : undefined;
          const app = await appFor(toolkitOf(slug));
          const receipt = appActionReceipt({ id: `${call.id}_${index}`, slug, args: tool.arguments ?? {}, result, app: app?.name, logo: app?.logo });
          if (receipt.status === "done") {
            const inverse = undoFor(slug, tool.arguments ?? {}, receiptResourceIdentifiers(result));
            const undo = inverse ? await saveUndoWithExpiry(userId, session.sessionId, inverse).catch(() => null) : null;
            if (undo) receipt.undo = { kind: "app", ...undo };
          }
          recordAction(receipt);
        }
        for (const outcome of outcomes.filter(o => !o.problem)) {
          const slug = toolkitOf(outcome.slug);
          const map = sources.get(slug) ?? new Map();
          collectSources(outcome.result, map);
          sources.set(slug, map);
          if (isEmptyLookup(outcome.result)) emptyLookups.add(slug);
        }
      };
      try {
        if (providerResume) card(`provider_${runId}`, { kind: "step", phase: providerResume.retry ? "running" : "done", label: providerResume.retry ? "Retrying the saved lookup" : "Using confirmed results" });
        // Executing an approved plan happens before the model speaks, so it can report the results.
        if (planResume) {
          const { pending, approved, message } = planResume;
          const apps = new Map(pending.apps);
          if (!approved) {
            card(pending.cardId, planCard(pending.pendingPlan, apps, [], undefined, true));
            message.content = JSON.stringify({ declined: true, note: "The user declined this plan. Do not perform any of its actions." });
          } else {
            const results = await executePlan({
              plan: pending.pendingPlan,
              approved,
              session,
              userId,
              chatId: execution?.chatId ?? null,
              timezone: execution?.timezone,
              onProgress: (done, running) => card(pending.cardId, planCard(pending.pendingPlan, apps, done, running)),
            });
            message.content = JSON.stringify({
              planExecuted: true,
              providerWriteUncertain: results.some(result => result.status === "failed"),
              providerWriteKeys: pending.pendingPlan.actions.filter(action => action.kind === "app" && approved.has(action.id)).map(action => action.kind === "app" ? providerWriteKey(action.tool_slug, cleanArguments(action.arguments), session.sessionId) : ""),
              results: results.map((r) => ({ ...r, title: pending.pendingPlan.actions.find((a) => a.id === r.id)?.title })),
            });
          }
          await execution?.checkpoint(null, messages as unknown as Record<string, unknown>[]);
        }
        // A held action the user answered: it runs exactly as shown, and its card shows the choice.
        if (approvalResume) {
          const { call, choice, message, keys, canAlways, card: shown } = approvalResume;
          const always = choice === "always" && canAlways;
          const answered = (phase: WorkflowCard["phase"], picked: "allow" | "always" | "decline") =>
            shown?.approval && card(call.id, { ...shown, phase, approval: { ...shown.approval, choice: picked } });
          if (choice === "decline") {
            message.content = JSON.stringify({ declined: true, note: "The user chose not to allow this exact action. Do not execute it through any tool." });
            answered("done", "decline");
          } else {
            if (always) await saveGrants(userId, keys).catch(() => console.warn("grant_save_failed", { runId }));
            await execution?.checkpoint({ id: call.id, name: call.function.name, approved: true });
            const receiptStart = doneActions.length;
            const approvedBatch = (JSON.parse(call.function.arguments).tools ?? []) as { tool_slug?: string; arguments?: Record<string, unknown> }[];
            let recorded = false;
            try {
              const { parsed, failed: callFailed, outcomes } = await runProviderCall(call, saved => measureOperation(
                { stage: "provider_call", flow: toolFlow(call.function.name), ref: execution?.runId ?? runId },
                () => getComposio().provider.executeToolCall(session, saved),
                output => providerFailure(JSON.parse(output)) ? "error" : "ok",
              ));
              const args = JSON.parse(call.function.arguments);
              await recordProviderOutcomes(call, Array.isArray(args.tools) ? args.tools : [], outcomes);
              recorded = true;
              const failed = callFailed || doneActions.slice(receiptStart).some(receipt => receipt.status === "failed");
              message.content = JSON.stringify({ result: parsed, cooperOutcomes: outcomes.filter(o => !o.problem).map(o => ({ slug: o.slug, result: o.result })), providerReceipts: doneActions.slice(receiptStart), approvedActionExecuted: !failed, approvedKeys: keys, providerWriteUncertain: failed, providerWriteKeys: (() => {
                const args = JSON.parse(call.function.arguments);
                return Array.isArray(args.tools) ? args.tools.filter((t: { tool_slug?: string }) => actionTier(t.tool_slug ?? "") === "write").map((t: { tool_slug?: string; arguments?: unknown }) => providerWriteKey(t.tool_slug ?? "", t.arguments ?? {}, session.sessionId)) : [providerWriteKey(call.function.name, args, session.sessionId)];
              })() });
              answered(failed ? "error" : "done", always ? "always" : "allow");
            } catch {
              if (!recorded) await recordProviderOutcomes(call, approvedBatch, []);
              message.content = JSON.stringify({ providerReceipts: doneActions.slice(receiptStart), outcomeUnknown: true, approvedKeys: keys, note: "The approved request failed or timed out. Verify the external outcome before retrying. Do not automatically repeat this action." });
              answered("error", always ? "always" : "allow");
            }
          }
          await execution?.checkpoint(null, messages as unknown as Record<string, unknown>[]);
        }
        // Who is asking: the user in chat, or a routine, watch, habit or mission while they're away.
        const origin: Origin = execution?.live === false ? "unattended" : "chat";
        // Actions allowed earlier in this task aren't asked again.
        const allowedInTask = new Set(
          messages.flatMap((m) => {
            if (m.role !== "tool" || typeof m.content !== "string" || !m.content.includes('"approvedKeys"')) return [];
            try {
              return (JSON.parse(m.content) as { approvedKeys?: string[] }).approvedKeys ?? [];
            } catch {
              return [];
            }
          }),
        );
        const writeKeys = new Set<string>();
        let uncertainProviderWrite = false;
        for (const message of messages) {
          if (message.role !== "tool" || !message.content) continue;
          try {
            const saved = JSON.parse(message.content);
            for (const key of saved.providerWriteKeys ?? []) writeKeys.add(key);
            if (saved.providerWriteUncertain || saved.outcomeUnknown) uncertainProviderWrite = true;
          } catch {}
        }
        for (let turn = 0; turn < 32; turn++) {
          const [paused] = await getDb().select().from(browserSessions).where(and(eq(browserSessions.runId, runId), eq(browserSessions.status, "user_control")));
          if (paused) {
            card(`browser_${paused.id}`, browserCard(paused));
            await getDb().update(agentRuns).set({ status: "waiting_browser", pendingToolkit: paused.id, messages: messages as unknown as Record<string, unknown>[], updatedAt: new Date() }).where(eq(agentRuns.id, runId));
            return;
          }
          signal.throwIfAborted();
          // Long runs are checked between steps, so one task can't spend a whole week's usage.
          if (turn > 0 && !outOfUsage && !(await hasUsageLeft(userId))) {
            outOfUsage = true;
            messages.push({ role: "system", content: "The user has just reached their usage limit. Don't call any more tools. Reply now with what you've found or done so far, and say in one short sentence that you paused here because their usage limit was reached and they can pick this up after it resets." });
          }
          let orderedCalls: ToolCall[];
          let text = "";
          if (providerResume?.retry && turn === 0) {
            const saved = providerResume.pending.call!;
            orderedCalls = [{ ...saved, id: `retry_${providerResume.pending.id}`, function: { ...saved.function } }];
          } else {
            const provider = await expandAttachments(messages, userId, attachmentCache);
            // A step with a picture goes to a model that can see it.
            const stepModel = await seeingModel(model, provider);
            const settings = await chatSettings(stepModel, trivialMessage);
            if (!modelStartObserved) {
              modelStartObserved = true;
              execution?.onModelStart?.();
            }
            const modelStartedAt = performance.now();
            const response = await fetch(
              "https://openrouter.ai/api/v1/chat/completions",
              {
                method: "POST",
                signal,
                headers: {
                  authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`,
                  "content-type": "application/json",
                },
                body: JSON.stringify(metered({
                  model: stepModel,
                  ...settings,
                  stream: true,
                  ...conversationCache(stepModel, provider, userId, execution?.chatId ?? runId),
                  // Once results are shown only the page tools remain, so a page asked for from that data is built in this reply.
                  tools: emptyAfterTools > 0 || stopProviderTools || rideNeedsClarification || outOfUsage || turn === 31 ? [] : finishWithResults ? tools.filter((tool) => "function" in tool && PAGE_APP_TOOLS.has(tool.function.name)) : tools,
                  ...(forced.forced && webOn && turn === 0 && !resumeRunId ? { tool_choice: { type: "function", function: { name: "web_search" } } } : {}),
                  parallel_tool_calls: false,
                })),
              },
            );
            if (!response.ok || !response.body) {
              // The provider's reason, so a failed reply can be traced in the logs.
              const reason = await response.text().catch(() => "");
              throw new Error(`The model is unavailable (${stepModel}, HTTP ${response.status}): ${reason.slice(0, 500)}`);
            }
            let stepUsage: OpenRouterUsage | undefined;
            const stepResponse: { model?: string; provider?: string } = {};
            let stepFirstTokenAt: number | undefined;
            let stepCompleted = false;
            const reader = response.body.getReader();
            const decoder = new TextDecoder();
            let buffer = "";
            const calls = new Map<number, ToolCall>();
            // The answer reaches the user as it's written; narration beside a tool call stays hidden.
            // The user sees citations as source links; the run's own history keeps the [s1] ids.
            // A reply that opens as another mate ("Ama: …") would speak for them; that opening is dropped.
            let opening = true;
            const answer = new AnswerStream(
              (chunk) => send({ choices: [{ delta: { content: chunk } }] }),
              (chunk) => {
                const own = opening && execution?.otherSpeakers?.length ? stripSpeakerPrefix(chunk, execution.otherSpeakers) : chunk;
                opening = false;
                return ledger.size ? citeLinks(own, ledger) : own;
              },
            );
            try {
              while (true) {
                const { done, value } = await reader.read();
                buffer += decoder.decode(value, { stream: !done });
                let boundary = buffer.search(/\r?\n\r?\n/);
                while (boundary >= 0) {
                  const event = buffer.slice(0, boundary);
                  const separator = buffer
                    .slice(boundary)
                    .match(/^\r?\n\r?\n/)![0];
                  buffer = buffer.slice(boundary + separator.length);
                  const data = event
                    .split(/\r?\n/)
                    .filter((line) => line.startsWith("data:"))
                    .map((line) => line.slice(5).trim())
                    .join("\n");
                  if (data && data !== "[DONE]") {
                    const chunk = JSON.parse(data) as {
                      model?: string;
                      provider?: string;
                      error?: unknown;
                      usage?: OpenRouterUsage;
                      choices?: {
                        delta?: {
                          content?: string;
                          tool_calls?: {
                            index: number;
                            id?: string;
                            function?: { name?: string; arguments?: string };
                          }[];
                        };
                      }[];
                    };
                    if (chunk.usage) stepUsage = chunk.usage;
                    if (chunk.model) stepResponse.model = chunk.model;
                    if (chunk.provider) stepResponse.provider = chunk.provider;
                    if (chunk.error)
                      throw new Error(`The model could not finish this request (${stepModel}): ${JSON.stringify(chunk.error).slice(0, 500)}`);
                    const delta = chunk.choices?.[0]?.delta;
                    if (stepFirstTokenAt === undefined && (delta?.content || delta?.tool_calls?.length)) stepFirstTokenAt = performance.now();
                    if (!firstTokenObserved && (delta?.content || delta?.tool_calls?.length)) {
                      firstTokenObserved = true;
                      execution?.onFirstToken?.();
                    }
                    if (delta?.content) text += delta.content;
                    for (const fragment of delta?.tool_calls ?? []) {
                      const call = calls.get(fragment.index) ?? {
                        id: "",
                        type: "function",
                        function: { name: "", arguments: "" },
                      };
                      if (fragment.id) call.id = fragment.id;
                      if (fragment.function?.name)
                        call.function.name += fragment.function.name;
                      if (fragment.function?.name && call.function.name === "COMPOSIO_SEARCH_TOOLS") activity(activityLabel("COMPOSIO_SEARCH_TOOLS"));
                      if (fragment.function?.arguments)
                        call.function.arguments += fragment.function.arguments;
                      calls.set(fragment.index, call);
                      if (fragment.function?.arguments) draftPage(call);
                    }
                    if (delta?.content) answer.push(delta.content, calls.size > 0);
                  }
                  boundary = buffer.search(/\r?\n\r?\n/);
                }
                if (done) break;
              }
              stepCompleted = true;
            } finally {
              reader.releaseLock();
              // Charged for whatever was generated, even if the step was cut short.
              void meterOpenRouter({ userId, source: execution?.usageSource ?? "chat", ref: execution?.runId ?? runId }, stepModel, stepUsage, { startedAt: modelStartedAt, firstTokenAt: stepFirstTokenAt, response: stepResponse, outcome: stepCompleted ? "completed" : "interrupted" });
            }
            const leaked = recoverLeakedCalls(text, toolNames);
            if (leaked.found) {
              // The model wrote a tool call as text; run it for real and use the steadier model from here.
              model = FALLBACK_MODEL;
              text = leaked.text;
              for (const recovered of leaked.calls) calls.set(1_000 + calls.size, recovered);
              if (!calls.size) {
                // Unreadable: retry this step on the fallback model, continuing anything already shown.
                if (answer.streamed)
                  messages.push(
                    { role: "assistant", content: answer.shownText },
                    { role: "system", content: "The user has already seen the reply above. Continue straight on from where it stops, without repeating any of it." },
                  );
                continue;
              }
            }
            // After tools, a step can come back with no words and no further calls: ask once more with
            // tools off, and if that's empty too, say plainly whether it worked, never a blank reply.
            if (!calls.size && !text.trim() && !answer.streamed && messages.some((message) => message.role === "tool")) {
              if (emptyAfterTools === 0) {
                emptyAfterTools++;
                messages.push({ role: "system", content: EMPTY_AFTER_TOOLS_NUDGE });
                continue;
              }
              text = emptyReplyFallback(messages);
              answer.push(text, false);
            }
            if (calls.size || text.trim() || answer.streamed) answer.finish(calls.size > 0);
            if (!calls.size) {
              if (searchUnavailable) card(`web_search_${runId}`, { kind: "step", phase: "done", stage: "summary", label: sources.get("web")?.size ? "Alternative sources checked" : "Search finished", detail: sources.get("web")?.size ? undefined : "The answer explains any remaining limits." });
              const [paused] = await getDb().select().from(browserSessions).where(and(eq(browserSessions.runId, runId), eq(browserSessions.status, "user_control")));
              if (paused) {
                card(`browser_${paused.id}`, browserCard(paused));
                await getDb().update(agentRuns).set({ status: "waiting_browser", pendingToolkit: paused.id, messages: [...messages, { role: "assistant", content: text }] as unknown as Record<string, unknown>[], updatedAt: new Date() }).where(eq(agentRuns.id, runId));
                return;
              }
              for (const toolkit of new Set([...sources.keys(), ...lookupScopeHistory.map(scope => scope.toolkit)])) {
                if (shownResultToolkits.has(toolkit)) continue;
                const evidence = sources.get(toolkit) ?? new Map<string, Record<string, unknown>>();
                const scopes = scopeForToolkit(lookupScopeHistory, toolkit);
                if (toolkit === "web" && ledger.size) continue; // Shown as the Sources pill instead.
                const items = fallbackItems(toolkit, evidence);
                if (!items.length && !emptyLookups.has(toolkit) && !scopes.length) continue;
                const app = toolkit === "web" ? null : await appFor(toolkit);
                card(`results_${runId}_${toolkit}`, {
                  kind: "results",
                  phase: "done",
                  ...(scopes.length ? lookupCardPresentation(scopes, items.length) : {}),
                  label: scopes.length ? `${app?.name ?? toolkit} lookup` : items.length ? `${app?.name ?? toolkit} results` : "Nothing found",
                  detail: scopes.length ? lookupCardPresentation(scopes, items.length).detail : items.length ? "From the records checked for this request." : "No matching records were returned for this search.",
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
              if (ledger.size) card(`sources_${runId}`, sourcesCard(ledger.forAnswer(text)));
              finishActivity();
              await getDb()
                .update(agentRuns)
                .set({
                  status: "completed",
                  messages: [
                    ...messages,
                    { role: "assistant", content: text },
                  ] as unknown as Record<string, unknown>[],
                  updatedAt: new Date(),
                })
                .where(eq(agentRuns.id, runId));
              return;
            }
            orderedCalls = [...calls.values()];
          }
          execution?.onToolStep?.();
          messages.push({
            role: "assistant",
            content: text || null,
            tool_calls: orderedCalls,
          });
          let waiting: string | undefined;
          let waitingChoice = false;
          const viewed: string[] = [];
          let waitingBrowser = false;
          let waitingAction = false;
          let waitingProvider = false;
          let directRideReply: string | undefined;
          for (const call of orderedCalls) {
            signal.throwIfAborted();
            let args: Record<string, unknown>;
            try {
              args = JSON.parse(call.function.arguments || "{}") as Record<string, unknown>;
            } catch {
              messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify({ error: "Those tool arguments were invalid. Please try again." }) });
              continue;
            }
            if (waiting) {
              messages.push({
                role: "tool",
                tool_call_id: call.id,
                content: waitingProvider ? "Deferred until the user chooses how to recover the failed app step." : waiting === "__approval__" ? "Deferred until the user answers the held action." : "Deferred until the requested app is connected.",
              });
              continue;
            }
            if (rideNeedsClarification) {
              messages.push({ role: "tool", tool_call_id: call.id, content: "Ask the user for the missing trip information before calling more tools." });
              continue;
            }
            if (stopProviderTools || hasResults && finishWithResults && !PAGE_APP_TOOLS.has(call.function.name)) {
              messages.push({
                role: "tool",
                tool_call_id: call.id,
                content:
                  "Results have already been displayed. End this response and wait for the user's next request.",
              });
              continue;
            }
            await execution?.checkpoint({ id: call.id, name: call.function.name }, messages as unknown as Record<string, unknown>[]);
            if (["cooper_recall", "cooper_view_attachment"].includes(call.function.name)) activity(activityLabel(call.function.name));
            if (call.function.name === "cooper_rides") {
              if (!ridesOn) {
                messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify({ error: "Ride information is unavailable." }) });
                continue;
              }
              activity(activityLabel("cooper_rides"));
              let resolvedTrip: Parameters<typeof rideCard>[3];
              const result = await measureOperation({ stage: "rides_lookup", flow: "rides", ref: execution?.runId ?? runId }, () => executeRideConversation(args, { signal, onResolvedTrip: (trip) => { resolvedTrip = trip; }, onSailCall: () => {
                void recordUsage({ userId, source: "rides", provider: "sail", costMicros: 0, ref: execution?.runId, key: `rides:${runId}:${call.id}` });
              } }), result => "error" in result ? "error" : "needs" in result ? "waiting" : "ok");
              const state = rideCard(args, result, turns[lastUserIndex]?.content ?? "", resolvedTrip);
              if (state) card(call.id, state);
              if (state?.kind === "rides" && "provider" in result) {
                directRideReply = rideResultReply(result);
              }
              const displayHint = state?.kind === "rides" ? "Travel options are displayed in a card. Summarize briefly without repeating every row." : state?.kind === "ride_location" ? "A location-sharing card is displayed. The user may use it or type a starting place; the location is not yet known." : undefined;
              messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify({ ...result, ...(displayHint ? { displayHint } : {}) }) });
              if ("needs" in result) rideNeedsClarification = true;
            } else if (call.function.name === "cooper_assemble_team") {
              activity(activityLabel("cooper_assemble_team"));
              const result: AssembledTeam = execution?.speaker
                ? await assembleTeam(userId, execution.speaker, args).catch(() => ({ ok: false, error: "The team couldn't be assembled. Try again." }))
                : { ok: false, error: "Teams can be assembled from a mate's chat." };
              if (result.ok) {
                card(call.id, teamCard(result));
                messages.push({
                  role: "tool",
                  tool_call_id: call.id,
                  content: JSON.stringify({
                    ok: true,
                    group: result.group.name,
                    members: result.members.map((m) => m.name),
                    ...(result.skipped ? { note: `${result.skipped} member(s) couldn't be added (mate limit or name reuse).` } : {}),
                    next: "The team has started working in its own group chat. Tell the user briefly and that they can follow along there; don't start the work here.",
                  }),
                });
              } else messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify({ error: result.error }) });
            } else if (call.function.name === "cooper_create_mate") {
              activity(activityLabel("cooper_create_mate"));
              const result = await runCreateMate(userId, args).catch(() => ({ ok: false, error: "The mate couldn't be created. Try again." }) as const);
              if (result.ok) {
                card(call.id, mateCard(result.mate));
                messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify({ ok: true, mate: result.mate.name, role: result.mate.roleDescription, next: `${result.mate.name} is ready in their own chat and has been briefed on what the crew knows about the user. Tell the user in one or two sentences what ${result.mate.name} can help with; don't start that work here.` }) });
              } else messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(result) });
            } else if (call.function.name === "cooper_create_group") {
              activity(activityLabel("cooper_create_group"));
              const result = execution?.speaker
                ? await runCreateGroup(userId, execution.speaker, args).catch(() => ({ ok: false, error: "The group couldn't be created. Try again." }) as const)
                : ({ ok: false, error: "Groups can be created from a mate's chat." } as const);
              if (result.ok) {
                card(call.id, teamCard(result, false));
                messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify({ ok: true, group: result.group.name, members: result.members.map((m) => m.name), next: "The group is ready. Tell the user briefly that they can open it to talk to everyone there; no work has started." }) });
              } else messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(result) });
            } else if (call.function.name === "cooper_ship_code") {
              activity(activityLabel("cooper_ship_code"));
              const result = await startCodeRun(userId, execution?.chatId ?? null, args).catch(() => ({ error: "The computer couldn’t start. Try again in a moment." }));
              if ("card" in result && result.card) {
                card(`code_${result.runId}`, result.card);
                messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify({ started: true, repo: result.repo, branch: result.branch, runId: result.runId, next: "The work continues in the background and a pull request will follow. Tell the user in one short sentence; don't describe steps." }) });
              } else {
                if ("needsGitHub" in result && result.needsGitHub) card(call.id, { kind: "github", phase: "waiting", label: "Connect GitHub", github: { mate: execution?.speaker?.name ?? "your mate" } });
                messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(result) });
              }
            } else if (call.function.name === "computer_use") {
              activity(activityLabel("computer_use"));
              const result = await startComputerGoal(userId, execution?.chatId ?? null, execution?.speaker?.id ?? null, args).catch((error: unknown) => {
                if (error instanceof Error && error.name === "UsageLimitError") return { error: error.message };
                console.error("computer_goal_start_failed", { runId, message: error instanceof Error ? error.message.slice(0, 500) : String(error) });
                return { error: "The computer couldn’t start. Try again in a moment." };
              });
              if ("card" in result && result.card) {
                card(`computer_${result.goalId}`, result.card);
                messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify({ started: true, goalId: result.goalId, next: result.place === "pc"
                  ? "The work continues on the user's own PC, in the background; the result arrives as a new message. Tell the user in one short sentence; don't describe steps or claim anything is done."
                  : "The work continues on the user's computer, which they can watch live; the result arrives as a new message. Tell the user in one short sentence; don't describe steps or claim anything is done." }) });
              } else messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(result) });
            } else if (call.function.name === "cooper_make_deck" || call.function.name === "cooper_edit_deck") {
              const making = call.function.name === "cooper_make_deck";
              activity(activityLabel(call.function.name));
              const result = await (making ? startDeck(userId, execution?.chatId ?? null, execution?.speaker ?? null, args) : startDeckEditFromChat(userId, execution?.chatId ?? null, args)).catch(
                (error: unknown) => {
                  console.error("deck_start_failed", { message: error instanceof Error ? error.message : String(error) });
                  return { error: "The deck couldn’t start. Try again in a moment." };
                },
              );
              if ("card" in result && result.card) {
                card(`deck_${result.deckId}_${call.id}`, result.card);
                messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify({ started: true, deckId: result.deckId, next: making ? "The deck is being made in the background and appears in the chat as it's built. Tell the user in one short sentence; don't list the slides." : "The change is being made; the deck card updates when it's done. Tell the user in one short sentence." }) });
              } else messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(result) });
            } else if (call.function.name === "cooper_create_page" || call.function.name === "cooper_update_page") {
              const making = call.function.name === "cooper_create_page";
              activity(activityLabel(call.function.name));
              const result = await (making ? startPage(userId, execution?.chatId ?? null, execution?.speaker?.id ?? null, args) : startPageUpdateFromChat(userId, execution?.chatId ?? null, args)).catch(
                (error: unknown) => {
                  console.error("page_start_failed", { message: error instanceof Error ? error.message : String(error) });
                  return { error: "The page couldn’t start. Try again in a moment." };
                },
              );
              if ("card" in result && result.card) {
                card(`page_${result.pageId}_${call.id}`, result.card);
                messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify({ started: true, pageId: result.pageId, next: making ? "The page is being made in the background and appears in the chat as it's built. Tell the user in one short sentence; don't describe its contents." : "The change is being checked and made; the page card updates when it's done (if nothing needed changing, nothing changes). Tell the user in one short sentence." }) });
              } else messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(result) });
            } else if (call.function.name === "cooper_show_html" || call.function.name === "cooper_update_html") {
              const showing = call.function.name === "cooper_show_html";
              activity(showing ? "Building the page" : "Updating the page");
              const result = await (showing ? showApp(userId, execution?.chatId ?? null, execution?.speaker?.id ?? null, args) : updateApp(userId, execution?.chatId ?? null, args)).catch((error: unknown) => {
                console.error("page_app_failed", { message: error instanceof Error ? error.message : String(error) });
                return { error: "The page couldn’t be saved. Try again in a moment." };
              });
              if ("card" in result) {
                // One card per page in a reply: a change replaces the card the page already has.
                // A new page takes over the card it was drawn in; a change replaces its page's card in this reply.
                const draft = drafts.get(call.id);
                if (draft) await draft.saving;
                const cardId = showing ? `page_call_${call.id}` : (pageCards.get(result.pageId) ?? `page_${result.pageId}`);
                pageCards.set(result.pageId, cardId);
                card(cardId, result.card);
                if (draft) void dropDraft(draftIdOf(call.id));
                messages.push({
                  role: "tool",
                  tool_call_id: call.id,
                  content: JSON.stringify(
                    result.designWarnings.length
                      ? { shown: true, pageId: result.pageId, designWarnings: result.designWarnings, next: "It's in the chat, but it reads as default design. Fix each warning now with cooper_update_html edits (read it first with cooper_read_html), unless the user asked for that look; then say in one short sentence what it does." }
                      : { shown: true, pageId: result.pageId, next: "It's in the chat now. Say in one short sentence what it does; don't paste its code." },
                  ),
                });
              } else {
                // A page drawn as it was written but not saved says so, instead of drawing forever.
                const draft = drafts.get(call.id);
                if (draft) {
                  await draft.saving;
                  card(`page_call_${call.id}`, { kind: "page", phase: "error", label: "The page couldn’t be made", page: { pageId: "", title: "The page couldn’t be made", emoji: null, status: "failed", built: 0, total: 0, version: 0, sections: [], shared: false, format: "app", updatedAt: new Date().toISOString(), error: result.error } });
                  void dropDraft(draftIdOf(call.id));
                }
                messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(result) });
              }
            } else if (call.function.name === "cooper_save_page_data") {
              activity("Updating the page's data");
              const result = await savePageData(userId, execution?.chatId ?? null, args).catch(() => ({ error: "Couldn’t save the page's data." }));
              messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(result) });
            } else if (call.function.name === "cooper_read_html") {
              messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(await readApp(userId, execution?.chatId ?? null, args).catch(() => ({ error: "Couldn’t read the page." }))) });
            } else if (call.function.name === "cooper_mission_note") {
              activity(activityLabel("cooper_mission_note"));
              const result = mission ? await runMissionNote(mission.id, execution?.speaker?.id, args).catch(() => ({ error: "Notes are unavailable right now." })) : { error: "There is no live mission in this chat." };
              // A written note shows in the chat, so the team's progress is visible as it happens.
              if ("saved" in result && execution?.chatId)
                card(`note_${call.id}`, { kind: "note", phase: "done", label: String(result.saved), note: { title: String(result.saved), version: Number(result.version), author: execution.speaker?.name ?? "A mate", chatId: execution.chatId } });
              messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(result) });
            } else if (call.function.name === "cooper_join_meeting") {
              activity("Joining the meeting");
              const result = await runJoinMeeting(userId, execution?.speaker?.id, args, { timezone: execution?.timezone, runId: execution?.runId });
              messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(result) });
            } else if (call.function.name === "cooper_ask_friend" || call.function.name === "cooper_find_time") {
              activity(activityLabel(call.function.name));
              const toolContext = { mateId: execution?.speaker?.id ?? null, chatId: execution?.chatId ?? null, timezone: execution?.timezone };
              const result = call.function.name === "cooper_find_time" ? await runFindTimeTool(userId, args, toolContext) : await runAskFriendTool(userId, args, toolContext);
              if (result.ok) {
                card(call.id, result.card);
                messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(result.summary) });
              } else messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify({ error: result.error, ...("notFriend" in result && result.notFriend ? { notFriend: true } : {}) }) });
            } else if (call.function.name === "cooper_set_reminder") {
              activity(activityLabel("cooper_set_reminder"));
              const result = await measureOperation({ stage: "reminder_write", flow: "reminder", ref: execution?.runId ?? runId }, () => runReminderTool(userId, execution?.chatId ?? null, args), result => "error" in result ? "error" : "ok");
              const reminder = "reminder" in result ? result.reminder : undefined;
              if (reminder) {
                const receipt = reminderReceipt(call.id, reminder, execution?.timezone);
                recordAction(receipt);
                messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify({ ok: true, remindAt: reminder.remindAt, providerReceipts: [receipt] }) });
              } else {
                const receipt: (typeof doneActions)[number] = { id: call.id, kind: "reminder", app: "Reminder", title: "Reminder not confirmed", status: "failed", verification: "unconfirmed", details: [], error: "The reminder was not confirmed. Check your reminders before trying again." };
                recordAction(receipt);
                messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify({ ...result, providerReceipts: [receipt] }) });
              }
            } else if (call.function.name === "cooper_recall") {
              const result = await runRecall(userId, args.query).catch(() => ({ error: "Earlier chats are unavailable right now." }));
              messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(result) });
            } else if (call.function.name === "cooper_memory") {
              const { result, change } = await runMemoryTool(userId, execution?.chatId, args, execution?.speaker?.id).catch(() => ({ result: { error: "Memory is unavailable right now." }, change: undefined }));
              if (change) card(call.id, memoryCard(change));
              messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(result) });
            } else if (call.function.name === "cooper_check_with_mate") {
              const checked = await checkWithMate(userId, execution?.speaker?.id, args).catch(() => ({ ok: false, error: "That mate's notes are unavailable right now." }) as const);
              if (checked.ok) {
                card(call.id, { kind: "consult", phase: "done", label: `Checked with ${checked.mate.name}`, consult: { mate: { id: checked.mate.id, name: checked.mate.name, color: checked.mate.color, shape: checked.mate.shape, gradient: gradientOf(checked.mate.color) }, question: checked.question, found: checked.notes.length } });
                messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify({ mate: checked.mate.name, knows: checked.notes.length ? checked.notes : "Nothing on this yet.", shared: checked.shared, note: `These are ${checked.mate.name}'s own notes about the user. Say you checked with ${checked.mate.name} when you use them.` }) });
              } else messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify({ error: checked.error }) });
            } else if (call.function.name === "cooper_point_screen") {
              const point = parsePointScreen(args);
              if ("error" in point) messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(point) });
              else {
                card(call.id, { kind: "screen_marks", phase: "done", label: pointLabel(point), screen: point });
                messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify({ shown: true, note: point.steps.length ? "The steps are on the user's screen; they walk them with Next. List the same steps briefly in your answer." : "The rings are on the user's screen now. Say in a few words what you marked; never mention ids or coordinates." }) });
              }
            } else if (call.function.name === "cooper_view_attachment") {
              const meta = await attachmentMeta(userId, String(args.id ?? "")).catch(() => null);
              if (meta) viewed.push(meta.id);
              messages.push({
                role: "tool",
                tool_call_id: call.id,
                content: JSON.stringify(meta ? { opened: meta.name, note: "The full file follows in the next message." } : { error: "That attachment was not found." }),
              });
            } else if (call.function.name === "cooper_watch") {
              const outcome = await runWatchTool(userId, args, { chatId: execution?.chatId ?? null, mateId: execution?.speaker?.id ?? null, request: turns[lastUserIndex]?.content ?? "", timezone: execution?.timezone });
              if (outcome.card) card(call.id, outcome.card);
              messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(outcome.result) });
              if (outcome.card) {
                hasResults = true;
                finishWithResults = true;
              }
            } else if (call.function.name === "cooper_habit_reply" && nudge) {
              messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(await runHabitReply(userId, nudge.id, args)) });
            } else if (call.function.name === "cooper_watch_triggers") {
              const toolkit = typeof args.toolkit === "string" ? args.toolkit : "";
              const triggers = toolkit ? await watchTriggers(toolkit).catch(() => null) : null;
              messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(triggers ? { triggers, note: "Pick the one that matches; fill trigger_config from its config schema, narrowed to the condition where it can be." } : { error: "That app's events couldn't be listed. Check that it's connected." }) });
            } else if (call.function.name === "cooper_schedule_draft") {
              try {
                // Asking is the decision: active at once, scoped by the user's own words.
                const routine = await scheduleRoutine(userId, routineSpecSchema.parse(args), execution?.chatId, turns[lastUserIndex]?.content ?? "");
                card(call.id, { kind: "schedule", phase: "done", label: routine.title, detail: String(routine.spec.prompt), routineId: routine.id, routineVersion: routine.version, routineSpec: routine.spec, nextRunAt: routine.nextRunAt!.toISOString() });
                messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify({ scheduled: true, active: true, nextRunAt: routine.nextRunAt, timezone: routine.spec.timezone, note: "It is active. Tell the user when it next runs, in their timezone; they can pause or cancel it from the card." }) });
                hasResults = true;
                finishWithResults = true;
              } catch (error) { messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify({ error: error instanceof Error ? error.message : "Schedule could not be drafted" }) }); }
            } else if (call.function.name === "web_search" || call.function.name === "web_read") {
              const name = call.function.name;
              const limit = name === "web_search" ? SEARCH_LIMIT : READ_LIMIT;
              webCalls[name]++;
              const output =
                webCalls[name] > limit
                  ? { results: [], error: `That is ${limit} ${name} calls for this request. Answer with what you have.` }
                  : await executeWebTool(name, args, { ledger, sessionId: runId, signal, step: activity, meter: { userId, source: "search", ref: execution?.runId ?? runId } });
              const map = sources.get("web") ?? new Map<string, Record<string, unknown>>();
              collectSources(output, map);
              sources.set("web", map);
              messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify({ ...output, cooperToolkit: "web" }).slice(0, 40_000) });
            } else if (call.function.name.startsWith("browser_")) {
              try {
                if (call.function.name === "browser_search" && searchUnavailable) throw new Error("Use the fallback source now; search already failed. Open trusted retailer websites or discover another search tool.");
                const signature = `${call.function.name}:${JSON.stringify(args)}`;
                const count = (browserExecutions.get(signature) ?? 0) + 1;
                browserExecutions.set(signature, count);
                if (count > 2) throw new Error("This browser step has already been attempted twice. Stop retrying; explain the obstacle or choose a different relevant source.");
                const output = await executeBrowser(call.function.name, args, userId, runId, card, signal);
                const map = sources.get("web") ?? new Map<string, Record<string, unknown>>();
                const fallback = output.result && typeof output.result === "object" && "searchUnavailable" in output.result;
                if (fallback) searchUnavailable = true;
                else collectSources(output.result, map);
                sources.set("web", map);
                if (call.function.name === "browser_search" && output.result && typeof output.result === "object" && "verifiedEmpty" in output.result && output.result.verifiedEmpty) emptyLookups.add("web");
                else if (map.size) emptyLookups.delete("web");
                messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify({ ...output, cooperToolkit: "web" }).slice(0, 40_000) });
                if (output.waiting) { waiting = output.sessionId; waitingBrowser = true; }
              } catch (error) {
                if (args.sessionId && typeof args.sessionId === "string") {
                  const [browser] = await getDb().select().from(browserSessions).where(and(eq(browserSessions.runId, runId), eq(browserSessions.id, args.sessionId)));
                  if (browser) card(`browser_${browser.id}`, { ...browserCard(browser), label: "Couldn’t complete this step", detail: `${mateName} will explain the obstacle or try another source.` });
                }
                messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify({ error: error instanceof Error ? error.message : "Browser step failed. Explain honestly; do not keep retrying." }) });
              }
            } else if (call.function.name === "cooper_show_results") {
              try {
                const data = resultSchema.parse(args);
                const evidence = sources.get(data.toolkit);
                if (!evidence)
                  throw new Error(
                    "Read this app's data successfully before showing results.",
                  );
                const scopes = scopeForToolkit(lookupScopeHistory, data.toolkit);
                if (!data.items.length && (scopes.length ? lookupResultState(scopes) !== "empty" : !emptyLookups.has(data.toolkit)))
                  throw new Error(
                    "An empty lookup has not been verified. Inspect the returned data; do not claim nothing was found.",
                  );
                const items = groundedItems(data, evidence);
                hasResults = true;
                shownResultToolkits.add(data.toolkit);
                finishWithResults = true;
                const app = data.toolkit === "web" ? null : await appFor(data.toolkit);
                card(call.id, {
                  kind: "results",
                  phase: "done",
                  label: scopes.length ? `${app?.name ?? data.toolkit} results` : data.title,
                  detail: scopes.length ? lookupResultCopy[lookupResultState(scopes)] : data.summary,
                  ...(scopes.length ? { lookupScopes: scopes } : {}),
                  toolkit: data.toolkit,
                  name: app?.name,
                  logo: app?.logo,
                  items,
                  followUps: data.followUps,
                });
                messages.push({
                  role: "tool",
                  tool_call_id: call.id,
                  content: JSON.stringify({
                    displayed: true,
                    items,
                    summary: scopes.length ? lookupResultCopy[lookupResultState(scopes)] : data.summary,
                    ...(scopes.length ? { displayedLookupScopes: scopes } : {}),
                    ...(pageAppsEnabled() ? { next: "If the user asked for a page, tracker or app built from this, build it now with cooper_show_html in this same reply, using these items; otherwise answer briefly." } : {}),
                  }),
                });
              } catch (error) {
                messages.push({
                  role: "tool",
                  tool_call_id: call.id,
                  content:
                    error instanceof Error
                      ? error.message
                      : "Use valid, source-grounded results.",
                });
              }
            } else if (call.function.name === "cooper_choose_app") {
              const slugs = Array.isArray(args.toolkits)
                ? [...new Set(args.toolkits.map(String))].slice(0, 4)
                : [];
              const options: NonNullable<WorkflowCard["options"]> = [];
              for (const slug of slugs) {
                const app = await getApp(session, slug);
                if (app)
                  options.push({
                    id: app.slug,
                    label: app.name,
                    detail: app.connected ? "Connected" : "Connect to continue",
                    toolkit: app.slug,
                    logo: app.logo,
                  });
              }
              if (options.length < 2) {
                messages.push({
                  role: "tool",
                  tool_call_id: call.id,
                  content:
                    "Offer at least two valid apps, or use the one relevant app directly.",
                });
                continue;
              }
              waiting = "__choice__";
              waitingChoice = true;
              card(call.id, {
                kind: "choice",
                phase: "waiting",
                label: String(args.question ?? "Which app should I use?").slice(
                  0,
                  160,
                ),
                options,
                resumeRunId: runId,
              });
              messages.push({
                role: "tool",
                tool_call_id: call.id,
                content: JSON.stringify({ pendingChoice: options }),
              });
            } else if (call.function.name === "cooper_connect_app") {
              const slug = String(args.toolkit ?? "").toLowerCase();
              const app = await getApp(session, slug);
              if (!app) {
                messages.push({
                  role: "tool",
                  tool_call_id: call.id,
                  content: "Unknown toolkit. Search for the correct app slug.",
                });
                continue;
              }
              if (app.connected || app.noAuth) {
                messages.push({
                  role: "tool",
                  tool_call_id: call.id,
                  content: "Already connected. Continue the task.",
                });
                continue;
              }
              waiting = app.slug;
              card(call.id, {
                kind: "connection",
                phase: "waiting",
                label: `Connect ${app.name}`,
                name: app.name,
                toolkit: app.slug,
                logo: app.logo,
                detail: String(
                  args.reason ??
                    `Connect ${app.name} to continue your request.`,
                ),
                resumeRunId: runId,
              });
              messages.push({
                role: "tool",
                tool_call_id: call.id,
                content: `Waiting for the user to connect ${app.name}.`,
              });
            } else {
              const batch = Array.isArray(args.tools)
                ? (args.tools as {
                    tool_slug?: string;
                    arguments?: Record<string, unknown>;
                  }[])
                : [];
              const limitFor = (slug: string) =>
                slug === "GMAIL_FETCH_EMAILS" && !exhaustive ? 2 : slug === "GMAIL_FETCH_MESSAGE_BY_MESSAGE_ID" ? 8 : 4;
              const overLimit = batch.some(
                (tool) => (executions.get(tool.tool_slug ?? "") ?? 0) >= limitFor(tool.tool_slug ?? ""),
              );
              if (overLimit) {
                messages.push({
                  role: "tool",
                  tool_call_id: call.id,
                  content:
                    "Lookup limit reached. Do not fetch another page. Answer the user's original request now using the successful results already obtained; explain any limitations honestly.",
                });
                finishWithResults = true;
                continue;
              }
              for (const tool of batch) {
                const slug = tool.tool_slug ?? "";
                if (tool.arguments) tool.arguments = cleanArguments(tool.arguments);
                executions.set(slug, (executions.get(slug) ?? 0) + 1);
                if (
                  slug === "GMAIL_FETCH_EMAILS" &&
                  !exhaustive &&
                  tool.arguments
                ) {
                  tool.arguments.max_results = Math.min(
                    Number(tool.arguments.max_results) || 20,
                    20,
                  );
                  tool.arguments.include_payload = false;
                  tool.arguments.verbose = false;
                  delete tool.arguments.page_token;
                }
              }
              call.function.arguments = JSON.stringify(args);
              const toolkit = batch[0]?.tool_slug?.split("_")[0]?.toLowerCase();
              if (toolkit && lastApp?.slug !== toolkit)
                lastApp = await getApp(session, toolkit).catch(() => null);
              if (toolkit && lastApp && !lastApp.connected && !lastApp.noAuth) {
                waiting = toolkit;
                card(call.id, {
                  kind: "connection",
                  phase: "waiting",
                  label: `Connect ${lastApp.name}`,
                  name: lastApp.name,
                  logo: lastApp.logo,
                  toolkit,
                  detail: `${mateName} needs ${lastApp.name} to complete this request.`,
                  resumeRunId: runId,
                });
                messages.push({
                  role: "tool",
                  tool_call_id: call.id,
                  content: `Waiting for the user to connect ${lastApp.name}. No action has been performed.`,
                });
                continue;
              }
              if (toolkit && !(providerResume?.retry && turn === 0)) {
                const options = await accountChoices(userId, toolkit, lastApp, messages);
                if (options) {
                  waiting = "__choice__";
                  waitingChoice = true;
                  card(call.id, {
                    kind: "choice",
                    phase: "waiting",
                    label: `Which ${lastApp?.name ?? toolkit} account should I use?`,
                    options,
                    resumeRunId: runId,
                  });
                  messages.push({
                    role: "tool",
                    tool_call_id: call.id,
                    content: JSON.stringify({ pendingChoice: options }),
                  });
                  continue;
                }
              }
              const tier =
                call.function.name === "COMPOSIO_MULTI_EXECUTE_TOOL"
                  ? batchTier(batch.map((tool) => tool.tool_slug ?? ""))
                  : isReadOnlyComposioCall(call.function.name, batch) ? "read" : "write";
              const mutationKeys = tier === "write"
                ? batch.length ? batch.filter(t => actionTier(t.tool_slug ?? "") === "write").map(t => providerWriteKey(t.tool_slug ?? "", t.arguments ?? {}, session.sessionId))
                  : [providerWriteKey(call.function.name, args, session.sessionId)]
                : [];
              if (mutationKeys.length && (uncertainProviderWrite || mutationKeys.length !== new Set(mutationKeys).size || mutationKeys.some(key => writeKeys.has(key)))) {
                messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify({ blocked: true, note: "An earlier write in this task is already confirmed or has an uncertain outcome. Verify it in the app. Do not repeat it or try another write." }) });
                stopProviderTools = true;
                continue;
              }
              // Permission grants: money and permanent deletes always ask; while the user is away,
              // sends and shares to anyone but themselves ask too, unless they always allowed it.
              if (call.function.name === "COMPOSIO_MULTI_EXECUTE_TOOL" && tier === "write") {
                const checks = batch.map((tool) => {
                  const slug = tool.tool_slug ?? "";
                  const category = categoryOf(slug, tool.arguments ?? {});
                  return { tool, slug, category, toolkit: slug.split("_")[0]!.toLowerCase(), targets: targetsOf(slug, tool.arguments ?? {}) };
                });
                const risky = checks.filter((check) => ["send", "share", "delete", "spend"].includes(check.category));
                if (risky.length) {
                  const self = risky.some((check) => check.targets.length) ? await selfAddresses(userId) : new Set<string>();
                  const firstPass = risky.map((check) => ({ check, ...decide({ ...check, origin, self, allowed: allowedInTask }) }));
                  const granted = await grantedKeys(userId, firstPass.filter((item) => item.decision === "ask").flatMap((item) => item.keys)).catch(() => new Set<string>());
                  const isGranted = (item: (typeof firstPass)[number]) => item.decision === "ask" && item.keys.every((key) => granted.has(key));
                  const asking = firstPass.filter((item) => item.decision === "ask" && !isGranted(item));
                  const usedGrants = firstPass.filter(isGranted).flatMap((item) => item.keys);
                  // Outbound check (A6): a send or share about to run without asking, to anyone but the
                  // user, gets a last look; anything off is held with a reason. One card, never two:
                  // when A1 already asks, the rest of the call is listed on that card instead.
                  const unasked = firstPass.filter((item) =>
                    (item.decision === "act" || isGranted(item)) &&
                    (item.check.category === "send" || item.check.category === "share") &&
                    item.check.targets.some((target) => !self.has(target)) &&
                    !item.keys.every((key) => allowedInTask.has(key)));
                  let flagged: ((typeof firstPass)[number] & { reason: string })[] = [];
                  if (!asking.length && unasked.length) {
                    activity("Double-checking before it goes out");
                    const toolContent = messages.filter((m) => m.role === "tool" && typeof m.content === "string").slice(-2).map((m) => String(m.content)).join("\n---\n");
                    const reviews = await Promise.all(unasked.map(async (item) => {
                      const args = item.check.tool.arguments ?? {};
                      // A token, API key or private key never leaves without a tap.
                      if (looksLikeSecret(JSON.stringify(args))) return { ok: false, reason: "This contains what looks like a password, key or token." };
                      const app = await appFor(item.check.toolkit);
                      const shown = describeAction(item.check.slug, args);
                      return reviewAction(
                        reviewInput({
                          requests: turns.filter((t) => t.role === "user").slice(-3).map((t) => t.content),
                          known: memory.context,
                          appContent: toolContent || null,
                          action: { title: shown.title, app: app?.name, fields: shown.details, recipients: item.check.targets.filter((target) => !self.has(target)) },
                          origin,
                        }),
                        { userId, ref: execution?.runId ?? runId },
                      );
                    }));
                    flagged = unasked.flatMap((item, i) => (reviews[i]!.ok ? [] : [{ ...item, reason: reviews[i]!.reason }]));
                  }
                  if (usedGrants.length && !flagged.length) void markGrantsUsed(userId, usedGrants).catch(() => undefined);
                  const held = [...asking, ...flagged];
                  if (held.length) {
                    const [first, ...rest] = held;
                    const app = await appFor(first!.check.toolkit);
                    const shown = describeAction(first!.check.slug, first!.check.tool.arguments ?? {});
                    const categories = held.map((item) => item.check.category);
                    // Everything else this call would do, so Allow never covers something unseen.
                    const alongside = [...rest, ...unasked.filter((item) => !held.includes(item))];
                    const card_: WorkflowCard = {
                      kind: "approval",
                      phase: "waiting",
                      label: shown.title,
                      name: app?.name,
                      logo: app?.logo,
                      approvalFields: shown.details,
                      resumeRunId: runId,
                      approval: {
                        mate: mateName,
                        category: first!.check.category as "send" | "share" | "delete" | "spend",
                        targets: [...new Set(held.flatMap((item) => item.check.targets.filter((target) => !self.has(target))))],
                        // Held by the check: Always allow wouldn't skip the check, so it isn't offered.
                        canAlways: canAlwaysAllow(categories as ActionCategory[]) && !flagged.length,
                        unattended: origin === "unattended",
                        ...(flagged.length ? { reason: flagged[0]!.reason } : {}),
                        ...(alongside.length ? { more: alongside.map((item) => describeAction(item.check.slug, item.check.tool.arguments ?? {}).title) } : {}),
                      },
                    };
                    waiting = "__approval__";
                    waitingAction = true;
                    card(call.id, card_);
                    const pending: PendingApproval = { pendingActionCall: call, expiresAt: new Date(Date.now() + APPROVAL_TTL_MS).toISOString(), keys: held.flatMap((item) => item.keys), canAlways: card_.approval!.canAlways, card: card_ };
                    messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(pending) });
                    // Away from the app: a push so the request doesn't sit unseen.
                    if (origin === "unattended")
                      void pushToUser(userId, { title: mateName, body: `Wants to ${shown.title.charAt(0).toLowerCase()}${shown.title.slice(1)}. Tap to review.`.slice(0, 180), data: { chatId: execution?.chatId } }).catch(() => false);
                    continue;
                  }
                }
              }
              // One line per tool, saying what it is doing with what it was given ("Writing the heading …").
              // Composio's own meta tools (COMPOSIO_*) aren't an app of yours: no logo.
              const appOf = (slug: string) => (slug && !slug.startsWith("COMPOSIO_") ? toolkitOf(slug) : undefined);
              if (batch.length) for (const tool of batch) activity(describeStep(tool.tool_slug ?? "", tool.arguments ?? {}), appOf(tool.tool_slug ?? ""));
              else activity(describeStep(call.function.name, args), appOf(call.function.name));
              const receiptStart = doneActions.length;
              const scopeTime = new Date().toISOString();
              const { parsed, outcomes, failed, problem, retryDelayMs } = await runProviderCall(call, saved => measureOperation(
                { stage: "provider_call", flow: toolFlow(call.function.name, batch), ref: execution?.runId ?? runId },
                () => getComposio().provider.executeToolCall(session, saved),
                output => providerFailure(JSON.parse(output)) ? "error" : "ok",
              ));
              // Scope comes from the arguments actually sent; a thrown or unreadable call is an unavailable lookup.
              const scopes = captureLookupScopes({ callId: call.id, tools: batch, ...(parsed === undefined ? { threw: true } : { result: parsed }), checkedAt: scopeTime, accounts: selectedAccountLabels, sessionId: session.sessionId });
              lookupScopeHistory.push(...scopes);
              const succeeded = outcomes.filter(o => !o.problem);
              const failedWrites = outcomes.some(o => o.problem && actionTier(o.slug) === "write");
              if (mutationKeys.length) {
                for (const key of mutationKeys) writeKeys.add(key);
                if (failedWrites || failed && !batch.length) uncertainProviderWrite = true;
              }
              await recordProviderOutcomes(call, batch, outcomes);
              if (!failed && call.function.name.includes("WORKBENCH")) {
                const inspected = new Map<string, Record<string, unknown>>();
                collectSources(parsed, inspected);
                const stdout = (parsed as { data?: { stdout?: string } }).data?.stdout;
                if (stdout) {
                  try { collectSources(JSON.parse(stdout), inspected); } catch {}
                }
                // Workbench output carries no app provenance. Only enrich known IDs.
                for (const map of sources.values()) {
                  for (const [id, record] of inspected) {
                    if (map.has(id)) map.set(id, record);
                  }
                }
              }
              if (!failed && providerResume?.retry && turn === 0)
                card(`provider_${runId}`, { kind: "step", phase: "done", label: "Saved lookup complete" });
              let pending: PendingProviderRecovery | undefined;
              if (failed) {
                const failedTools = failedReadTools(batch, outcomes);
                pending = savedRecovery(call, failedTools, problem, providerResume?.retry && turn === 0 ? providerResume.pending.attempt + 1 : 1, Date.now(), retryDelayMs);
                waiting = pending.id;
                waitingProvider = true;
                const recoveryToolkit = failedTools[0]?.tool_slug ? toolkitOf(failedTools[0].tool_slug) : toolkit;
                const app = recoveryToolkit ? await appFor(recoveryToolkit).catch(() => null) : null;
                card(`provider_${runId}`, {
                  // Existing clients can use ordinary choices; updated mobile renders recovery controls.
                  kind: "choice", phase: "waiting", label: succeeded.length ? "Some steps need attention" : "The app could not finish this step",
                  options: [
                    ...(pending.call ? [{ id: `retry_provider:${pending.id}`, label: "Retry failed lookup", toolkit: recoveryToolkit ?? "provider", ...(pending.retryAt ? { detail: "Wait for the app's rate limit before retrying." } : {}) }] : []),
                    { id: `skip_provider:${pending.id}`, label: "Use available results", toolkit: recoveryToolkit ?? "provider" },
                  ],
                  detail: `${providerProblemCopy[problem]}${uncertainProviderWrite ? " A change may have gone through. Check the app before making it again." : " Your request is saved."}`,
                  name: app?.name, logo: app?.logo, toolkit: recoveryToolkit, resumeRunId: runId,
                  recovery: { id: pending.id, retryable: Boolean(pending.call), attempt: pending.attempt, retryAt: pending.retryAt, partial: succeeded.length > 0 || sources.size > 0 || doneActions.length > 0, uncertainWrite: uncertainProviderWrite, connectionRequired: problem === "authentication" || problem === "permission" },
                });
              }
              messages.push({
                role: "tool", tool_call_id: call.id,
                content: JSON.stringify({
                  // Omit a large duplicate envelope; keep structured outcomes and checkpoint JSON intact.
                  ...(JSON.stringify(parsed ?? null).length <= 80_000 ? { result: parsed } : { resultOmitted: true }),
                  cooperOutcomes: succeeded.map(o => ({ slug: o.slug, result: o.result })),
                  providerReceipts: doneActions.slice(receiptStart),
                  providerWriteKeys: mutationKeys,
                  providerWriteUncertain: uncertainProviderWrite,
                  cooperLookupScopes: scopes,
                  ...(pending ? { pendingProviderRecovery: pending, note: "Wait for the user's recovery choice. Successful steps must not be repeated. Never claim unconfirmed writes succeeded." } : {}),
                }),
              });
            }
          }
          // Tool results cannot carry images, so re-opened files ride in a following turn.
          if (viewed.length)
            messages.push({ role: "user", content: "[Re-opened attachment(s) to inspect.]", attachments: viewed.map((id) => ({ id })), full: true });
          await execution?.checkpoint(null, messages as unknown as Record<string, unknown>[]);
          if (directRideReply && orderedCalls.length === 1) {
            messages.push({ role: "assistant", content: directRideReply });
            send({ choices: [{ delta: { content: directRideReply } }] });
            finishActivity();
            await getDb()
              .update(agentRuns)
              .set({ status: "completed", messages: messages as unknown as Record<string, unknown>[], updatedAt: new Date() })
              .where(eq(agentRuns.id, runId));
            return;
          }
          await getDb()
            .update(agentRuns)
            .set({
              status: waiting
                ? waitingProvider
                  ? "waiting_provider"
                  : waitingAction
                  ? "waiting_action"
                  : waitingBrowser
                  ? "waiting_browser"
                  : waitingChoice
                  ? "waiting_choice"
                  : "waiting"
                : "running",
              pendingToolkit: waiting ?? null,
              messages: messages as unknown as Record<string, unknown>[],
              updatedAt: new Date(),
            })
            .where(eq(agentRuns.id, runId));
          if (waiting) {
            finishActivity("waiting");
            return;
          }
        }
        send({
          error: {
            message: `This request needs more steps. Ask ${mateName} to continue.`,
          },
        });
        await getDb()
          .update(agentRuns)
          .set({ status: "failed", updatedAt: new Date() })
          .where(eq(agentRuns.id, runId));
      } catch (error) {
        if (error instanceof RunHandoffRequested) {
          handoffRequested = true;
          send({ handoff: { reason: error.reason } });
        } else {
          const reason = error instanceof Error ? error.message : String(error);
          if (!signal.aborted) console.error("agent_run_failed", { runId, message: reason });
          finishActivity(signal.aborted && signal.reason instanceof Error && signal.reason.message === "User cancelled" ? "cancelled" : "failed");
          if (!signal.aborted)
            send({
              error: {
                message: `${mateName} couldn’t finish this request. Please try again.`,
              },
            });
          await getDb()
            .update(agentRuns)
            .set({
              status: signal.aborted ? "cancelled" : "failed",
              updatedAt: new Date(),
            })
            .where(eq(agentRuns.id, runId));
        }
      } finally {
        const [saved] = await getDb().select({ status: agentRuns.status }).from(agentRuns).where(eq(agentRuns.id, runId)).catch(() => []);
        if (!handoffRequested && (signal.aborted || !saved?.status.startsWith("waiting"))) await finishBrowsers(runId, userId, signal.aborted || saved?.status === "failed" ? "cancelled" : "completed", card).catch(() => {});
        if (!cancelled) controller.close();
      }
    },
    cancel() {
      cancelled = true;
    },
  });
  return new Response(body, {
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache",
    },
  });
}
