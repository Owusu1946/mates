import {
  agentInstructions as instructions,
  lookupInstructions,
  resultInstructions,
} from "./chat-instructions.js";
import { browserInstructions, browserTools } from "./browser.js";
import { getIntegrationSession, getIntegrationTools, listApps } from "./integrations.js";
import { shoppingInstructions } from "./shopping.js";
import { scheduleContext, scheduleInstructions, scheduleTool } from "./scheduling.js";
import {
  buildPromptMessages,
  isTravelConversation,
  isTrivialChatMessage,
  sortToolsByName,
} from "./agent-prompt.js";
import {
  forcedSearch,
  webReadTool,
  webSearchConfigured,
  webSearchInstructions,
  webSearchTool,
} from "./web-search.js";
import { isScreenShare, SCREEN_CONTEXT } from "./vision.js";
import { pointScreenTool } from "./screen-point.js";
import { reminderTool } from "./reminders.js";
import { askFriendTool, findTimeTool } from "./mate-requests.js";
import { joinMeetingTool, meetingsConfigured } from "./meetings.js";
import { codingAvailable, shipCodeTool } from "./code-runs.js";
import { projectCodeTool, projectCreateTool, projectListTool, projectsAvailable } from "./code-projects.js";
import { previewActTool, previewSnapshotTool, previewTool } from "./code-previews.js";
import { publishTool } from "./code-sites.js";
import { vercelConfigured } from "./vercel.js";
import { computerUseTool } from "./computer-goals.js";
import { computerAvailableFor } from "./computers.js";
import { deckContext, deckTool, decksEnabled, editDeckTool } from "./decks.js";
import {
  createPageTool,
  pageContext,
  pageInstructions,
  pagesEnabled,
  pagesOffInstructions,
  updatePageTool,
} from "./pages.js";
import { savePageDataTool } from "./page-apps-data.js";
import {
  appContext,
  pageAppInstructions,
  pageAppsEnabled,
  readHtmlTool,
  showHtmlTool,
  updateHtmlTool,
} from "./page-apps.js";
import { createGroupTool, createMateTool } from "./crew-tools.js";
import { assembleTeamTool, liveMission, missionContext, missionNoteTool } from "./missions.js";
import { checkWithMateTool, memoryContext, memoryTool } from "./memory.js";
import { recallContext, recallTool } from "./recall.js";
import { planInstructions } from "./plans.js";
import { playbookContext } from "./playbooks.js";
import { embedOne } from "./embeddings.js";
import { attachmentMeta, chatAttachmentsContext } from "./attachments.js";
import { choiceTool, presentationTool } from "./workflow-results.js";
import { watchInstructions, watchTool, watchTriggersTool } from "./watches.js";
import { habitReplyTool, nudgeContext, pendingNudge } from "./habits/nudges.js";
import { ridesTool } from "./mcp/rides-tool.js";
import { ridesEnabled } from "./mcp/ride-conversation.js";
import type { AgentRequest, ModelMessage } from "./agent-types.js";
import { initializeAgentSession } from "./agent-resume.js";
const viewAttachmentTool = {
  type: "function",
  function: {
    name: "cooper_view_attachment",
    description:
      "Look again, in full detail, at a photo or file the user shared earlier in this chat. Use when the saved description is not enough to answer.",
    parameters: {
      type: "object",
      properties: {
        id: { type: "string", description: "The attachment id from the shared-files list." },
      },
      required: ["id"],
      additionalProperties: false,
    },
  },
};
const DEFAULT_PREAMBLE = "You are a clear, thoughtful personal assistant in the Mates app.";
const computerInstructions = `The user's own computer (computer_use) is for work a person would do at a desk: websites that need clicking, signing in, forms, many steps or downloads, and making files (spreadsheets, documents). Prefer web_search and web_read for reading public pages, and connected-app tools for anything an app's API does. Give computer_use one clear goal with every detail it needs. It runs in the background while the user can watch; never say it's done until its result arrives.`;
const connectTool = {
  type: "function",
  function: {
    name: "cooper_connect_app",
    description:
      "Show a native connection card when an app needed for the user's request is not connected. Pauses until connected; it does not execute or complete the original task.",
    parameters: {
      type: "object",
      properties: {
        toolkit: {
          type: "string",
          description:
            "Exact toolkit slug from app discovery, e.g. gmail. Do not pass an app name or URL.",
        },
        reason: {
          type: "string",
          description:
            "One short sentence explaining why this app is needed for the user's current task.",
        },
      },
      required: ["toolkit", "reason"],
      additionalProperties: false,
    },
  },
};
export async function prepareAgentRun({
  turns,
  signal,
  userId,
  resumeRunId,
  choice,
  execution,
}: AgentRequest) {
  signal = AbortSignal.any([signal, AbortSignal.timeout(10 * 60_000)]);

  const lastUserText = turns.filter((t) => t.role === "user").at(-1)?.content ?? "";
  const lastUserTurn = turns.filter((t) => t.role === "user").at(-1);
  const previousAssistantText =
    turns
      .slice(
        0,
        turns.findLastIndex((t) => t.role === "user"),
      )
      .filter((t) => t.role === "assistant")
      .at(-1)?.content ?? "";

  let trivialMessage =
    !resumeRunId &&
    isTrivialChatMessage(lastUserText, previousAssistantText) &&
    !lastUserTurn?.attachments?.length;
  const queryVector = lastUserText.trim()
    ? embedOne(lastUserText, undefined, { userId, source: "embed", ref: execution?.runId }).catch(
        () => null,
      )
    : Promise.resolve(null);

  const webOn = webSearchConfigured();
  const ridesOn = ridesEnabled() && isTravelConversation(turns);
  const forced = forcedSearch(lastUserText);
  const lastUserIndex = turns.findLastIndex((t) => t.role === "user");
  const modelTurns = forced.forced
    ? turns.map((t, i) =>
        i === lastUserIndex ? { ...t, content: forced.text || "Search the web for this." } : t,
      )
    : turns;

  const mateName = execution?.speaker?.name ?? "Your mate";
  let [session, nudge, computerOn] = await Promise.all([
    getIntegrationSession(userId),
    resumeRunId ? null : pendingNudge(userId, execution?.chatId).catch(() => null),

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
    ...(ridesOn
      ? [
          {
            name: "rides",
            text: [
              "Use cooper_rides for ride-price requests, trotro or public-transport requests, and directions between named places, including ordinary wording like 'How do I get from A to B?'. Use mode best unless the user asks only for rides or only for transit. Use service passenger by default. Use service delivery only when the user explicitly requests sending an item or comparing delivery/courier quotes; never mix delivery quotes into passenger options. Delivery compares only returned courier quotes, not public transit, and cannot book or arrange delivery.",
              "For distance-only questions, answer normally and offer to check rides. Infer Ghana or Great Britain only when the named places make the country clear; otherwise ask one short country question.",
              "If the user explicitly asks to use their current location, pass 'here' as the starting place so the app can offer location sharing; never claim to know their location. Resolve home or work from known memory only when clear; otherwise ask.",
              "Do not guess a pickup, prices, or availability. If Sail returns place choices, ask one concise question using only those choices and wait; do not repeat the tool call or invent alternatives.",
              "Only present ride or transit options when Sail provides a numeric price and currency. Omit unpriced trotro or public-transport results without mentioning that they were unavailable. Keep the chat reply to a short takeaway from priced options; the card contains the breakdown.",
              "Sail gives estimates and cannot book rides. Do not claim that a ride is booked.",
            ].join(" "),
          },
        ]
      : []),
  ];
  const stableInstructions = stableInstructionBlocks.map((block) => block.text).join("\n");
  let messages = buildPromptMessages({
    stableInstructions,
    stableUserContext: execution?.preamble ?? DEFAULT_PREAMBLE,
    turns: modelTurns,
    volatileContext: [],
  }) as ModelMessage[];
  const resumed = await initializeAgentSession({
    turns,
    signal,
    userId,
    resumeRunId,
    choice,
    execution,
    session,
    messages,
  });
  if (resumed instanceof Response) return resumed;
  ({ session, messages } = resumed);
  const { runId, providerResume, planResume, approvalResume } = resumed;
  const query = await queryVector;

  const [memory, mission, composioTools, connectedApps, shared, deck, page, liveApp, screenShared] =
    await Promise.all([
      memoryContext(userId, query, execution?.speaker ?? null, {
        live: execution?.live ?? false,
      }).catch(() => ({ enabled: false as const, context: null, settings: null, crew: 0 })),
      execution?.boardTask ? null : liveMission(userId, execution?.chatId).catch(() => null),
      trivialMessage ? [] : getIntegrationTools(userId, session).catch(() => []),
      trivialMessage
        ? Promise.resolve({ apps: [], nextCursor: null })
        : listApps(session, { connected: true }),
      execution?.chatId ? chatAttachmentsContext(userId, execution.chatId).catch(() => null) : null,
      deckContext(userId, execution?.chatId ?? null).catch(() => null),
      pageContext(userId, execution?.chatId ?? null).catch(() => null),
      appContext(userId, execution?.chatId ?? null).catch(() => null),

      Promise.all(
        (lastUserTurn?.attachments ?? []).map((ref) =>
          attachmentMeta(userId, ref.id).catch(() => null),
        ),
      ).then((metas) => isScreenShare(metas.flatMap((meta) => meta?.name ?? []))),
    ]);
  const recallOn = memory.enabled && memory.settings.historyRecall;

  const [recalled, playbook] = await Promise.all([
    recallOn && !trivialMessage
      ? recallContext(userId, query, execution?.chatId).catch(() => null)
      : null,
    !trivialMessage
      ? playbookContext(connectedApps.apps.map((app) => app.slug)).catch(() => null)
      : null,
  ]);
  const tools = trivialMessage
    ? []
    : sortToolsByName([
        ...composioTools.filter(
          (tool) =>
            tool.type === "function" && tool.function.name !== "COMPOSIO_MANAGE_CONNECTIONS",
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

        ...(codingAvailable() ? [shipCodeTool] : []),
        ...(projectsAvailable() ? [projectCreateTool, projectListTool, projectCodeTool, previewTool, previewSnapshotTool, previewActTool, ...(vercelConfigured() ? [publishTool] : [])] : []),
        ...(computerOn ? [computerUseTool] : []),
        ...(decksEnabled() ? [deckTool, editDeckTool] : []),
        ...(pagesEnabled() ? [createPageTool, updatePageTool] : []),
        ...(pageAppsEnabled()
          ? [showHtmlTool, updateHtmlTool, readHtmlTool, savePageDataTool]
          : []),
        ...(mission ? [missionNoteTool] : []),
        ...(memory.enabled ? [memoryTool] : []),
        ...(memory.enabled && memory.crew > 1 && execution?.speaker ? [checkWithMateTool] : []),
        ...(recallOn ? [recallTool] : []),
        ...(webOn
          ? [
              webSearchTool,
              webReadTool,
              ...browserTools.filter((tool) => tool.function.name !== "browser_search"),
            ]
          : browserTools),
      ]);
  const toolNames = new Set(
    tools.map((tool) => (tool as { function: { name: string } }).function.name),
  );
  if (!trivialMessage)
    messages.push({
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
    instructionChars: Object.fromEntries(
      stableInstructionBlocks.map((block) => [block.name, block.text.length]),
    ),
    conversationChars: messages.reduce(
      (total, message) => total + (message.content?.length ?? 0),
      0,
    ),
    toolSchemaChars: JSON.stringify(tools).length,
    toolSchemaCharsByName: Object.fromEntries(
      tools.map((tool) => {
        const name = (tool as { function?: { name?: string } }).function?.name ?? "unnamed";
        return [name, JSON.stringify(tool).length];
      }),
    ),
    toolCount: tools.length,
  });

  return {
    mission,
    turns,
    signal,
    userId,
    resumeRunId,
    execution,
    mateName,
    trivialMessage,
    forced,
    webOn,
    ridesOn,
    lastUserIndex,
    session,
    nudge,
    messages,
    runId,
    providerResume,
    planResume,
    approvalResume,
    memory,
    tools,
    toolNames,
  };
}

export type PreparedAgentRun = Exclude<Awaited<ReturnType<typeof prepareAgentRun>>, Response>;
