import { measureOperation } from "./performance.js";
import { reminderReceipt } from "./action-receipts.js";
import { scopeForToolkit, lookupResultState, lookupResultCopy } from "./lookup-scope.js";
import { and, eq } from "drizzle-orm";
import { getDb } from "./db/client.js";
import { browserSessions } from "./db/schema.js";
import { executeBrowser, browserCard } from "./browser.js";
import { getApp, type WorkflowCard } from "./integrations.js";
import { routineSpecSchema, scheduleRoutine } from "./scheduling.js";
import { activityLabel } from "./action-policy.js";
import { executeWebTool, READ_LIMIT, SEARCH_LIMIT } from "./web-search.js";
import { parsePointScreen, pointLabel } from "./screen-point.js";
import { runReminderTool } from "./reminders.js";
import { runAskFriendTool, runFindTimeTool } from "./mate-requests.js";
import { runJoinMeeting } from "./meetings.js";
import { startCodeRun } from "./code-runs.js";
import { createProject, findProject, listProjects, startProjectRun } from "./code-projects.js";
import { publishAnswer, publishSite } from "./code-sites.js";
import { browse, startPreview } from "./code-previews.js";
import { startComputerGoal } from "./computer-goals.js";
import { startDeck, startDeckEditFromChat } from "./decks.js";
import { startPage, startPageUpdateFromChat } from "./pages.js";
import { savePageData } from "./page-apps-data.js";
import { dropDraft } from "./page-drafts.js";
import { pageAppsEnabled, readApp, showApp, updateApp } from "./page-apps.js";
import { mateCard, runCreateGroup, runCreateMate } from "./crew-tools.js";
import { assembleTeam, type AssembledTeam, runMissionNote, teamCard } from "./missions.js";
import { gradientOf } from "./mates.js";
import { checkWithMate, memoryCard, runMemoryTool } from "./memory.js";
import { runRecall } from "./recall.js";
import { attachmentMeta, attachmentToChat } from "./attachments.js";
import { resultSchema, collectSources, groundedItems } from "./workflow-results.js";
import { runWatchTool, watchTriggers } from "./watches.js";
import { runHabitReply } from "./habits/nudges.js";
import { rideCard } from "./mcp/ride-card.js";
import { executeRideConversation, rideResultReply } from "./mcp/ride-conversation.js";
import { recordUsage } from "./usage/record.js";
import type { ToolCall } from "./agent-types.js";
import type { AgentRuntime } from "./agent-runtime.js";
import type { AgentOutput } from "./agent-output.js";

export type ToolBatch = {
  turn: number;
  viewed: string[];
  waiting?: string;
  waitingChoice: boolean;
  waitingBrowser: boolean;
  waitingAction: boolean;
  waitingProvider: boolean;
  directRideReply?: string;
};

type NativeToolContext = {
  run: AgentRuntime;
  events: AgentOutput;
  turnState: ToolBatch;
  call: ToolCall;
  args: Record<string, unknown>;
};
export async function runNativeTool(
  run: AgentRuntime,
  events: AgentOutput,
  turnState: ToolBatch,
  call: ToolCall,
  args: Record<string, unknown>,
) {
  if (call.function.name === "cooper_habit_reply" && !run.nudge) return false;
  const handler =
    nativeTools.get(call.function.name) ??
    (call.function.name.startsWith("browser_") ? handleBrowser : undefined);
  if (!handler) return false;
  await handler({ run, events, turnState, call, args });
  return true;
}
const nativeTools = new Map<string, (context: NativeToolContext) => Promise<void>>([
  ["cooper_rides", handleRides],
  ["cooper_assemble_team", handleAssembleTeam],
  ["cooper_create_mate", handleCreateMate],
  ["cooper_create_group", handleCreateGroup],
  ["cooper_ship_code", handleShipCode],
  ["cooper_project_create", handleProjectCreate],
  ["cooper_project_list", handleProjectList],
  ["cooper_project_code", handleProjectCode],
  ["cooper_project_preview", handleProjectPreview],
  ["cooper_project_publish", handleProjectPublish],
  ["preview_snapshot", handlePreviewBrowser],
  ["preview_act", handlePreviewBrowser],
  ["computer_use", handleComputerUse],
  ["cooper_make_deck", handleMakeDeck],
  ["cooper_edit_deck", handleMakeDeck],
  ["cooper_create_page", handleCreatePage],
  ["cooper_update_page", handleCreatePage],
  ["cooper_show_html", handleShowHtml],
  ["cooper_update_html", handleShowHtml],
  ["cooper_save_page_data", handleSavePageData],
  ["cooper_read_html", handleReadHtml],
  ["cooper_mission_note", handleMissionNote],
  ["cooper_join_meeting", handleJoinMeeting],
  ["cooper_ask_friend", handleAskFriend],
  ["cooper_find_time", handleAskFriend],
  ["cooper_set_reminder", handleSetReminder],
  ["cooper_recall", handleRecall],
  ["cooper_memory", handleMemory],
  ["cooper_check_with_mate", handleCheckWithMate],
  ["cooper_point_screen", handlePointScreen],
  ["cooper_view_attachment", handleViewAttachment],
  ["cooper_watch", handleWatch],
  ["cooper_habit_reply", handleHabitReply],
  ["cooper_watch_triggers", handleWatchTriggers],
  ["cooper_schedule_draft", handleScheduleDraft],
  ["web_search", handleWebSearch],
  ["web_read", handleWebSearch],
  ["cooper_show_results", handleShowResults],
  ["cooper_choose_app", handleChooseApp],
  ["cooper_connect_app", handleConnectApp],
]);

async function handleRides({ run, events, turnState, call, args }: NativeToolContext) {
  if (!run.ridesOn) {
    run.messages.push({
      role: "tool",
      tool_call_id: call.id,
      content: JSON.stringify({ error: "Ride information is unavailable." }),
    });
    return;
  }
  events.activity(activityLabel("cooper_rides"));
  let resolvedTrip: Parameters<typeof rideCard>[3];
  const result = await measureOperation(
    { stage: "rides_lookup", flow: "rides", ref: run.execution?.runId ?? run.runId },
    () =>
      executeRideConversation(args, {
        signal: run.signal,
        onResolvedTrip: (trip) => {
          resolvedTrip = trip;
        },
        onSailCall: () => {
          void recordUsage({
            userId: run.userId,
            source: "rides",
            provider: "sail",
            costMicros: 0,
            ref: run.execution?.runId,
            key: `rides:${run.runId}:${call.id}`,
          });
        },
      }),
    (result) => ("error" in result ? "error" : "needs" in result ? "waiting" : "ok"),
  );
  const state = rideCard(args, result, run.turns[run.lastUserIndex]?.content ?? "", resolvedTrip);
  if (state) events.card(call.id, state);
  if (state?.kind === "rides" && "provider" in result) {
    turnState.directRideReply = rideResultReply(result);
  }
  const displayHint =
    state?.kind === "rides"
      ? "Travel options are displayed in a card. Summarize briefly without repeating every row."
      : state?.kind === "ride_location"
        ? "A location-sharing card is displayed. The user may use it or type a starting place; the location is not yet known."
        : undefined;
  run.messages.push({
    role: "tool",
    tool_call_id: call.id,
    content: JSON.stringify({ ...result, ...(displayHint ? { displayHint } : {}) }),
  });
  if ("needs" in result) run.state.rideNeedsClarification = true;
}

async function handleAssembleTeam({ run, events, call, args }: NativeToolContext) {
  events.activity(activityLabel("cooper_assemble_team"));
  const result: AssembledTeam = run.execution?.speaker
    ? await assembleTeam(run.userId, run.execution.speaker, args).catch(() => ({
        ok: false,
        error: "The team couldn't be assembled. Try again.",
      }))
    : { ok: false, error: "Teams can be assembled from a mate's chat." };
  if (result.ok) {
    events.card(call.id, teamCard(result));
    run.messages.push({
      role: "tool",
      tool_call_id: call.id,
      content: JSON.stringify({
        ok: true,
        group: result.group.name,
        members: result.members.map((m) => m.name),
        ...(result.skipped
          ? { note: `${result.skipped} member(s) couldn't be added (mate limit or name reuse).` }
          : {}),
        next: "The team has started working in its own group chat. Tell the user briefly and that they can follow along there; don't start the work here.",
      }),
    });
  } else
    run.messages.push({
      role: "tool",
      tool_call_id: call.id,
      content: JSON.stringify({ error: result.error }),
    });
}

async function handleCreateMate({ run, events, call, args }: NativeToolContext) {
  events.activity(activityLabel("cooper_create_mate"));
  const result = await runCreateMate(run.userId, args).catch(
    () => ({ ok: false, error: "The mate couldn't be created. Try again." }) as const,
  );
  if (result.ok) {
    events.card(call.id, mateCard(result.mate));
    run.messages.push({
      role: "tool",
      tool_call_id: call.id,
      content: JSON.stringify({
        ok: true,
        mate: result.mate.name,
        role: result.mate.roleDescription,
        next: `${result.mate.name} is ready in their own chat and has been briefed on what the crew knows about the user. Tell the user in one or two sentences what ${result.mate.name} can help with; don't start that work here.`,
      }),
    });
  } else
    run.messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(result) });
}

async function handleCreateGroup({ run, events, call, args }: NativeToolContext) {
  events.activity(activityLabel("cooper_create_group"));
  const result = run.execution?.speaker
    ? await runCreateGroup(run.userId, run.execution.speaker, args).catch(
        () => ({ ok: false, error: "The group couldn't be created. Try again." }) as const,
      )
    : ({ ok: false, error: "Groups can be created from a mate's chat." } as const);
  if (result.ok) {
    events.card(call.id, teamCard(result, false));
    run.messages.push({
      role: "tool",
      tool_call_id: call.id,
      content: JSON.stringify({
        ok: true,
        group: result.group.name,
        members: result.members.map((m) => m.name),
        next: "The group is ready. Tell the user briefly that they can open it to talk to everyone there; no work has started.",
      }),
    });
  } else
    run.messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(result) });
}

async function handleShipCode({ run, events, call, args }: NativeToolContext) {
  events.activity(activityLabel("cooper_ship_code"));
  const result = await startCodeRun(run.userId, run.execution?.chatId ?? null, args).catch(() => ({
    error: "The computer couldn’t start. Try again in a moment.",
  }));
  if ("card" in result && result.card) {
    events.card(`code_${result.runId}`, result.card);
    run.messages.push({
      role: "tool",
      tool_call_id: call.id,
      content: JSON.stringify({
        started: true,
        repo: result.repo,
        branch: result.branch,
        runId: result.runId,
        next: "The work continues in the background and a pull request will follow. Tell the user in one short sentence; don't describe steps.",
      }),
    });
  } else {
    if ("needsGitHub" in result && result.needsGitHub)
      events.card(call.id, {
        kind: "github",
        phase: "waiting",
        label: "Connect GitHub",
        github: { mate: run.execution?.speaker?.name ?? "your mate" },
      });
    run.messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(result) });
  }
}

async function handleProjectCreate({ run, call, args }: NativeToolContext) {
  const result = await createProject(run.userId, args).catch(() => ({ error: "The project couldn’t be created. Try again in a moment." }));
  run.messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(result) });
}

async function handleProjectList({ run, call }: NativeToolContext) {
  const projects = await listProjects(run.userId).catch(() => null);
  run.messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(projects ? { projects } : { error: "The projects couldn’t be read right now." }) });
}

async function handleProjectCode({ run, events, call, args }: NativeToolContext) {
  events.activity(activityLabel("cooper_project_code"));
  const result = await startProjectRun(run.userId, run.execution?.chatId ?? null, args).catch(() => ({
    error: "The computer couldn’t start. Try again in a moment.",
  }));
  if ("card" in result && result.card) {
    events.card(`code_${result.runId}`, result.card);
    run.messages.push({
      role: "tool",
      tool_call_id: call.id,
      content: JSON.stringify({
        started: true,
        project: result.project.name,
        runId: result.runId,
        next: "The work continues in the background and is saved to the project when it's done. Tell the user in one short sentence; don't describe steps.",
      }),
    });
  } else {
    run.messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(result) });
  }
}

async function handleProjectPreview({ run, events, call, args }: NativeToolContext) {
  events.activity(activityLabel("cooper_project_preview"));
  const result = await startPreview(run.userId, args, { wait: true }).catch(() => ({ error: "The app couldn’t start. Try again in a moment." }));
  const content =
    "preview" in result && result.preview.status === "live" && result.preview.place === "device"
      ? { live: true, project: result.project, place: "their computer", link: result.preview.link, next: "It's open in a Mates window on their computer. Tell them in one short sentence; the link works only on that computer." }
      : "preview" in result && result.preview.status === "live"
        ? { live: true, project: result.project, link: result.preview.link, until: result.preview.endsAt, next: "Give the user the link as a markdown link. It's private to them and works for 30 minutes." }
        : "preview" in result
          ? { live: false, project: result.project, status: result.preview.status, error: result.preview.error }
          : result;
  run.messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(content) });
}

async function handleProjectPublish({ run, events, call, args }: NativeToolContext) {
  events.activity(activityLabel("cooper_project_publish"));
  const project = await findProject(run.userId, String(args.project ?? ""));
  if (!project) {
    run.messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify({ error: "Which project? Use cooper_project_list to find it." }) });
    return;
  }
  const name = typeof args.name === "string" && args.name.trim() ? args.name : undefined;
  const result = await publishSite(run.userId, project.id, { name, chatId: run.execution?.chatId ?? null }).catch(() => ({ error: "Publishing couldn’t start. Try again in a moment." }));
  run.messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(publishAnswer(project.name, result)) });
}

async function handlePreviewBrowser({ run, events, turnState, call, args }: NativeToolContext) {
  events.activity(activityLabel(call.function.name));
  const result = await browse(run.userId, args).catch(() => ({ error: "The browser couldn’t reach the app. Try again in a moment." }));
  if ("error" in result) {
    run.messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(result) });
    return;
  }
  // A screenshot reaches the mate the way an opened attachment does: in the next message.
  let shown = false;
  if (result.screenshot) {
    const id = await attachmentToChat(run.userId, run.execution?.chatId ?? null, { name: "app-screenshot.png", contentType: "image/png", bytes: result.screenshot }).catch(() => null);
    if (id) {
      turnState.viewed.push(id);
      shown = true;
    }
  }
  run.messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(shown ? { ...result.answer, screenshot: "The screenshot follows in the next message." } : result.answer) });
}

async function handleComputerUse({ run, events, call, args }: NativeToolContext) {
  events.activity(activityLabel("computer_use"));
  const result = await startComputerGoal(
    run.userId,
    run.execution?.chatId ?? null,
    run.execution?.speaker?.id ?? null,
    args,
  ).catch((error: unknown) => {
    if (error instanceof Error && error.name === "UsageLimitError") return { error: error.message };
    console.error("computer_goal_start_failed", {
      runId: run.runId,
      message: error instanceof Error ? error.message.slice(0, 500) : String(error),
    });
    return { error: "The computer couldn’t start. Try again in a moment." };
  });
  if ("card" in result && result.card) {
    events.card(`computer_${result.goalId}`, result.card);
    run.messages.push({
      role: "tool",
      tool_call_id: call.id,
      content: JSON.stringify({
        started: true,
        goalId: result.goalId,
        next:
          result.place === "pc"
            ? "The work continues on the user's own PC, in the background; the result arrives as a new message. Tell the user in one short sentence; don't describe steps or claim anything is done."
            : "The work continues on the user's computer, which they can watch live; the result arrives as a new message. Tell the user in one short sentence; don't describe steps or claim anything is done.",
      }),
    });
  } else
    run.messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(result) });
}

async function handleMakeDeck({ run, events, call, args }: NativeToolContext) {
  const making = call.function.name === "cooper_make_deck";
  events.activity(activityLabel(call.function.name));
  const result = await (
    making
      ? startDeck(run.userId, run.execution?.chatId ?? null, run.execution?.speaker ?? null, args)
      : startDeckEditFromChat(run.userId, run.execution?.chatId ?? null, args)
  ).catch((error: unknown) => {
    console.error("deck_start_failed", {
      message: error instanceof Error ? error.message : String(error),
    });
    return { error: "The deck couldn’t start. Try again in a moment." };
  });
  if ("card" in result && result.card) {
    events.card(`deck_${result.deckId}_${call.id}`, result.card);
    run.messages.push({
      role: "tool",
      tool_call_id: call.id,
      content: JSON.stringify({
        started: true,
        deckId: result.deckId,
        next: making
          ? "The deck is being made in the background and appears in the chat as it's built. Tell the user in one short sentence; don't list the slides."
          : "The change is being made; the deck card updates when it's done. Tell the user in one short sentence.",
      }),
    });
  } else
    run.messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(result) });
}

async function handleCreatePage({ run, events, call, args }: NativeToolContext) {
  const making = call.function.name === "cooper_create_page";
  events.activity(activityLabel(call.function.name));
  const result = await (
    making
      ? startPage(
          run.userId,
          run.execution?.chatId ?? null,
          run.execution?.speaker?.id ?? null,
          args,
        )
      : startPageUpdateFromChat(run.userId, run.execution?.chatId ?? null, args)
  ).catch((error: unknown) => {
    console.error("page_start_failed", {
      message: error instanceof Error ? error.message : String(error),
    });
    return { error: "The page couldn’t start. Try again in a moment." };
  });
  if ("card" in result && result.card) {
    events.card(`page_${result.pageId}_${call.id}`, result.card);
    run.messages.push({
      role: "tool",
      tool_call_id: call.id,
      content: JSON.stringify({
        started: true,
        pageId: result.pageId,
        next: making
          ? "The page is being made in the background and appears in the chat as it's built. Tell the user in one short sentence; don't describe its contents."
          : "The change is being checked and made; the page card updates when it's done (if nothing needed changing, nothing changes). Tell the user in one short sentence.",
      }),
    });
  } else
    run.messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(result) });
}

async function handleShowHtml({ run, events, call, args }: NativeToolContext) {
  const showing = call.function.name === "cooper_show_html";
  events.activity(showing ? "Building the page" : "Updating the page");
  const result = await (
    showing
      ? showApp(run.userId, run.execution?.chatId ?? null, run.execution?.speaker?.id ?? null, args)
      : updateApp(run.userId, run.execution?.chatId ?? null, args)
  ).catch((error: unknown) => {
    console.error("page_app_failed", {
      message: error instanceof Error ? error.message : String(error),
    });
    return { error: "The page couldn’t be saved. Try again in a moment." };
  });
  if ("card" in result) {
    const draft = events.drafts.get(call.id);
    if (draft) await draft.saving;
    const cardId = showing
      ? `page_call_${call.id}`
      : (events.pageCards.get(result.pageId) ?? `page_${result.pageId}`);
    events.pageCards.set(result.pageId, cardId);
    events.card(cardId, result.card);
    if (draft) void dropDraft(events.draftIdOf(call.id));
    run.messages.push({
      role: "tool",
      tool_call_id: call.id,
      content: JSON.stringify(
        result.designWarnings.length
          ? {
              shown: true,
              pageId: result.pageId,
              designWarnings: result.designWarnings,
              next: "It's in the chat, but it reads as default design. Fix each warning now with cooper_update_html edits (read it first with cooper_read_html), unless the user asked for that look; then say in one short sentence what it does.",
            }
          : {
              shown: true,
              pageId: result.pageId,
              next: "It's in the chat now. Say in one short sentence what it does; don't paste its code.",
            },
      ),
    });
  } else {
    const draft = events.drafts.get(call.id);
    if (draft) {
      await draft.saving;
      events.card(`page_call_${call.id}`, {
        kind: "page",
        phase: "error",
        label: "The page couldn’t be made",
        page: {
          pageId: "",
          title: "The page couldn’t be made",
          emoji: null,
          status: "failed",
          built: 0,
          total: 0,
          version: 0,
          sections: [],
          shared: false,
          format: "app",
          updatedAt: new Date().toISOString(),
          error: result.error,
        },
      });
      void dropDraft(events.draftIdOf(call.id));
    }
    run.messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(result) });
  }
}

async function handleSavePageData({ run, events, call, args }: NativeToolContext) {
  events.activity("Updating the page's data");
  const result = await savePageData(run.userId, run.execution?.chatId ?? null, args).catch(() => ({
    error: "Couldn’t save the page's data.",
  }));
  run.messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(result) });
}

async function handleReadHtml({ run, call, args }: NativeToolContext) {
  run.messages.push({
    role: "tool",
    tool_call_id: call.id,
    content: JSON.stringify(
      await readApp(run.userId, run.execution?.chatId ?? null, args).catch(() => ({
        error: "Couldn’t read the page.",
      })),
    ),
  });
}

async function handleMissionNote({ run, events, call, args }: NativeToolContext) {
  events.activity(activityLabel("cooper_mission_note"));
  const result = run.mission
    ? await runMissionNote(run.mission.id, run.execution?.speaker?.id, args).catch(() => ({
        error: "Notes are unavailable right now.",
      }))
    : { error: "There is no live mission in this chat." };

  if ("saved" in result && run.execution?.chatId)
    events.card(`note_${call.id}`, {
      kind: "note",
      phase: "done",
      label: String(result.saved),
      note: {
        title: String(result.saved),
        version: Number(result.version),
        author: run.execution.speaker?.name ?? "A mate",
        chatId: run.execution.chatId,
      },
    });
  run.messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(result) });
}

async function handleJoinMeeting({ run, events, call, args }: NativeToolContext) {
  events.activity("Joining the meeting");
  const result = await runJoinMeeting(run.userId, run.execution?.speaker?.id, args, {
    timezone: run.execution?.timezone,
    runId: run.execution?.runId,
  });
  run.messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(result) });
}

async function handleAskFriend({ run, events, call, args }: NativeToolContext) {
  events.activity(activityLabel(call.function.name));
  const toolContext = {
    mateId: run.execution?.speaker?.id ?? null,
    chatId: run.execution?.chatId ?? null,
    timezone: run.execution?.timezone,
  };
  const result =
    call.function.name === "cooper_find_time"
      ? await runFindTimeTool(run.userId, args, toolContext)
      : await runAskFriendTool(run.userId, args, toolContext);
  if (result.ok) {
    events.card(call.id, result.card);
    run.messages.push({
      role: "tool",
      tool_call_id: call.id,
      content: JSON.stringify(result.summary),
    });
  } else
    run.messages.push({
      role: "tool",
      tool_call_id: call.id,
      content: JSON.stringify({
        error: result.error,
        ...("notFriend" in result && result.notFriend ? { notFriend: true } : {}),
      }),
    });
}

async function handleSetReminder({ run, events, call, args }: NativeToolContext) {
  events.activity(activityLabel("cooper_set_reminder"));
  const result = await measureOperation(
    { stage: "reminder_write", flow: "reminder", ref: run.execution?.runId ?? run.runId },
    () => runReminderTool(run.userId, run.execution?.chatId ?? null, args),
    (result) => ("error" in result ? "error" : "ok"),
  );
  const reminder = "reminder" in result ? result.reminder : undefined;
  if (reminder) {
    const receipt = reminderReceipt(call.id, reminder, run.execution?.timezone);
    events.recordAction(receipt);
    run.messages.push({
      role: "tool",
      tool_call_id: call.id,
      content: JSON.stringify({
        ok: true,
        remindAt: reminder.remindAt,
        providerReceipts: [receipt],
      }),
    });
  } else {
    const receipt: (typeof events.doneActions)[number] = {
      id: call.id,
      kind: "reminder",
      app: "Reminder",
      title: "Reminder not confirmed",
      status: "failed",
      verification: "unconfirmed",
      details: [],
      error: "The reminder was not confirmed. Check your reminders before trying again.",
    };
    events.recordAction(receipt);
    run.messages.push({
      role: "tool",
      tool_call_id: call.id,
      content: JSON.stringify({ ...result, providerReceipts: [receipt] }),
    });
  }
}

async function handleRecall({ run, call, args }: NativeToolContext) {
  const result = await runRecall(run.userId, args.query).catch(() => ({
    error: "Earlier chats are unavailable right now.",
  }));
  run.messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(result) });
}

async function handleMemory({ run, events, call, args }: NativeToolContext) {
  const { result, change } = await runMemoryTool(
    run.userId,
    run.execution?.chatId,
    args,
    run.execution?.speaker?.id,
  ).catch(() => ({ result: { error: "Memory is unavailable right now." }, change: undefined }));
  if (change) events.card(call.id, memoryCard(change));
  run.messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(result) });
}

async function handleCheckWithMate({ run, events, call, args }: NativeToolContext) {
  const checked = await checkWithMate(run.userId, run.execution?.speaker?.id, args).catch(
    () => ({ ok: false, error: "That mate's notes are unavailable right now." }) as const,
  );
  if (checked.ok) {
    events.card(call.id, {
      kind: "consult",
      phase: "done",
      label: `Checked with ${checked.mate.name}`,
      consult: {
        mate: {
          id: checked.mate.id,
          name: checked.mate.name,
          color: checked.mate.color,
          shape: checked.mate.shape,
          gradient: gradientOf(checked.mate.color),
        },
        question: checked.question,
        found: checked.notes.length,
      },
    });
    run.messages.push({
      role: "tool",
      tool_call_id: call.id,
      content: JSON.stringify({
        mate: checked.mate.name,
        knows: checked.notes.length ? checked.notes : "Nothing on this yet.",
        shared: checked.shared,
        note: `These are ${checked.mate.name}'s own notes about the user. Say you checked with ${checked.mate.name} when you use them.`,
      }),
    });
  } else
    run.messages.push({
      role: "tool",
      tool_call_id: call.id,
      content: JSON.stringify({ error: checked.error }),
    });
}

async function handlePointScreen({ run, events, call, args }: NativeToolContext) {
  const point = parsePointScreen(args);
  if ("error" in point)
    run.messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(point) });
  else {
    events.card(call.id, {
      kind: "screen_marks",
      phase: "done",
      label: pointLabel(point),
      screen: point,
    });
    run.messages.push({
      role: "tool",
      tool_call_id: call.id,
      content: JSON.stringify({
        shown: true,
        note: point.steps.length
          ? "The steps are on the user's screen; they walk them with Next. List the same steps briefly in your answer."
          : "The rings are on the user's screen now. Say in a few words what you marked; never mention ids or coordinates.",
      }),
    });
  }
}

async function handleViewAttachment({ run, turnState, call, args }: NativeToolContext) {
  const meta = await attachmentMeta(run.userId, String(args.id ?? "")).catch(() => null);
  if (meta) turnState.viewed.push(meta.id);
  run.messages.push({
    role: "tool",
    tool_call_id: call.id,
    content: JSON.stringify(
      meta
        ? { opened: meta.name, note: "The full file follows in the next message." }
        : { error: "That attachment was not found." },
    ),
  });
}

async function handleWatch({ run, events, call, args }: NativeToolContext) {
  const outcome = await runWatchTool(run.userId, args, {
    chatId: run.execution?.chatId ?? null,
    mateId: run.execution?.speaker?.id ?? null,
    request: run.turns[run.lastUserIndex]?.content ?? "",
    timezone: run.execution?.timezone,
  });
  if (outcome.card) events.card(call.id, outcome.card);
  run.messages.push({
    role: "tool",
    tool_call_id: call.id,
    content: JSON.stringify(outcome.result),
  });
  if (outcome.card) {
    run.state.hasResults = true;
    run.state.finishWithResults = true;
  }
}

async function handleHabitReply({ run, call, args }: NativeToolContext) {
  if (!run.nudge) return;

  run.messages.push({
    role: "tool",
    tool_call_id: call.id,
    content: JSON.stringify(await runHabitReply(run.userId, run.nudge.id, args)),
  });
}

async function handleWatchTriggers({ run, call, args }: NativeToolContext) {
  const toolkit = typeof args.toolkit === "string" ? args.toolkit : "";
  const triggers = toolkit ? await watchTriggers(toolkit).catch(() => null) : null;
  run.messages.push({
    role: "tool",
    tool_call_id: call.id,
    content: JSON.stringify(
      triggers
        ? {
            triggers,
            note: "Pick the one that matches; fill trigger_config from its config schema, narrowed to the condition where it can be.",
          }
        : { error: "That app's events couldn't be listed. Check that it's connected." },
    ),
  });
}

async function handleScheduleDraft({ run, events, call, args }: NativeToolContext) {
  try {
    const routine = await scheduleRoutine(
      run.userId,
      routineSpecSchema.parse(args),
      run.execution?.chatId,
      run.turns[run.lastUserIndex]?.content ?? "",
    );
    events.card(call.id, {
      kind: "schedule",
      phase: "done",
      label: routine.title,
      detail: String(routine.spec.prompt),
      routineId: routine.id,
      routineVersion: routine.version,
      routineSpec: routine.spec,
      nextRunAt: routine.nextRunAt!.toISOString(),
    });
    run.messages.push({
      role: "tool",
      tool_call_id: call.id,
      content: JSON.stringify({
        scheduled: true,
        active: true,
        nextRunAt: routine.nextRunAt,
        timezone: routine.spec.timezone,
        note: "It is active. Tell the user when it next runs, in their timezone; they can pause or cancel it from the card.",
      }),
    });
    run.state.hasResults = true;
    run.state.finishWithResults = true;
  } catch (error) {
    run.messages.push({
      role: "tool",
      tool_call_id: call.id,
      content: JSON.stringify({
        error: error instanceof Error ? error.message : "Schedule could not be drafted",
      }),
    });
  }
}

async function handleWebSearch({ run, events, call, args }: NativeToolContext) {
  const name = call.function.name;
  if (name !== "web_search" && name !== "web_read") return;
  const limit = name === "web_search" ? SEARCH_LIMIT : READ_LIMIT;
  run.webCalls[name]++;
  const output =
    run.webCalls[name] > limit
      ? {
          results: [],
          error: `That is ${limit} ${name} calls for this request. Answer with what you have.`,
        }
      : await executeWebTool(name, args, {
          ledger: run.ledger,
          sessionId: run.runId,
          signal: run.signal,
          step: (label, operation) => events.activity(label, undefined, operation),
          meter: { userId: run.userId, source: "search", ref: run.execution?.runId ?? run.runId },
        });
  const map = run.sources.get("web") ?? new Map<string, Record<string, unknown>>();
  collectSources(output, map);
  run.sources.set("web", map);
  run.messages.push({
    role: "tool",
    tool_call_id: call.id,
    content: JSON.stringify({ ...output, cooperToolkit: "web" }).slice(0, 40_000),
  });
}

async function handleBrowser({ run, events, turnState, call, args }: NativeToolContext) {
  try {
    if (call.function.name === "browser_search" && run.state.searchUnavailable)
      throw new Error(
        "Use the fallback source now; search already failed. Open trusted retailer websites or discover another search tool.",
      );
    const signature = `${call.function.name}:${JSON.stringify(args)}`;
    const count = (run.browserExecutions.get(signature) ?? 0) + 1;
    run.browserExecutions.set(signature, count);
    if (count > 2)
      throw new Error(
        "This browser step has already been attempted twice. Stop retrying; explain the obstacle or choose a different relevant source.",
      );
    const output = await executeBrowser(
      call.function.name,
      args,
      run.userId,
      run.runId,
      events.card,
      run.signal,
    );
    const map = run.sources.get("web") ?? new Map<string, Record<string, unknown>>();
    const fallback =
      output.result && typeof output.result === "object" && "searchUnavailable" in output.result;
    if (fallback) run.state.searchUnavailable = true;
    else collectSources(output.result, map);
    run.sources.set("web", map);
    if (
      call.function.name === "browser_search" &&
      output.result &&
      typeof output.result === "object" &&
      "verifiedEmpty" in output.result &&
      output.result.verifiedEmpty
    )
      run.emptyLookups.add("web");
    else if (map.size) run.emptyLookups.delete("web");
    run.messages.push({
      role: "tool",
      tool_call_id: call.id,
      content: JSON.stringify({ ...output, cooperToolkit: "web" }).slice(0, 40_000),
    });
    if (output.waiting) {
      turnState.waiting = output.sessionId;
      turnState.waitingBrowser = true;
    }
  } catch (error) {
    if (args.sessionId && typeof args.sessionId === "string") {
      const [browser] = await getDb()
        .select()
        .from(browserSessions)
        .where(and(eq(browserSessions.runId, run.runId), eq(browserSessions.id, args.sessionId)));
      if (browser)
        events.card(`browser_${browser.id}`, {
          ...browserCard(browser),
          label: "Couldn’t complete this step",
          detail: `${run.mateName} will explain the obstacle or try another source.`,
        });
    }
    run.messages.push({
      role: "tool",
      tool_call_id: call.id,
      content: JSON.stringify({
        error:
          error instanceof Error
            ? error.message
            : "Browser step failed. Explain honestly; do not keep retrying.",
      }),
    });
  }
}

async function handleShowResults({ run, events, call, args }: NativeToolContext) {
  try {
    const data = resultSchema.parse(args);
    const evidence = run.sources.get(data.toolkit);
    if (!evidence) throw new Error("Read this app's data successfully before showing results.");
    const scopes = scopeForToolkit(run.lookupScopeHistory, data.toolkit);
    if (
      !data.items.length &&
      (scopes.length ? lookupResultState(scopes) !== "empty" : !run.emptyLookups.has(data.toolkit))
    )
      throw new Error(
        "An empty lookup has not been verified. Inspect the returned data; do not claim nothing was found.",
      );
    const items = groundedItems(data, evidence);
    run.state.hasResults = true;
    run.shownResultToolkits.add(data.toolkit);
    run.state.finishWithResults = true;
    const app = data.toolkit === "web" ? null : await run.appFor(data.toolkit);
    events.card(call.id, {
      kind: "results",
      phase: "done",
      label: scopes.length ? `${app?.name ?? data.toolkit} results` : data.title,
      detail: items.length
        ? data.summary
        : scopes.length
          ? lookupResultCopy[lookupResultState(scopes)]
          : data.summary,
      ...(scopes.length ? { lookupScopes: scopes } : {}),
      toolkit: data.toolkit,
      name: app?.name,
      logo: app?.logo,
      items,
      ...(data.followUps?.length ? { followUps: data.followUps } : {}),
    });

    run.messages.push({
      role: "tool",
      tool_call_id: call.id,
      content: JSON.stringify({
        displayed: true,
        items,
        summary: scopes.length ? lookupResultCopy[lookupResultState(scopes)] : data.summary,
        ...(scopes.length ? { displayedLookupScopes: scopes } : {}),
        ...(pageAppsEnabled()
          ? {
              next: "If the user asked for a page, tracker or app built from this, build it now with cooper_show_html in this same reply, using these items; otherwise answer briefly.",
            }
          : {}),
      }),
    });
  } catch (error) {
    run.messages.push({
      role: "tool",
      tool_call_id: call.id,
      content: error instanceof Error ? error.message : "Use valid, source-grounded results.",
    });
  }
}

async function handleChooseApp({ run, events, turnState, call, args }: NativeToolContext) {
  const slugs = Array.isArray(args.toolkits)
    ? [...new Set(args.toolkits.map(String))].slice(0, 4)
    : [];
  const options: NonNullable<WorkflowCard["options"]> = [];
  for (const slug of slugs) {
    const app = await getApp(run.session, slug);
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
    run.messages.push({
      role: "tool",
      tool_call_id: call.id,
      content: "Offer at least two valid apps, or use the one relevant app directly.",
    });
    return;
  }
  turnState.waiting = "__choice__";
  turnState.waitingChoice = true;
  events.card(call.id, {
    kind: "choice",
    phase: "waiting",
    label: String(args.question ?? "Which app should I use?").slice(0, 160),
    options,
    resumeRunId: run.runId,
  });
  run.messages.push({
    role: "tool",
    tool_call_id: call.id,
    content: JSON.stringify({ pendingChoice: options }),
  });
}

async function handleConnectApp({ run, events, turnState, call, args }: NativeToolContext) {
  const slug = String(args.toolkit ?? "").toLowerCase();
  const app = await getApp(run.session, slug);
  if (!app) {
    run.messages.push({
      role: "tool",
      tool_call_id: call.id,
      content: "Unknown toolkit. Search for the correct app slug.",
    });
    return;
  }
  if (app.connected || app.noAuth) {
    run.messages.push({
      role: "tool",
      tool_call_id: call.id,
      content: "Already connected. Continue the task.",
    });
    return;
  }
  turnState.waiting = app.slug;
  events.card(call.id, {
    kind: "connection",
    phase: "waiting",
    label: `Connect ${app.name}`,
    name: app.name,
    toolkit: app.slug,
    logo: app.logo,
    detail: String(args.reason ?? `Connect ${app.name} to continue your request.`),
    resumeRunId: run.runId,
  });
  run.messages.push({
    role: "tool",
    tool_call_id: call.id,
    content: `Waiting for the user to connect ${app.name}.`,
  });
}
