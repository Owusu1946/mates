import { verifyToken as verifyClerkToken } from "@clerk/backend";
import { and, desc, eq, gte, inArray, sql } from "drizzle-orm";
import { getDb } from "./db/client.js";
import { chats, delegations, deliveries, deviceTokens, findings, proactiveNotifications, profiles, type Profile } from "./db/schema.js";
import { Hono, type Context } from "hono";
import { cors } from "hono/cors";
import { createMiddleware } from "hono/factory";
import { secureHeaders } from "hono/secure-headers";
import { trimTrailingSlash } from "hono/trailing-slash";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import { acquireHistorySearch, searchConversationHistory } from "./conversation-history.js";
import { isIntegrationCallback } from "./integration-callbacks.js";
import { validator } from "hono/validator";
import {
  disconnectApp,
  getApp,
  getComposio,
  getIntegrationSession,
  invalidateIntegrationCache,
  IntegrationUnavailable,
  listApps,
} from "./integrations.js";
import {
  chatIdSchema,
  chatCollaboratorsSchema,
  chatMetadataSchema,
  chatPinInputSchema,
  createChatStore,
  deletedMessagesSchema,
  savedMessageSchema,
  type ChatStore,
} from "./chats.js";
import { getEnv } from "./env.js";
import { browserView, browserInput, closeBrowser, pauseBrowser } from "./browser.js";
import { cancelComputerGoal, computerCard, ownedGoal, replySchema, replyToGoal } from "./computer-goals.js";
import { activityWith, cancelRequest, guestReply, guestView, icsForToken, replyToRequest, RequestError, requestFor } from "./mate-requests.js";
import { acceptInvite, blockFriend, createInviteLink, declineInvite, FriendError, inviteByEmail, listFriends, myName, nameSchema, previewInvite, removeFriend, setMyName, setNickname, setPermissions } from "./friends.js";
import { ComputerError, INPUT_KEYS, computerAvailableFor, computerInput, computerView, handBack, startFromApp, stopFromApp, takeOver } from "./computers.js";
import { cancelRun, executeDelegation, listRuns, runSnapshot, submissionSchema, submitRun, workerConfigured } from "./durable-runs.js";
import { encodeRunEvent, parseRunEventCursor, runEventTypeSchema, terminalRunStatus } from "./run-events.js";
import { recordClientFirstText } from "./run-timings.js";
import { changeRoutine, draftRoutine, editRoutine, listRoutines, routineHistory, routineSpecSchema, runRoutineNow } from "./scheduling.js";
import { briefSections, briefSettingsInput, getBriefSettings, markBriefLineNotUseful, putBriefSettings, restoreBriefSection, viewMorningBrief } from "./morning-brief.js";
import { retryDelivery } from "./delivery.js";
import { getMateNotificationSettings, mateNotificationSettingsInput, putMateNotificationSettings } from "./notification-settings.js";
import { forgetAllMemories, forgetMemory, listMemories, saveMemory, memoryInputSchema, memorySettings, memorySettingsSchema, updateMemory, updateMemorySettings } from "./memory.js";
import { listGrants, removeGrant } from "./permissions.js";
import { confirmImport, exportMemories, forgetImported, IMPORT_SOURCES, ImportError, importConfirmSchema, importRequestSchema, MAX_IMPORT_CHARS, previewImport } from "./memory-import.js";
import { aboutSchema, getAbout, processBio, saveAbout } from "./about.js";
import { cancelReminder, upcomingReminders } from "./reminders.js";
import { runUndo } from "./undo.js";
import { missionForChat, setMissionStatus } from "./missions.js";
import { createGroup, createMate, deleteGroup, deleteMate, groupInputSchema, groupUpdateSchema, leaderSetupSchema, listMatesAndGroups, MateError, mateInputSchema, mateUpdateSchema, setupLeader, updateGroup, updateMate } from "./mates.js";
import { deleteAccount } from "./account.js";
import { cancelCodeRun, codeCard, listCodeRuns, ownedCodeRun } from "./code-runs.js";
import { undoRun } from "./code-undo.js";
import { codeRunItemsSince, codeRunStream, liveEngine, sendCodeMessage } from "./code-session.js";
import { respondOnDevice, steerOnDevice } from "./code-device.js";
import { createFolderProject, createProject, deleteProject, listProjects, ownedProject, projectWorkdir, renameProject, startProjectRun } from "./code-projects.js";
import { registerActivity, syncRunActivitySoon } from "./code-activity.js";
import { projectArchive, projectFile, projectFiles, refreshProjectFiles } from "./code-files.js";
import { previewFor, startPreview, stopPreview } from "./code-previews.js";
import { checkNameFor, publishSite, removeCustomDomain, removeSiteHosting, renameSite, setCustomDomain, siteFor, siteHosting, sitePublishes, unpublishSite, type SiteChange } from "./code-sites.js";
import { WORKDIR } from "./computer.js";
import { renderPptx } from "./deck-pptx.js";
import { cancelDeck, deckFilename, deckView, ownedDeck, startDeckEdit, undoDeck } from "./decks.js";
import { cancelPage, ownedPage, pageHtmlForOwner, pageView, publicPage, sharePage, undoPage, unsharePage } from "./pages.js";
import { appDocument, appView, docTokenValid, getState, setContext, setState, stateKeys } from "./page-apps.js";
import { callAppForPage, pageData } from "./page-apps-data.js";
import { readDraft } from "./page-drafts.js";
import { askPageMate, ownedLivePage, publicAppDocument, publicAppView, setVisitorAsk, sharedApp, sharedPagesOf, sharedStore, visitorAllowed } from "./page-apps-share.js";
import { recordVisit, referrerHost, visitStats } from "./site-visits.js";
import { keytermsFor, transcribe, transcriptionConfigured } from "./transcription.js";
import { CallError, callContext, callsConfigured, callTaskSchema, endCall, endCallSchema, getCall, inviteCallMate, inviteMateSchema, startCall, startCallSchema, startCallTask, verifyCallToken } from "./calls.js";
import { joinWaitlist, normalizeEmail, waitlistSize } from "./waitlist.js";
import { authorizeUrl, completeInstall, ConnectError, githubConfigured, installUrl, listInstallations, listRepos, safeReturn, verifyState } from "./github.js";
import { completeInstall as completeSlackInstall, completeLink, installUrl as slackInstallUrl, LinkError, linkUrl as slackLinkUrl, listLinks, slackConfigured, unlink, verifyInstallState } from "./slack.js";
import { handleSlackEvent, handleSlashCommand } from "./slack-events.js";
import { handleInteraction } from "./slack-delivery.js";
import { enqueueRunFollowups } from "./run-followups.js";
import { verifySlackSignature } from "./slack-security.js";
import { handleRecallEvent, leaveMeeting, MeetingError, meetingSession, startMeeting, startMeetingSchema, verifyRecallWebhook } from "./meetings.js";
import { analyzeAttachment, getAttachment, MAX_ATTACHMENT_BYTES, resolveContentType, saveAttachment } from "./attachments.js";
import {
  chatRequestSchema,
  requestChatCompletion,
  type ChatTurn,
} from "./chat.js";
import { adminAuthorized, setPlan, upgradeUrl } from "./usage/billing.js";
import { BillingUnavailable, revenueCatAuthorized, revenueCatWebhookSchema, storeEvent, syncFromRevenueCat } from "./usage/revenuecat.js";
import { financeCosts, financeLatency, financeSummary, financeUser, GROUPS, type CostGroup } from "./usage/finance.js";
import { voiceNoteAllowed } from "./texting/voice.js";
import { handleIncomingText, handleLineUpdate, linksOf, newCodeFor, unlink as unlinkPhone } from "./texting/texting.js";
import { textingConfigured, verifiedEvent } from "./texting/linq.js";
import { canText } from "./usage/plans.js";
import { assertComputerUsage, assertUsage, enforcement, userPlan, UsageLimitError, usageState } from "./usage/gate.js";
import { PLAN_IDS } from "./usage/plans.js";
import { perMinute } from "./usage/prices.js";
import { recordUsage } from "./usage/record.js";
import { listMessageReactions, reactionInputSchema, setMessageReaction } from "./message-reactions.js";
import { deleteMessageFeedback, messageFeedbackInputSchema, saveMessageFeedback } from "./message-feedback.js";
import { findDecks, present, presentationDeck, presentationState, PresentError, stopPresenting } from "./presentation.js";
import { controlWatch, handleWatchEvent, listWatches, watchCard, watchHistory } from "./watches.js";
import { recordAppEvent } from "./habits/observers.js";
import { readEventSchema, recordReads } from "./habits/activity.js";
import { callDevice, notifyGrants, notifyPaused, pcRegistry, revokePcSecret } from "./pc/pc-link.js";
import { internalAuthorized, pcCallSchema, type PcCallReply } from "./pc/pc-call.js";
import { noticeLinked, pcNotifySchema } from "./pc/pc-notify.js";
import { listActivity, listDevices, pcUpdateSchema, updateDevice } from "./pc/pc-devices.js";
import { deviceStore, listSignedInDevices, signOutPhone, type DeviceStore } from "./devices.js";
import { PcError } from "./pc/pc-link.logic.js";
import { changeHabit, clearHabits, habitChangeSchema, habitSettingsSchema, HabitSettingsError, listHabits, removeHabit, removeTopic, saveHabitSettings } from "./habits/manage.js";

type Variables = { requestId: string; userId: string };
type Dependencies = {
  verifyToken(token: string): Promise<{ sub?: string | null }>;
  findProfile(userId: string): Promise<Profile | null>;
  requestChat(
    messages: ChatTurn[],
    signal: AbortSignal,
    userId?: string,
    resumeRunId?: string,
    choice?: string,
  ): Promise<Response>;
  submitRun(userId: string, input: Parameters<typeof submitRun>[1], options?: { publish?: boolean }): ReturnType<typeof submitRun>;
  liveChatEnabled(): boolean;
  executeLiveRun(id: string, signal: AbortSignal, shouldHandoff: () => "disconnect" | "deadline" | null): Promise<void>;
  runSnapshot(userId: string, id: string, after?: number): ReturnType<typeof runSnapshot>;
  chats: ChatStore;
  devices: DeviceStore;
};

const defaults: Dependencies = {
  verifyToken: (token) =>
    verifyClerkToken(token, { secretKey: getEnv().CLERK_SECRET_KEY }),
  async findProfile(userId) {
    return (
      (
        await getDb()
          .select()
          .from(profiles)
          .where(eq(profiles.clerkUserId, userId))
          .limit(1)
      )[0] ?? null
    );
  },
  requestChat: requestChatCompletion,
  submitRun,
  liveChatEnabled: () => process.env.LIVE_CHAT_ENABLED === "true",
  async executeLiveRun(id, signal, shouldHandoff) {
    const result = await executeDelegation(id, signal, { executor: "api", shouldHandoff });
    if (result !== "finished") return;
    await enqueueRunFollowups(id).catch(error => console.warn("post_run_enqueue_failed", { id, message: error instanceof Error ? error.message : String(error) }));
  },
  runSnapshot,
  chats: createChatStore(),
  devices: deviceStore,
};

const failure = (code: string, message: string, requestId: string) => ({
  error: { code, message, requestId },
});
/** A site change's answer: the site as it is now, or why not (with names to try, for a rename). */
const siteChange = (c: Context<{ Variables: Variables }>, result: SiteChange) =>
  "site" in result ? c.json({ site: result.site }) : c.json({ ...failure("CONFLICT", result.error, c.get("requestId")), suggestions: result.suggestions ?? [] }, 409);
const IMPORT_STATUS = { MEMORY_OFF: 409, MEMORY_FULL: 409, NO_FACTS: 422, IMPORT_FAILED: 502 } as const;

type RunSnapshot = NonNullable<Awaited<ReturnType<typeof runSnapshot>>>;
function runEventResponse(
  userId: string,
  id: string,
  after: number,
  initial: RunSnapshot,
  signal: AbortSignal,
  loadSnapshot: (userId: string, id: string, after?: number) => ReturnType<typeof runSnapshot>,
  headers: Record<string, string> = {},
  onDisconnect?: () => void,
) {
  let closed = false;
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let snapshot = initial;
      let cursor = after;
      let lastHeartbeat = Date.now();
      const encoder = new TextEncoder();
      const onAbort = () => onDisconnect?.();
      signal.addEventListener("abort", onAbort, { once: true });
      try {
        while (!closed && !signal.aborted) {
          for (const event of snapshot.events) {
            if (event.sequence <= cursor) continue;
            controller.enqueue(encodeRunEvent({
              version: 1,
              sequence: event.sequence,
              type: runEventTypeSchema.parse(event.type),
              timestamp: new Date(event.timestamp).toISOString(),
              payload: event.payload,
            }));
            cursor = event.sequence;
          }
          if (terminalRunStatus(snapshot.run.status) && cursor >= snapshot.run.sequence) break;
          if (Date.now() - lastHeartbeat >= 15_000) {
            controller.enqueue(encoder.encode(": keep-alive\n\n"));
            lastHeartbeat = Date.now();
          }
          await new Promise(resolve => setTimeout(resolve, 250));
          const next = await loadSnapshot(userId, id, cursor);
          if (!next) break;
          snapshot = next;
        }
      } catch (error) {
        if (!closed && !signal.aborted) controller.error(error);
        return;
      } finally {
        signal.removeEventListener("abort", onAbort);
      }
      if (!closed) controller.close();
    },
    cancel() { closed = true; onDisconnect?.(); },
  });
  return new Response(stream, {
    status: 200,
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      connection: "keep-alive",
      "x-accel-buffering": "no",
      ...headers,
    },
  });
}

const DESKTOP_ORIGIN = "mates://app";
const appOrigins = () => (process.env.ALLOWED_ORIGINS ?? "http://localhost:8081").split(",").map((origin: string) => origin.trim());

const siteOrigins = () => (process.env.SITE_ORIGINS ?? "https://agents.askorin.app,https://pages.askorin.app,http://localhost:4321").split(",").map((origin: string) => origin.trim());

const visitorOf = (c: { req: { header(name: string): string | undefined } }) => c.req.header("x-forwarded-for")?.split(",")[0]?.trim() || c.req.header("x-real-ip") || "unknown";

const sharedBody = z.union([
  z.object({ key: z.string().min(1).max(200), item: z.unknown() }).refine((body) => "item" in body),
  z.object({ key: z.string().min(1).max(200), value: z.unknown().optional() }),
]);

export function createApp(overrides: Partial<Dependencies> = {}) {
  const dependencies = { ...defaults, ...overrides };
  const auth = createMiddleware<{ Variables: Variables }>(async (c, next) => {
    const header = c.req.header("authorization");
    if (!header?.startsWith("Bearer "))
      return c.json(
        failure(
          "UNAUTHORIZED",
          "A bearer token is required",
          c.get("requestId"),
        ),
        401,
      );
    try {
      const claims = await dependencies.verifyToken(header.slice(7));
      if (!claims.sub) throw new Error("Token has no subject");
      c.set("userId", claims.sub);
    } catch {
      return c.json(
        failure(
          "UNAUTHORIZED",
          "The bearer token is invalid",
          c.get("requestId"),
        ),
        401,
      );
    }
    await next();
  });

  return new Hono<{ Variables: Variables }>()
    .use("*", trimTrailingSlash())
    .use("*", async (c, next) => {
      c.set("requestId", c.req.header("x-request-id") ?? crypto.randomUUID());
      await next();
      c.header("x-request-id", c.get("requestId"));
    })
    .use("*", secureHeaders())
    .use(
      "/v1/*",
      cors({
        origin: (origin) => {
          const allowed = [
            ...appOrigins(),
            DESKTOP_ORIGIN,
          ];
          return allowed.includes(origin) ? origin : allowed[0]!;
        },
        credentials: true,
      }),
    )
    .get("/health", (c) => c.json({ ok: true, service: "expojet-api" }))
    .post("/webhooks/revenuecat", bodyLimit({ maxSize: 200_000 }), async (c) => {
      if (!revenueCatAuthorized(c.req.header("authorization"))) return c.json(failure("UNAUTHORIZED", "Bad webhook authorization", c.get("requestId")), 401);
      const parsed = revenueCatWebhookSchema.safeParse(await c.req.json().catch(() => null));
      if (!parsed.success) return c.json(failure("INVALID_EVENT", "Invalid webhook event", c.get("requestId")), 400);
      const { stored } = await storeEvent(parsed.data.event);
      return c.json({ ok: true, duplicate: !stored });
    })
    .use("/site/*", cors({ origin: (origin) => (siteOrigins().includes(origin) ? origin : siteOrigins()[0]!), allowMethods: ["GET", "POST"] }))
    .get("/site/pages/:slug/v/:version/doc", async (c) => {
      const version = Number(c.req.param("version"));
      const doc = Number.isInteger(version) && version > 0 ? await publicAppDocument(c.req.param("slug"), version) : null;
      return doc ? c.body(doc.html, 200, doc.headers) : c.text("Not found", 404);
    })
    .get("/site/pages/:slug/shared", async (c) => {
      const page = await sharedApp(c.req.param("slug"));
      if (!page) return c.json(failure("NOT_FOUND", "This page isn't available.", c.get("requestId")), 404);
      if (!visitorAllowed(`read:${visitorOf(c)}:${page.id}`, 120, 60_000)) return c.json(failure("RATE_LIMITED", "Slow down a little.", c.get("requestId")), 429);
      const key = c.req.query("key");
      const store = sharedStore(page);
      c.header("cache-control", "no-store");
      return c.json(key ? await store.get(key) : await store.keys());
    })
    .post("/site/pages/:slug/shared", bodyLimit({ maxSize: 300_000 }), async (c) => {
      const page = await sharedApp(c.req.param("slug"));
      if (!page) return c.json(failure("NOT_FOUND", "This page isn't available.", c.get("requestId")), 404);
      if (!visitorAllowed(`write:${visitorOf(c)}:${page.id}`, 30, 60_000)) return c.json(failure("RATE_LIMITED", "Slow down a little.", c.get("requestId")), 429);
      const body = sharedBody.safeParse(await c.req.json().catch(() => null));
      if (!body.success) return c.json(failure("INVALID_SHARED", "Send {key, value} or {key, item}.", c.get("requestId")), 400);
      const store = sharedStore(page);
      const result = "item" in body.data ? await store.append(body.data.key, body.data.item) : await store.set(body.data.key, body.data.value);
      return "ok" in result ? c.json({}) : c.json(failure(result.status === 404 ? "NOT_FOUND" : "TOO_LARGE", result.error, c.get("requestId")), result.status);
    })
    .get("/site/pages/:slug/data", async (c) => {
      const page = await sharedApp(c.req.param("slug"));
      if (!page) return c.json(failure("NOT_FOUND", "This page isn't available.", c.get("requestId")), 404);
      if (!visitorAllowed(`read:${visitorOf(c)}:${page.id}`, 120, 60_000)) return c.json(failure("RATE_LIMITED", "Slow down a little.", c.get("requestId")), 429);
      c.header("cache-control", "public, max-age=0, s-maxage=30");
      return c.json(await pageData(page, c.req.query("name") ?? ""));
    })
    .post("/site/pages/:slug/ask", bodyLimit({ maxSize: 10_000 }), async (c) => {
      const page = await sharedApp(c.req.param("slug"));
      if (!page?.visitorAsk || !page.uses?.uses.includes("ask")) return c.json(failure("NOT_FOUND", "This page doesn't take questions.", c.get("requestId")), 404);
      if (!visitorAllowed(`ask:${visitorOf(c)}:${page.id}`, 10, 3_600_000)) return c.json(failure("RATE_LIMITED", "That's a lot of questions; try again later.", c.get("requestId")), 429);
      const body = z.object({ prompt: z.string().trim().min(1).max(4_000) }).safeParse(await c.req.json().catch(() => null));
      if (!body.success) return c.json(failure("INVALID_QUESTION", "Ask a question of up to 4,000 characters.", c.get("requestId")), 400);
      const result = await askPageMate(page, body.data.prompt, true);
      return "text" in result ? c.json(result) : c.json(failure("UNAVAILABLE", result.error, c.get("requestId")), result.status);
    })
    .post("/site/visit", bodyLimit({ maxSize: 2_000 }), async (c) => {
      let body: { path?: unknown; referrer?: unknown } = {};
      try {
        body = JSON.parse(await c.req.text());
      } catch {}
      const ip = c.req.header("x-forwarded-for")?.split(",")[0]?.trim() || c.req.header("x-real-ip") || "unknown";
      await recordVisit({
        path: body.path,
        referrer: typeof body.referrer === "string" ? body.referrer : undefined,
        ua: c.req.header("user-agent") ?? "",
        ip,
        siteHost: new URL(siteOrigins()[0]!).hostname,
      }).catch((error) => console.warn("site_visit_failed", { message: error instanceof Error ? error.message : String(error) }));
      return c.body(null, 204);
    })
    .get("/site/stats", async (c) => {
      const days = z.coerce.number().int().min(1).max(90).catch(30).parse(c.req.query("days"));
      c.header("cache-control", "public, max-age=30");
      const [stats, waiting] = await Promise.all([visitStats(days), waitlistSize()]);
      return c.json({ ...stats, waitlist: waiting });
    })
    .get("/site/meetings/:id/session", async (c) => {
      const session = await meetingSession(c.req.param("id"), c.req.query("t"));
      return session ? c.json(session) : c.json(failure("NOT_FOUND", "This meeting has ended", c.get("requestId")), 404);
    })
    .post("/site/meetings/:id/leave", async (c) => c.json({ ok: await leaveMeeting(c.req.param("id"), c.req.query("t")) }))
    .get("/site/pages/:slug", async (c) => {
      const live = await sharedApp(c.req.param("slug"));
      if (live) {
        c.header("cache-control", "public, max-age=0, s-maxage=30, stale-while-revalidate=300");
        return c.json(await publicAppView(live));
      }
      const page = await publicPage(c.req.param("slug"));
      if (!page) {
        c.header("cache-control", "public, max-age=0, s-maxage=30");
        return c.json(failure("NOT_FOUND", "This page isn't available.", c.get("requestId")), 404);
      }
      c.header("cache-control", "public, max-age=0, s-maxage=30, stale-while-revalidate=300");
      return c.json(page);
    })
    .get("/site/invites/:code", async (c) => {
      c.header("cache-control", "no-store");
      const preview = await previewInvite(c.req.param("code"), null);
      return preview ? c.json({ name: preview.name, open: preview.state === "open" }) : c.json(failure("NOT_FOUND", "This invite link doesn't work.", c.get("requestId")), 404);
    })
    .get("/site/requests/:token", async (c) => {
      c.header("cache-control", "no-store");
      const view = await guestView(c.req.param("token"));
      return view ? c.json(view) : c.json(failure("NOT_FOUND", "This link doesn't work.", c.get("requestId")), 404);
    })
    .post("/site/requests/:token/reply", bodyLimit({ maxSize: 4_000 }), validator("json", (value, c) => {
      const name = z.string().trim().max(40).optional();
      const parsed = z.union([
        z.object({ action: z.literal("answer"), text: z.string().trim().min(1).max(1_000), name }),
        z.object({ action: z.literal("pick"), slot: z.number().int().min(0).max(5), email: z.string().trim().max(320).optional(), name }),
        z.object({ action: z.literal("decline") }),
      ]).safeParse(value);
      if (!parsed.success) return c.json(failure("INVALID_INPUT", "Answer, pick a time, or pass.", c.get("requestId")), 400);
      return parsed.data;
    }), async (c) => {
      try { return c.json(await guestReply(c.req.param("token"), c.req.valid("json"))); }
      catch (error) { return c.json(failure("REQUEST", error instanceof RequestError ? error.message : "Couldn't send that. Try again.", c.get("requestId")), 409); }
    })
    .get("/site/requests/:token/ics", async (c) => {
      const ics = await icsForToken(c.req.param("token"));
      if (!ics) return c.json(failure("NOT_FOUND", "Nothing booked yet.", c.get("requestId")), 404);
      return c.body(ics, 200, { "content-type": "text/calendar; charset=utf-8", "content-disposition": 'attachment; filename="meeting.ics"', "cache-control": "no-store" });
    })
    .get("/site/meetings/:id/presentation", async (c) => {
      c.header("cache-control", "no-store");
      const state = await presentationState(c.req.param("id"), { share: c.req.query("s"), page: c.req.query("t") });
      return state ? c.json(state) : c.json(failure("NOT_FOUND", "This meeting has ended", c.get("requestId")), 404);
    })
    .get("/site/meetings/:id/presentation/deck", async (c) => {
      c.header("cache-control", "no-store");
      const deck = await presentationDeck(c.req.param("id"), { share: c.req.query("s"), page: c.req.query("t") });
      return deck ? c.json(deck) : c.json(failure("NOT_FOUND", "Nothing is being presented", c.get("requestId")), 404);
    })
    .post("/site/waitlist", bodyLimit({ maxSize: 2_000 }), async (c) => {
      let body: { email?: unknown; website?: unknown; referrer?: unknown } = {};
      try {
        body = await c.req.json();
      } catch {}
      if (typeof body.website === "string" && body.website) return c.json({ position: null, already: false });
      const email = normalizeEmail(body.email);
      if (!email) return c.json(failure("INVALID_EMAIL", "That email doesn’t look right", c.get("requestId")), 400);
      const referrer = referrerHost(typeof body.referrer === "string" ? body.referrer : undefined, new URL(siteOrigins()[0]!).hostname);
      return c.json(await joinWaitlist(email, referrer));
    })
    .use("/v1/*", bodyLimit({ maxSize: 1_000_000 }))
    .get("/v1/capabilities", auth, (c) => c.json({ durableRuns: workerConfigured(), production: process.env.NODE_ENV === "production" }))
    .get("/v1/usage", auth, async (c) => {
      const state = await usageState(c.get("userId"));
      return c.json({ ...state, blocked: enforcement() === "on" ? state.blocked : null, enforced: enforcement() === "on", upgradeUrl: upgradeUrl() });
    })
    .post("/v1/billing/sync", auth, async (c) => {
      try {
        await syncFromRevenueCat(c.get("userId"));
      } catch (error) {
        if (error instanceof BillingUnavailable) return c.json(failure("BILLING_UNAVAILABLE", "Plans can't be updated right now.", c.get("requestId")), 503);
        throw error;
      }
      const state = await usageState(c.get("userId"));
      return c.json({ ...state, blocked: enforcement() === "on" ? state.blocked : null, enforced: enforcement() === "on", upgradeUrl: upgradeUrl() });
    })
    .use("/v1/runs/*", bodyLimit({ maxSize: 150_000 }))
    .post("/v1/runs", bodyLimit({ maxSize: 150_000 }), auth, validator("json", (value, c) => {
      const parsed = submissionSchema.safeParse(value);
      if (!parsed.success) return c.json(failure("INVALID_RUN", "Invalid run request", c.get("requestId")), 400);
      return parsed.data;
    }), async c => {
      const userId = c.get("userId");
      const input = c.req.valid("json");
      const wantsStream = c.req.header("accept")?.includes("text/event-stream") ?? false;
      const chat = wantsStream ? await dependencies.chats.get(userId, input.chatId) : null;
      const liveOneToOne = dependencies.liveChatEnabled() && chat?.kind === "mate";
      const run = await dependencies.submitRun(userId, input, { publish: !liveOneToOne });
      if (liveOneToOne) {
        let handoffReason: "disconnect" | "deadline" | null = null;
        const handoffDeadline = setTimeout(() => { handoffReason ??= "deadline"; }, 60_000);
        if (run.status === "queued")
          void dependencies.executeLiveRun(run.id, new AbortController().signal, () => handoffReason).catch(error => console.error("live_run_failed", { id: run.id, message: error instanceof Error ? error.message : String(error) })).finally(() => clearTimeout(handoffDeadline));
        else clearTimeout(handoffDeadline);
        const initial = await dependencies.runSnapshot(userId, run.id, 0);
        if (!initial) return c.json(failure("NOT_FOUND", "Run not found", c.get("requestId")), 404);
        return runEventResponse(userId, run.id, 0, initial, c.req.raw.signal, dependencies.runSnapshot, { "x-run-id": run.id, "access-control-expose-headers": "x-run-id" }, () => { handoffReason ??= "disconnect"; });
      }
      return c.json({ runId: run.id, status: run.status }, 202);
    })
    .get("/v1/runs", auth, async c => c.json({ runs: await listRuns(c.get("userId"), c.req.query("chatId")) }))
    .get("/v1/runs/:id", auth, async c => {
      const after = z.coerce.number().int().min(0).safeParse(c.req.query("after") ?? 0);
      if (!after.success) return c.json(failure("INVALID_CURSOR", "Invalid cursor", c.get("requestId")), 400);
      const snapshot = await runSnapshot(c.get("userId"), c.req.param("id"), after.data);
      return snapshot ? c.json(snapshot) : c.json(failure("NOT_FOUND", "Run not found", c.get("requestId")), 404);
    })
    .get("/v1/runs/:id/events", auth, async c => {
      const cursor = parseRunEventCursor(c.req.query("after"), c.req.header("last-event-id"));
      if (cursor === null) return c.json(failure("INVALID_CURSOR", "Invalid cursor", c.get("requestId")), 400);
      const userId = c.get("userId");
      const id = c.req.param("id");
      const initial = await dependencies.runSnapshot(userId, id, cursor);
      if (!initial) return c.json(failure("NOT_FOUND", "Run not found", c.get("requestId")), 404);
      return runEventResponse(c.get("userId"), c.req.param("id"), cursor, initial, c.req.raw.signal, dependencies.runSnapshot);
    })
    .post("/v1/runs/:id/cancel", auth, async c => (await cancelRun(c.get("userId"), c.req.param("id"))) ? c.json({ ok: true }) : c.json(failure("NOT_FOUND", "Run not found", c.get("requestId")), 404))
    .get("/v1/chats/:id/reactions", auth, async c => {
      const reactions = await listMessageReactions(c.get("userId"), c.req.param("id"));
      return reactions ? c.json({ reactions }) : c.json(failure("NOT_FOUND", "Conversation not found", c.get("requestId")), 404);
    })
    .put("/v1/chats/:id/messages/:messageId/reaction", bodyLimit({ maxSize: 1_000 }), auth, validator("json", (value, c) => {
      const parsed = reactionInputSchema.safeParse(value);
      return parsed.success ? parsed.data : c.json(failure("INVALID_REACTION", "Choose an available reaction", c.get("requestId")), 400);
    }), async c => {
      const result = await setMessageReaction(c.get("userId"), c.req.param("id"), c.req.param("messageId"), c.req.valid("json"));
      if (result === "NOT_FOUND") return c.json(failure("NOT_FOUND", "Message not found", c.get("requestId")), 404);
      if (result === "MESSAGE_NOT_READY") return c.json(failure("MESSAGE_NOT_READY", "Wait for the reply to finish", c.get("requestId")), 409);
      return c.json({ ok: true });
    })
    .post("/v1/messages/:id/feedback", bodyLimit({ maxSize: 5_000 }), auth, validator("json", (value, c) => {
      const parsed = messageFeedbackInputSchema.safeParse(value);
      if (!parsed.success) return c.json(failure("INVALID_FEEDBACK", "Choose a rating and a reason for negative feedback", c.get("requestId")), 400);
      return parsed.data;
    }), async c => {
      const result = await saveMessageFeedback(c.get("userId"), c.req.param("id"), c.req.valid("json"));
      if (!result.ok && result.error === "NOT_FOUND") return c.json(failure("NOT_FOUND", "Assistant message not found", c.get("requestId")), 404);
      if (!result.ok) return c.json(failure("MESSAGE_NOT_READY", "Feedback is available after the reply finishes", c.get("requestId")), 409);
      return c.json({ feedback: result });
    })
    .delete("/v1/messages/:id/feedback", auth, async c => c.json({ deleted: await deleteMessageFeedback(c.get("userId"), c.req.param("id")) }))
    .post("/v1/runs/:id/first-text", auth, validator("json", (value, c) => {
      const parsed = z.object({ elapsedMs: z.number().int().min(0).max(600_000) }).safeParse(value);
      if (!parsed.success) return c.json(failure("INVALID_TIMING", "Invalid timing sample", c.get("requestId")), 400);
      return parsed.data;
    }), async c => (await recordClientFirstText(c.get("userId"), c.req.param("id"), c.req.valid("json").elapsedMs))
      ? c.json({ ok: true })
      : c.json(failure("NOT_FOUND", "Run not found", c.get("requestId")), 404))
    .post("/v1/schedules/draft", auth, validator("json", (value, c) => {
      const parsed = routineSpecSchema.safeParse(value);
      if (!parsed.success) return c.json(failure("INVALID_SCHEDULE", "Check the time, timezone and task details", c.get("requestId")), 400);
      return parsed.data;
    }), async c => c.json({ routine: await draftRoutine(c.get("userId"), c.req.valid("json")) }, 201))
    .post("/v1/calls", auth, validator("json", (value, c) => {
      const parsed = startCallSchema.safeParse(value);
      if (!parsed.success) return c.json(failure("INVALID_CALL", "Check who's on the call", c.get("requestId")), 400);
      return parsed.data;
    }), async (c) => {
      if (!callsConfigured()) return c.json(failure("CALLS_UNAVAILABLE", "Calls aren’t set up on this server yet", c.get("requestId")), 503);
      return c.json(await startCall(c.get("userId"), c.req.valid("json")), 201);
    })
    .get("/v1/calls/:id", auth, async (c) => c.json({ call: await getCall(c.get("userId"), c.req.param("id")) }))
    .get("/v1/calls/:id/agent/context", async (c) => {
      const userId = verifyCallToken(c.req.header("x-call-token"), c.req.param("id"));
      if (!userId) return c.json(failure("UNAUTHORIZED", "Invalid call token", c.get("requestId")), 401);
      return c.json(await callContext(userId, c.req.param("id")));
    })
    .post("/v1/calls/:id/agent/tasks", validator("json", (value, c) => {
      const parsed = callTaskSchema.safeParse(value);
      if (!parsed.success) return c.json(failure("INVALID_TASK", "Describe the task", c.get("requestId")), 400);
      return parsed.data;
    }), async (c) => {
      const userId = verifyCallToken(c.req.header("x-call-token"), c.req.param("id"));
      if (!userId) return c.json(failure("UNAUTHORIZED", "Invalid call token", c.get("requestId")), 401);
      return c.json(await startCallTask(userId, c.req.param("id"), c.req.valid("json")), 202);
    })
    .post("/v1/calls/:id/agent/mates", validator("json", (value, c) => {
      const parsed = inviteMateSchema.safeParse(value);
      if (!parsed.success) return c.json(failure("INVALID_MATES", "Choose a mate to add", c.get("requestId")), 400);
      return parsed.data;
    }), async (c) => {
      const userId = verifyCallToken(c.req.header("x-call-token"), c.req.param("id"));
      if (!userId) return c.json(failure("UNAUTHORIZED", "Invalid call token", c.get("requestId")), 401);
      return c.json(await inviteCallMate(userId, c.req.param("id"), c.req.valid("json")));
    })
    .post("/v1/calls/:id/agent/end", validator("json", (value, c) => {
      const parsed = endCallSchema.safeParse(value);
      if (!parsed.success) return c.json(failure("INVALID_TRANSCRIPT", "Invalid transcript", c.get("requestId")), 400);
      return parsed.data;
    }), async (c) => {
      const userId = verifyCallToken(c.req.header("x-call-token"), c.req.param("id"));
      if (!userId) return c.json(failure("UNAUTHORIZED", "Invalid call token", c.get("requestId")), 401);
      return c.json(await endCall(userId, c.req.param("id"), c.req.valid("json")));
    })
    .get("/v1/calls/:id/agent/decks", async (c) => {
      const userId = verifyCallToken(c.req.header("x-call-token"), c.req.param("id"));
      if (!userId) return c.json(failure("UNAUTHORIZED", "Invalid call token", c.get("requestId")), 401);
      return c.json({ decks: await findDecks(userId, c.req.param("id"), c.req.query("q")) });
    })
    .post("/v1/calls/:id/agent/present", validator("json", (value, c) => {
      const parsed = z.object({ deckId: z.string().uuid(), slide: z.number().int().min(1).max(100) }).safeParse(value);
      if (!parsed.success) return c.json(failure("INVALID_SLIDE", "Choose a deck and a slide", c.get("requestId")), 400);
      return parsed.data;
    }), async (c) => {
      const userId = verifyCallToken(c.req.header("x-call-token"), c.req.param("id"));
      if (!userId) return c.json(failure("UNAUTHORIZED", "Invalid call token", c.get("requestId")), 401);
      return c.json(await present(userId, c.req.param("id"), c.req.valid("json")));
    })
    .post("/v1/calls/:id/agent/present/stop", async (c) => {
      const userId = verifyCallToken(c.req.header("x-call-token"), c.req.param("id"));
      if (!userId) return c.json(failure("UNAUTHORIZED", "Invalid call token", c.get("requestId")), 401);
      return c.json(await stopPresenting(userId, c.req.param("id")));
    })
    .get("/v1/watches", auth, async (c) => c.json({ watches: (await listWatches(c.get("userId"))).map((watch) => ({ ...watchCard(watch), chatId: watch.chatId, mateId: watch.mateId, nextCheckAt: watch.nextCheckAt })) }))
    .get("/v1/watches/:id/events", auth, async (c) => {
      const events = await watchHistory(c.get("userId"), c.req.param("id"));
      return events ? c.json({ events: events.map((e) => ({ kind: e.kind, met: e.met, note: e.note, evidence: e.evidence, at: e.at })) }) : c.json(failure("NOT_FOUND", "Watch not found", c.get("requestId")), 404);
    })
    .post("/v1/watches/:id/control", auth, validator("json", (value, c) => {
      const parsed = z.object({ action: z.enum(["pause", "resume", "cancel", "renew"]), version: z.number().int().positive() }).safeParse(value);
      if (!parsed.success) return c.json(failure("INVALID_ACTION", "Choose a valid action", c.get("requestId")), 400);
      return parsed.data;
    }), async (c) => {
      const { action, version } = c.req.valid("json");
      const watch = await controlWatch(c.get("userId"), c.req.param("id"), action, version);
      return watch ? c.json({ watch: watchCard(watch) }) : c.json(failure("CONFLICT", "This watch changed. Refresh and try again.", c.get("requestId")), 409);
    })
    .get("/v1/habits", auth, async (c) => c.json(await listHabits(c.get("userId"))))
    .patch("/v1/habits/:id", auth, validator("json", (value, c) => {
      const parsed = habitChangeSchema.safeParse(value);
      if (!parsed.success || !z.string().uuid().safeParse(c.req.param("id")).success) return c.json(failure("INVALID_CHANGE", "Choose a valid change", c.get("requestId")), 400);
      return parsed.data;
    }), async (c) => {
      const habit = await changeHabit(c.get("userId"), c.req.param("id"), c.req.valid("json"));
      return habit ? c.json({ habit }) : c.json(failure("CONFLICT", "This changed. Refresh and try again.", c.get("requestId")), 409);
    })
    .delete("/v1/habits/:id", auth, async (c) => {
      if (!z.string().uuid().safeParse(c.req.param("id")).success) return c.json(failure("INVALID_ID", "Invalid habit", c.get("requestId")), 400);
      return (await removeHabit(c.get("userId"), c.req.param("id"))) ? c.body(null, 204) : c.json(failure("NOT_FOUND", "Not found", c.get("requestId")), 404);
    })
    .delete("/v1/habits", auth, async (c) => {
      await clearHabits(c.get("userId"));
      return c.body(null, 204);
    })
    .delete("/v1/habits/topics/:topic", auth, async (c) => {
      await removeTopic(c.get("userId"), decodeURIComponent(c.req.param("topic")).slice(0, 60));
      return c.body(null, 204);
    })
    .post("/v1/habits/settings", auth, validator("json", (value, c) => {
      const parsed = habitSettingsSchema.safeParse(value);
      if (!parsed.success) return c.json(failure("INVALID_SETTINGS", "Choose valid settings", c.get("requestId")), 400);
      return parsed.data;
    }), async (c) => {
      try {
        return c.json(await saveHabitSettings(c.get("userId"), c.req.valid("json")));
      } catch (error) {
        if (error instanceof HabitSettingsError) return c.json(failure("PLAN", "Learning from your apps and meeting prep come with Plus.", c.get("requestId")), 402);
        throw error;
      }
    })
    .post("/v1/activity", auth, validator("json", (value, c) => {
      const parsed = z.object({ events: z.array(readEventSchema).max(50) }).safeParse(value);
      if (!parsed.success) return c.json(failure("INVALID_EVENTS", "Invalid activity", c.get("requestId")), 400);
      return parsed.data;
    }), async (c) => {
      await recordReads(c.get("userId"), c.req.valid("json").events);
      return c.body(null, 204);
    })
    .post("/v1/composio/webhook", async (c) => {
      const secret = process.env.COMPOSIO_WEBHOOK_SECRET;
      if (!secret) return c.json(failure("NOT_CONFIGURED", "App watches aren't set up", c.get("requestId")), 503);
      let event: Awaited<ReturnType<ReturnType<typeof getComposio>["triggers"]["parse"]>>;
      try {
        event = await getComposio().triggers.parse(c.req.raw, { verifySecret: secret });
      } catch {
        return c.json(failure("BAD_SIGNATURE", "Not from Composio", c.get("requestId")), 401);
      }
      const { payload } = event;
      invalidateIntegrationCache(payload.userId);
      const appEvent = { triggerId: payload.metadata.id, eventId: payload.id || payload.uuid, slug: payload.triggerSlug, payload: payload.payload ?? {} };
      void handleWatchEvent(appEvent)
        .then((result) => (result.handled ? result : recordAppEvent(appEvent)))
        .catch((error) => console.warn("watch_event_failed", { message: error instanceof Error ? error.message : String(error) }));
      return c.body(null, 200);
    })
    .get("/v1/schedules", auth, async c => c.json({ routines: await listRoutines(c.get("userId")) }))
    .get("/v1/morning-brief/settings", auth, async c => c.json({ settings: await getBriefSettings(c.get("userId")) }))
    .put("/v1/morning-brief/settings", auth, validator("json", (value, c) => {
      const parsed = briefSettingsInput.safeParse(value);
      if (!parsed.success) return c.json(failure("INVALID_BRIEF_SETTINGS", "Check the brief time, timezone and sections", c.get("requestId")), 400);
      return parsed.data;
    }), async c => c.json({ settings: await putBriefSettings(c.get("userId"), c.req.valid("json")) }))
    .delete("/v1/morning-brief/muted/:section", auth, async c => {
      const section = z.enum(briefSections).safeParse(c.req.param("section"));
      if (!section.success) return c.json(failure("INVALID_SECTION", "Invalid brief section", c.get("requestId")), 400);
      return (await restoreBriefSection(c.get("userId"), section.data)) ? c.json({ ok: true }) : c.json(failure("NOT_FOUND", "Brief settings not found", c.get("requestId")), 404);
    })
    .post("/v1/morning-brief/:id/view", auth, async c => {
      const id = c.req.param("id");
      if (!z.string().uuid().safeParse(id).success) return c.json(failure("INVALID_ID", "Invalid brief", c.get("requestId")), 400);
      return (await viewMorningBrief(c.get("userId"), id)) ? c.json({ ok: true }) : c.json(failure("NOT_FOUND", "Brief not found", c.get("requestId")), 404);
    })
    .post("/v1/morning-brief/:id/not-useful", auth, validator("json", (value, c) => {
      const parsed = z.object({ lineId: z.string().min(1).max(200) }).strict().safeParse(value);
      if (!parsed.success) return c.json(failure("INVALID_LINE", "Invalid brief line", c.get("requestId")), 400);
      return parsed.data;
    }), async c => {
      const id = c.req.param("id");
      if (!z.string().uuid().safeParse(id).success) return c.json(failure("INVALID_ID", "Invalid brief", c.get("requestId")), 400);
      return (await markBriefLineNotUseful(c.get("userId"), id, c.req.valid("json").lineId)) ? c.json({ ok: true }) : c.json(failure("NOT_FOUND", "Brief line not found", c.get("requestId")), 404);
    })
    .use("/v1/schedules/:id/*", async (c, next) => {
      if (!z.string().uuid().safeParse(c.req.param("id")).success) return c.json(failure("INVALID_ID", "Invalid schedule", c.get("requestId")), 400);
      await next();
    })
    .patch("/v1/schedules/:id", auth, validator("json", (value, c) => {
      if (!z.string().uuid().safeParse(c.req.param("id")).success) return c.json(failure("INVALID_ID", "Invalid schedule", c.get("requestId")), 400);
      const parsed = z.object({ spec: routineSpecSchema, version: z.number().int().positive() }).safeParse(value);
      if (!parsed.success) return c.json(failure("INVALID_SCHEDULE", "Check the routine details", c.get("requestId")), 400);
      return parsed.data;
    }), async c => {
      const { spec, version } = c.req.valid("json");
      const routine = await editRoutine(c.get("userId"), c.req.param("id"), spec, version);
      return routine ? c.json({ routine }) : c.json(failure("CONFLICT", "Routine changed. Refresh and try again.", c.get("requestId")), 409);
    })
    .post("/v1/schedules/:id/control", auth, validator("json", (value, c) => {
      const parsed = z.object({ action: z.enum(["confirm", "pause", "resume", "cancel"]), version: z.number().int().positive() }).safeParse(value);
      if (!parsed.success) return c.json(failure("INVALID_ACTION", "Choose a valid action", c.get("requestId")), 400);
      return parsed.data;
    }), async c => {
      const { action, version } = c.req.valid("json");
      const routine = await changeRoutine(c.get("userId"), c.req.param("id"), action, version);
      return routine ? c.json({ routine }) : c.json(failure("CONFLICT", "Routine changed. Refresh and try again.", c.get("requestId")), 409);
    })
    .post("/v1/schedules/:id/run", auth, validator("json", (value, c) => {
      const parsed = z.object({ requestKey: z.string().uuid() }).safeParse(value);
      if (!parsed.success) return c.json(failure("INVALID_KEY", "Invalid request key", c.get("requestId")), 400);
      return parsed.data;
    }), async c => c.json({ run: await runRoutineNow(c.get("userId"), c.req.param("id"), c.req.valid("json").requestKey) }, 202))
    .get("/v1/schedules/:id/runs", auth, async c => {
      const runs = await routineHistory(c.get("userId"), c.req.param("id"));
      return runs ? c.json({ runs }) : c.json(failure("NOT_FOUND", "Routine not found", c.get("requestId")), 404);
    })
    .get("/v1/feed", auth, async c => c.json({ items: await getDb().select({ id: findings.delegationId, title: findings.title, summary: findings.summary, readAt: findings.readAt, createdAt: findings.createdAt, status: delegations.status, chatId: delegations.chatId }).from(findings).innerJoin(delegations, eq(findings.delegationId, delegations.id)).where(eq(findings.clerkUserId, c.get("userId"))).orderBy(desc(findings.createdAt)).limit(100) }))
    .get("/v1/return-trips", auth, async c => c.json({ items: await getDb().select({ id: proactiveNotifications.id, title: proactiveNotifications.title, body: proactiveNotifications.body, data: proactiveNotifications.data, createdAt: proactiveNotifications.createdAt })
      .from(proactiveNotifications)
      .where(and(eq(proactiveNotifications.clerkUserId, c.get("userId")), sql`${proactiveNotifications.sourceKey} LIKE 'return-trip:%'`, inArray(proactiveNotifications.status, ["sent", "suppressed"]), gte(proactiveNotifications.createdAt, new Date(Date.now() - 7 * 24 * 60 * 60_000))))
      .orderBy(desc(proactiveNotifications.createdAt)).limit(50) }))
    .post("/v1/feed/:id/read", auth, async c => {
      if (!z.string().uuid().safeParse(c.req.param("id")).success) return c.json(failure("INVALID_ID", "Invalid finding", c.get("requestId")), 400);
      const rows = await getDb().update(findings).set({ readAt: new Date() }).where(and(eq(findings.delegationId, c.req.param("id")), eq(findings.clerkUserId, c.get("userId")))).returning({ id: findings.delegationId });
      return rows.length ? c.json({ ok: true }) : c.json(failure("NOT_FOUND", "Finding not found", c.get("requestId")), 404);
    })
    .get("/v1/runs/:id/deliveries", auth, async c => {
      if (!(await runSnapshot(c.get("userId"), c.req.param("id")))) return c.json(failure("NOT_FOUND", "Run not found", c.get("requestId")), 404);
      return c.json({ deliveries: await getDb().select({ id: deliveries.id, status: deliveries.status, error: deliveries.error }).from(deliveries).where(eq(deliveries.delegationId, c.req.param("id"))) });
    })
    .post("/v1/runs/:id/deliveries/retry", auth, async c => (await retryDelivery(c.get("userId"), c.req.param("id"))) ? c.json({ ok: true }) : c.json(failure("NOT_FOUND", "Run not found", c.get("requestId")), 404))
    .post("/v1/devices/status", auth, validator("json", (value, c) => {
      const parsed = z.object({ token: z.string().regex(/^(ExponentPushToken|ExpoPushToken)\[[A-Za-z0-9_-]+\]$/) }).safeParse(value);
      if (!parsed.success) return c.json(failure("INVALID_DEVICE", "Invalid device", c.get("requestId")), 400);
      return parsed.data;
    }), async c => {
      const [device] = await getDb().select({ enabled: deviceTokens.enabled }).from(deviceTokens).where(and(eq(deviceTokens.token, c.req.valid("json").token), eq(deviceTokens.clerkUserId, c.get("userId"))));
      return c.json({ enabled: device?.enabled === true });
    })
    .post("/v1/devices/timezone", auth, validator("json", (value, c) => {
      const parsed = z.object({
        token: z.string().regex(/^(ExponentPushToken|ExpoPushToken)\[[A-Za-z0-9_-]+\]$/),
        timezone: routineSpecSchema.shape.timezone,
      }).strict().safeParse(value);
      if (!parsed.success) return c.json(failure("INVALID_DEVICE", "Invalid device timezone", c.get("requestId")), 400);
      return parsed.data;
    }), async c => {
      await getDb().update(deviceTokens).set({ timezone: c.req.valid("json").timezone, updatedAt: new Date() })
        .where(and(eq(deviceTokens.token, c.req.valid("json").token), eq(deviceTokens.clerkUserId, c.get("userId"))));
      return c.json({ ok: true });
    })
    .post("/v1/devices/disable", auth, validator("json", (value, c) => {
      const parsed = z.object({ token: z.string().min(1).max(300) }).safeParse(value);
      if (!parsed.success) return c.json(failure("INVALID_DEVICE", "Invalid device", c.get("requestId")), 400);
      return parsed.data;
    }), async c => {
      await getDb().delete(deviceTokens).where(and(eq(deviceTokens.token, c.req.valid("json").token), eq(deviceTokens.clerkUserId, c.get("userId"))));
      return c.json({ ok: true });
    })
    .post("/v1/devices", auth, validator("json", (value, c) => {
      const parsed = z.object({ token: z.string().regex(/^(ExponentPushToken|ExpoPushToken)\[[A-Za-z0-9_-]+\]$/), enabled: z.boolean(), timezone: routineSpecSchema.shape.timezone, quietStart: z.number().int().min(0).max(23), quietEnd: z.number().int().min(0).max(23) }).safeParse(value);
      if (!parsed.success) return c.json(failure("INVALID_DEVICE", "Invalid notification settings", c.get("requestId")), 400);
      return parsed.data;
    }), async c => {
      const settings = c.req.valid("json");
      const [existing] = await getDb().select().from(deviceTokens).where(eq(deviceTokens.token, settings.token));
      if (existing && existing.clerkUserId !== c.get("userId")) return c.json(failure("CONFLICT", "This device is registered to another account", c.get("requestId")), 409);
      await getDb().insert(deviceTokens).values({ ...settings, clerkUserId: c.get("userId"), updatedAt: new Date() }).onConflictDoUpdate({ target: deviceTokens.token, set: { ...settings, updatedAt: new Date() }, setWhere: eq(deviceTokens.clerkUserId, c.get("userId")) });
      return c.json({ ok: true });
    })
    // Where you're signed in (Settings → Account): phones by a hash of their push token, never the token itself.
    .get("/v1/devices", auth, async (c) => {
      const userId = c.get("userId");
      return c.json(await listSignedInDevices(userId, (deviceId) => pcRegistry.online(deviceId, userId), dependencies.devices));
    })
    // Signs a phone out of notifications (turns them off, as the phone's own switch does).
    .delete("/v1/devices/phone/:id", auth, async (c) =>
      (await signOutPhone(c.get("userId"), c.req.param("id"), dependencies.devices)) ? c.json({ ok: true }) : c.json(failure("NOT_FOUND", "Phone not found", c.get("requestId")), 404))
    .post("/v1/attachments", bodyLimit({ maxSize: MAX_ATTACHMENT_BYTES + 64_000, onError: (c) => c.json(failure("TOO_LARGE", "Files must be 4 MB or smaller", c.get("requestId")), 413) }), auth, async (c) => {
      const body = await c.req.parseBody().catch(() => null);
      const file = body?.file;
      if (!(file instanceof File)) return c.json(failure("INVALID_FILE", "Choose a file to attach", c.get("requestId")), 400);
      const contentType = resolveContentType(file.name, file.type);
      if (!contentType) return c.json(failure("UNSUPPORTED_FILE", "Attach a photo, PDF, or text file", c.get("requestId")), 415);
      if (!file.size || file.size > MAX_ATTACHMENT_BYTES) return c.json(failure("TOO_LARGE", "Files must be 4 MB or smaller", c.get("requestId")), 413);
      await assertUsage(c.get("userId"), "attachment");
      const attachment = await saveAttachment(c.get("userId"), { name: file.name || "attachment", contentType, bytes: Buffer.from(await file.arrayBuffer()) });
      void analyzeAttachment(attachment.id).catch((error) => console.warn("attachment_analysis_failed", { id: attachment.id, message: error instanceof Error ? error.message : String(error) }));
      return c.json({ attachment }, 201);
    })
    .post("/v1/transcribe", auth, async (c) => {
      if (!transcriptionConfigured()) return c.json(failure("TRANSCRIPTION_UNAVAILABLE", "Voice typing isn’t set up on this server yet", c.get("requestId")), 503);
      await assertUsage(c.get("userId"), "transcribe");
      const header = c.req.header("content-type") ?? "";
      let bytes: ArrayBuffer | null = null;
      let contentType = header.split(";")[0]!.trim();
      if (contentType.startsWith("audio/")) {
        bytes = await c.req.arrayBuffer().catch(() => null);
      } else {
        const audio = (await c.req.parseBody().catch(() => null))?.audio;
        if (audio instanceof File) {
          contentType = audio.type || "audio/mp4";
          bytes = await audio.arrayBuffer();
        }
      }
      if (!bytes?.byteLength) return c.json(failure("INVALID_AUDIO", "No recording was received", c.get("requestId")), 400);
      if (!contentType.startsWith("audio/")) return c.json(failure("INVALID_AUDIO", "That isn’t an audio recording", c.get("requestId")), 400);
      const names = await listMatesAndGroups(c.get("userId"))
        .then((list) => list.mates.map((mate) => mate.name))
        .catch(() => [] as string[]);
      const started = Date.now();
      try {
        const text = await transcribe(bytes, { contentType, keyterms: keytermsFor(names), signal: c.req.raw.signal });
        console.info("transcription_done", { requestId: c.get("requestId"), bytes: bytes.byteLength, ms: Date.now() - started, empty: !text });
        const seconds = Math.max(1, Math.round((bytes.byteLength * 8) / 32_000));
        void recordUsage({ userId: c.get("userId"), source: "transcribe", provider: "deepgram", seconds, costMicros: perMinute("TRANSCRIBE_MINUTE", seconds), estimated: true });
        return c.json({ text });
      } catch (error) {
        console.warn("transcription_failed", { requestId: c.get("requestId"), message: error instanceof Error ? error.message : String(error) });
        return c.json(failure("TRANSCRIPTION_FAILED", "Couldn’t transcribe that. Try again.", c.get("requestId")), 502);
      }
    })
    .get("/v1/attachments/:id", auth, async (c) => {
      const row = await getAttachment(c.get("userId"), c.req.param("id"));
      if (!row) return c.json(failure("NOT_FOUND", "Attachment not found", c.get("requestId")), 404);
      const picture = row.contentType.startsWith("image/");
      return c.body(new Uint8Array(row.data), 200, {
        "content-type": row.contentType, "cache-control": "private, max-age=31536000, immutable", "content-length": String(row.size), "x-content-type-options": "nosniff",
        ...(picture ? {} : { "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(row.name)}` }),
      });
    })
    .get("/v1/github", auth, async (c) => {
      if (!githubConfigured()) return c.json({ configured: false as const, installations: [], repos: [] });
      const userId = c.get("userId");
      const [installations, repos] = await Promise.all([listInstallations(userId), listRepos(userId).catch(() => [])]);
      return c.json({ configured: true as const, installations: installations.map((item) => ({ id: item.installationId, account: item.accountLogin })), repos: repos.map((repo) => ({ fullName: repo.fullName, private: repo.private })) });
    })
    .get("/v1/github/install", auth, (c) =>
      githubConfigured() ? c.json({ url: installUrl(c.get("userId"), c.req.query("returnTo")) }) : c.json(failure("NOT_CONFIGURED", "GitHub isn’t set up on this server yet.", c.get("requestId")), 503),
    )
    .get("/v1/github/callback", async (c) => {
      const rawState = c.req.query("state") ?? "";
      const state = verifyState(rawState);
      const back = (status: string, reason?: string) =>
        c.redirect(`${state?.returnTo ?? safeReturn(undefined)}${state?.returnTo.includes("?") ? "&" : "?"}github=${status}${reason ? `&reason=${reason}` : ""}`);
      if (!state) {
        console.warn("github_connect_failed", { reason: "expired" });
        return back("failed", "expired");
      }
      const code = c.req.query("code");
      try {
        if (!code) return c.redirect(authorizeUrl(rawState));
        await completeInstall(state.userId, code);
        return back("connected");
      } catch (error) {
        const reason = error instanceof ConnectError ? error.reason : "error";
        console.warn("github_connect_failed", { reason, message: error instanceof Error ? error.message : String(error) });
        return back("failed", reason);
      }
    })
    .get("/v1/slack", auth, async (c) => {
      if (!slackConfigured()) return c.json({ configured: false as const, workspaces: [] });
      const links = await listLinks(c.get("userId"));
      return c.json({ configured: true as const, workspaces: links.map((link) => ({ id: link.teamId, name: link.teamName })) });
    })
    .get("/v1/slack/install", auth, (c) =>
      slackConfigured() ? c.json({ url: slackInstallUrl(c.get("userId"), safeReturn(c.req.query("returnTo"))) }) : c.json(failure("NOT_CONFIGURED", "Slack isn’t set up on this server yet.", c.get("requestId")), 503),
    )
    .get("/v1/slack/callback", async (c) => {
      const state = verifyInstallState(c.req.query("state") ?? "");
      const returnTo = safeReturn(state?.returnTo);
      const back = (status: string, reason?: string) => c.redirect(`${returnTo}${returnTo.includes("?") ? "&" : "?"}slack=${status}${reason ? `&reason=${reason}` : ""}`);
      if (!state) return back("failed", "expired");
      const code = c.req.query("code");
      if (!code) return back("failed", c.req.query("error") === "access_denied" ? "cancelled" : "oauth");
      try {
        await completeSlackInstall(state.userId, code);
        return back("connected");
      } catch (error) {
        console.warn("slack_install_failed", { message: error instanceof Error ? error.message : String(error) });
        return back("failed", "oauth");
      }
    })
    .post("/v1/slack/link", auth, validator("json", (value, c) => {
      const parsed = z.object({ token: z.string().min(10).max(1000) }).safeParse(value);
      return parsed.success ? parsed.data : c.json(failure("INVALID_LINK", "That link isn’t valid", c.get("requestId")), 400);
    }), async (c) => {
      try {
        return c.json(await completeLink(c.get("userId"), c.req.valid("json").token));
      } catch (error) {
        if (error instanceof LinkError) return c.json(failure("LINK_FAILED", error.message, c.get("requestId")), 400);
        throw error;
      }
    })
    .delete("/v1/slack/link/:teamId", auth, async (c) => {
      await unlink(c.get("userId"), c.req.param("teamId"));
      return c.json({ ok: true });
    })
    .post("/v1/meetings", auth, validator("json", (value, c) => {
      const parsed = startMeetingSchema.safeParse(value);
      return parsed.success ? parsed.data : c.json(failure("INVALID_MEETING", "Send a meeting link and a mate", c.get("requestId")), 400);
    }), async (c) => {
      try {
        return c.json(await startMeeting(c.get("userId"), c.req.valid("json")));
      } catch (error) {
        if (error instanceof MeetingError) return c.json(failure(error.code, error.message, c.get("requestId")), error.code === "NOT_CONFIGURED" ? 503 : error.code === "RECALL_FAILED" ? 502 : 400);
        throw error;
      }
    })
    .post("/v1/meetings/:id/leave", auth, async (c) => c.json({ ok: await leaveMeeting(c.req.param("id"), undefined, c.get("userId")) }))
    .post("/v1/recall/webhook", async (c) => {
      const raw = await c.req.text();
      if (!verifyRecallWebhook(raw, (name) => c.req.header(name))) return c.json(failure("BAD_SIGNATURE", "Not from Recall", c.get("requestId")), 401);
      void handleRecallEvent(JSON.parse(raw)).catch((error) => console.warn("recall_event_failed", { message: error instanceof Error ? error.message : String(error) }));
      return c.body(null, 200);
    })
    .post("/v1/texting/webhook", async (c) => {
      const raw = await c.req.text();
      const event = verifiedEvent(raw, Object.fromEntries(c.req.raw.headers));
      if (!event) return c.json(failure("BAD_SIGNATURE", "Not from Linq", c.get("requestId")), 401);
      const done = (error: unknown) => console.warn("text_event_failed", { type: event.event_type, message: error instanceof Error ? error.message : String(error) });
      // The SDK's union doesn't narrow on event_type; these are the payloads Linq documents for each.
      if (event.event_type === "message.received") void handleIncomingText(event as unknown as Parameters<typeof handleIncomingText>[0]).catch(done);
      else if (event.event_type === "phone_number.status_updated") void handleLineUpdate(event.data as unknown as Parameters<typeof handleLineUpdate>[0]).catch(done);
      return c.body(null, 200);
    })
    .get("/v1/texting/voice/:file", async (c) => {
      const id = c.req.param("file").replace(/\.mp3$/, "");
      const userId = c.req.query("u") ?? "";
      if (!voiceNoteAllowed(userId, id, Number(c.req.query("e")), c.req.query("s") ?? "")) return c.json(failure("NOT_FOUND", "Not found", c.get("requestId")), 404);
      const row = await getAttachment(userId, id);
      if (!row || row.contentType !== "audio/mpeg") return c.json(failure("NOT_FOUND", "Not found", c.get("requestId")), 404);
      return c.body(new Uint8Array(row.data), 200, { "content-type": "audio/mpeg", "cache-control": "private, max-age=86400" });
    })
    .get("/v1/texting/open", (c) => {
      const chat = c.req.query("chat") ?? "";
      const target = /^[w-]{1,80}$/.test(chat) ? `mates://?notificationChatId=${encodeURIComponent(chat)}` : "mates://";
      return c.html(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="refresh" content="0;url=${target}"><title>Open Mates</title><body style="font-family:system-ui;padding:32px;line-height:1.5"><h1 style="font-size:22px">Opening Mates…</h1><p>If nothing happens, open Mates on your phone, or <a href="${target}">tap here</a>.</p></body>`);
    })
    .get("/v1/texting", auth, async (c) => {
      const userId = c.get("userId");
      const available = textingConfigured() && canText(await userPlan(userId));
      return c.json({ available, links: available ? await linksOf(userId) : [] });
    })
    .post("/v1/texting/code", auth, async (c) => {
      const userId = c.get("userId");
      if (!textingConfigured()) return c.json(failure("TEXTING_UNAVAILABLE", "Texting isn’t set up on this server.", c.get("requestId")), 503);
      if (!canText(await userPlan(userId))) return c.json(failure("TEXTING_PLAN", "Texting your mates comes with Pro and Max.", c.get("requestId")), 403);
      const code = await newCodeFor(userId);
      return code ? c.json(code) : c.json(failure("TEXTING_UNAVAILABLE", "Couldn’t get a number to text right now. Try again in a moment.", c.get("requestId")), 503);
    })
    .delete("/v1/texting/links/:handle", auth, async (c) => {
      const removed = await unlinkPhone(c.get("userId"), decodeURIComponent(c.req.param("handle")));
      return removed ? c.json({ ok: true }) : c.json(failure("NOT_FOUND", "That number isn’t linked.", c.get("requestId")), 404);
    })
    .post("/v1/slack/events", async (c) => {
      const raw = await c.req.text();
      if (!verifySlackSignature(raw, c.req.header("x-slack-request-timestamp"), c.req.header("x-slack-signature"))) return c.json(failure("BAD_SIGNATURE", "Not from Slack", c.get("requestId")), 401);
      const body = JSON.parse(raw) as { type: string; challenge?: string };
      if (body.type === "url_verification") return c.json({ challenge: body.challenge });
      void handleSlackEvent(body).catch((error) => console.warn("slack_event_failed", { message: error instanceof Error ? error.message : String(error) }));
      return c.body(null, 200);
    })
    .post("/v1/slack/commands", async (c) => {
      const raw = await c.req.text();
      if (!verifySlackSignature(raw, c.req.header("x-slack-request-timestamp"), c.req.header("x-slack-signature"))) return c.json(failure("BAD_SIGNATURE", "Not from Slack", c.get("requestId")), 401);
      const form = new URLSearchParams(raw);
      if (!form.get("text")?.trim()) return c.json({ response_type: "ephemeral", text: "Tell me what you need, like `/mates ask Ama to find a venue for Saturday`." });
      void handleSlashCommand(form).catch((error) => console.warn("slack_command_failed", { message: error instanceof Error ? error.message : String(error) }));
      return c.json({ response_type: "ephemeral", text: "Got it. Your mate will reply here." });
    })
    .post("/v1/slack/interactions", async (c) => {
      const raw = await c.req.text();
      if (!verifySlackSignature(raw, c.req.header("x-slack-request-timestamp"), c.req.header("x-slack-signature"))) return c.json(failure("BAD_SIGNATURE", "Not from Slack", c.get("requestId")), 401);
      const payload = JSON.parse(new URLSearchParams(raw).get("payload") ?? "{}");
      void handleInteraction(payload).catch((error) => console.warn("slack_interaction_failed", { message: error instanceof Error ? error.message : String(error) }));
      return c.body(null, 200);
    })
    .get("/v1/slack/open", (c) => {
      const to = c.req.query("to") === "connections" ? "connections" : "";
      const target = `mates://${to}`;
      return c.html(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="refresh" content="0;url=${target}"><title>Open Mates</title><body style="font-family:system-ui;padding:32px;line-height:1.5"><h1 style="font-size:22px">Opening Mates…</h1><p>If nothing happens, open Mates on your phone, or <a href="${target}">tap here</a>.</p></body>`);
    })
    .get("/v1/slack/connect", (c) => {
      const team = c.req.query("team") ?? "";
      const user = c.req.query("user") ?? "";
      if (!/^[A-Z0-9]{2,32}$/.test(team) || !/^[A-Z0-9]{2,32}$/.test(user)) return c.text("This link isn’t valid. Ask Mates in Slack for a new one.", 400);
      const target = slackLinkUrl(team, user);
      return c.html(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="refresh" content="0;url=${target}"><title>Connect Mates</title><body style="font-family:system-ui;padding:32px;line-height:1.5"><h1 style="font-size:22px">Opening Mates…</h1><p>If nothing happens, open this page on your phone with Mates installed, or <a href="${target}">tap here</a>.</p></body>`);
    })
    // Your recent runs, for the desktop's sidebar.
    .get("/v1/code-runs", auth, async (c) => c.json({ runs: await listCodeRuns(c.get("userId")) }))
    .get("/v1/code-runs/:id", auth, async (c) => {
      if (!z.string().uuid().safeParse(c.req.param("id")).success) return c.json(failure("INVALID_ID", "Invalid run", c.get("requestId")), 400);
      const run = await ownedCodeRun(c.get("userId"), c.req.param("id"));
      return run ? c.json({ card: codeCard(run) }) : c.json(failure("NOT_FOUND", "Run not found", c.get("requestId")), 404);
    })
    // Puts back a finished project run's changes, keeping anything changed since (code-undo.ts).
    .post("/v1/code-runs/:id/undo", auth, async (c) => {
      if (!z.string().uuid().safeParse(c.req.param("id")).success) return c.json(failure("INVALID_ID", "Invalid run", c.get("requestId")), 400);
      const outcome = await undoRun(c.get("userId"), c.req.param("id"));
      return "result" in outcome ? c.json(outcome.result) : c.json(failure("CONFLICT", outcome.error, c.get("requestId")), 409);
    })
    .post("/v1/code-runs/:id/cancel", auth, async (c) => {
      if (!z.string().uuid().safeParse(c.req.param("id")).success) return c.json(failure("INVALID_ID", "Invalid run", c.get("requestId")), 400);
      const run = await cancelCodeRun(c.get("userId"), c.req.param("id"));
      return run ? c.json({ card: codeCard(run) }) : c.json(failure("CONFLICT", "This run has already finished.", c.get("requestId")), 409);
    })
    // The run's timeline: every command, edit, reply and approval (`CodeItem`s).
    .get("/v1/code-runs/:id/items", auth, async (c) => {
      if (!z.string().uuid().safeParse(c.req.param("id")).success) return c.json(failure("INVALID_ID", "Invalid run", c.get("requestId")), 400);
      const run = await ownedCodeRun(c.get("userId"), c.req.param("id"));
      if (!run) return c.json(failure("NOT_FOUND", "Run not found", c.get("requestId")), 404);
      const { items } = await codeRunItemsSince(run.id);
      return c.json({ items, status: run.status });
    })
    .get("/v1/code-runs/:id/stream", auth, async (c) => {
      if (!z.string().uuid().safeParse(c.req.param("id")).success) return c.json(failure("INVALID_ID", "Invalid run", c.get("requestId")), 400);
      const userId = c.get("userId");
      const run = await ownedCodeRun(userId, c.req.param("id"));
      if (!run) return c.json(failure("NOT_FOUND", "Run not found", c.get("requestId")), 404);
      return c.body(codeRunStream(run, () => ownedCodeRun(userId, run.id), c.req.raw.signal), 200, {
        "content-type": "text/event-stream; charset=utf-8",
        "cache-control": "no-cache, no-transform",
        "x-accel-buffering": "no",
      });
    })
    // A message while the run works: the coder takes it at its next safe point.
    .post("/v1/code-runs/:id/messages", auth, async (c) => {
      if (!z.string().uuid().safeParse(c.req.param("id")).success) return c.json(failure("INVALID_ID", "Invalid run", c.get("requestId")), 400);
      const body = z.object({ text: z.string().trim().min(1).max(4_000) }).safeParse(await c.req.json().catch(() => null));
      if (!body.success) return c.json(failure("INVALID_REQUEST", "Write a message.", c.get("requestId")), 400);
      const run = await ownedCodeRun(c.get("userId"), c.req.param("id"));
      if (!run) return c.json(failure("NOT_FOUND", "Run not found", c.get("requestId")), 404);
      // A run on your computer: the message goes over the link, to the coder there.
      if (run.deviceId && ["cloning", "coding", "checking", "pushing"].includes(run.status)) {
        return (await steerOnDevice(run, body.data.text)) ? c.json({ ok: true }) : c.json(failure("CONFLICT", "Your computer didn’t answer. Is Mates open there?", c.get("requestId")), 409);
      }
      if (!run.engineUrl) return c.json(failure("CONFLICT", "The coder isn’t working on this run any more. Ask your mate for a follow-up instead.", c.get("requestId")), 409);
      return c.json({ item: await sendCodeMessage(run, body.data.text) });
    })
    // The phone's Live Activity for a run: its push token, so the run's progress can reach a locked phone.
    .post("/v1/code-runs/:id/live-activity", auth, async (c) => {
      if (!z.string().uuid().safeParse(c.req.param("id")).success) return c.json(failure("INVALID_ID", "Invalid run", c.get("requestId")), 400);
      const body = z.object({ activityId: z.string().min(1).max(200), token: z.string().regex(/^[0-9a-fA-F]{32,400}$/) }).safeParse(await c.req.json().catch(() => null));
      if (!body.success) return c.json(failure("INVALID_REQUEST", "Send the activity and its push token.", c.get("requestId")), 400);
      const registered = await registerActivity(c.get("userId"), c.req.param("id"), body.data);
      if (!registered) return c.json(failure("NOT_FOUND", "Run not found", c.get("requestId")), 404);
      syncRunActivitySoon(c.req.param("id"), true);
      return c.json(registered);
    })
    .post("/v1/code-runs/:id/approvals/:requestId", auth, async (c) => {
      if (!z.string().uuid().safeParse(c.req.param("id")).success) return c.json(failure("INVALID_ID", "Invalid run", c.get("requestId")), 400);
      const body = z.object({ decision: z.enum(["accept", "acceptAlways", "decline"]) }).safeParse(await c.req.json().catch(() => null));
      if (!body.success) return c.json(failure("INVALID_REQUEST", "Say accept or decline.", c.get("requestId")), 400);
      if (!/^[A-Za-z0-9_-]{1,100}$/.test(c.req.param("requestId"))) return c.json(failure("INVALID_ID", "Invalid request", c.get("requestId")), 400);
      const run = await ownedCodeRun(c.get("userId"), c.req.param("id"));
      if (!run) return c.json(failure("NOT_FOUND", "Run not found", c.get("requestId")), 404);
      if (run.deviceId) {
        return (await respondOnDevice(run, c.req.param("requestId"), body.data.decision)) ? c.json({ ok: true }) : c.json(failure("CONFLICT", "Your computer didn’t answer. Is Mates open there?", c.get("requestId")), 409);
      }
      const project = run.projectId ? await ownedProject(c.get("userId"), run.projectId) : null;
      const engine = liveEngine(run, project ? projectWorkdir(project) : WORKDIR);
      if (!engine) return c.json(failure("CONFLICT", "This run has already finished.", c.get("requestId")), 409);
      await engine.respond(c.req.param("requestId"), body.data.decision);
      return c.json({ ok: true });
    })
    // Projects: what a mate codes in besides your GitHub repos (code-projects.ts).
    .get("/v1/code-projects", auth, async (c) => c.json({ projects: await listProjects(c.get("userId")) }))
    .post("/v1/code-projects", auth, async (c) => {
      const body = z.object({ name: z.string().trim().min(1).max(80), template: z.string().max(40).optional(), deviceId: z.string().uuid().optional() }).safeParse(await c.req.json().catch(() => null));
      if (!body.success) return c.json(failure("INVALID_REQUEST", "Give the project a name.", c.get("requestId")), 400);
      // With a computer: a folder there, added from the desktop app's settings.
      const result = body.data.deviceId ? await createFolderProject(c.get("userId"), body.data) : await createProject(c.get("userId"), body.data);
      return "project" in result ? c.json(result, 201) : c.json(failure(result.upgrade ? "UPGRADE_REQUIRED" : "INVALID_REQUEST", result.error, c.get("requestId")), result.upgrade ? 402 : 400);
    })
    .patch("/v1/code-projects/:id", auth, async (c) => {
      if (!z.string().uuid().safeParse(c.req.param("id")).success) return c.json(failure("INVALID_ID", "Invalid project", c.get("requestId")), 400);
      const body = z.object({ name: z.string().trim().min(1).max(80) }).safeParse(await c.req.json().catch(() => null));
      if (!body.success) return c.json(failure("INVALID_REQUEST", "Give the project a name.", c.get("requestId")), 400);
      const project = await renameProject(c.get("userId"), c.req.param("id"), body.data.name);
      return project ? c.json({ project }) : c.json(failure("NOT_FOUND", "Project not found", c.get("requestId")), 404);
    })
    .delete("/v1/code-projects/:id", auth, async (c) => {
      if (!z.string().uuid().safeParse(c.req.param("id")).success) return c.json(failure("INVALID_ID", "Invalid project", c.get("requestId")), 400);
      // Its running app goes first, so no sandbox outlives the project unbilled.
      await stopPreview(c.get("userId"), c.req.param("id"));
      const hosting = await siteHosting(c.req.param("id"));
      const outcome = await deleteProject(c.get("userId"), c.req.param("id"));
      // A published site comes down with its project.
      if (outcome === "deleted") await removeSiteHosting(hosting);
      if (outcome === "busy") return c.json(failure("CONFLICT", "The mates are working in this project. Stop that run first.", c.get("requestId")), 409);
      return outcome === "deleted" ? c.json({ ok: true }) : c.json(failure("NOT_FOUND", "Project not found", c.get("requestId")), 404);
    })
    // A cloud project's files as of its last run (code-files.ts): the list, one file, the zip.
    .get("/v1/code-projects/:id/files", auth, async (c) => {
      if (!z.string().uuid().safeParse(c.req.param("id")).success) return c.json(failure("INVALID_ID", "Invalid project", c.get("requestId")), 400);
      const files = await projectFiles(c.get("userId"), c.req.param("id"));
      return files ? c.json(files) : c.json(failure("NOT_FOUND", "Project not found", c.get("requestId")), 404);
    })
    .get("/v1/code-projects/:id/files/raw", auth, async (c) => {
      if (!z.string().uuid().safeParse(c.req.param("id")).success) return c.json(failure("INVALID_ID", "Invalid project", c.get("requestId")), 400);
      const read = await projectFile(c.get("userId"), c.req.param("id"), c.req.query("path") ?? "");
      if (!read) return c.json(failure("NOT_FOUND", "Project not found", c.get("requestId")), 404);
      if ("error" in read) {
        const [status, message] = read.error === "TOO_BIG" ? ([413, "That file is too big to show. Download the project instead."] as const) : read.error === "NO_ARCHIVE" ? ([409, "This project is too big to keep a copy of its files."] as const) : ([404, "That file isn’t in the project."] as const);
        return c.json(failure(read.error, message, c.get("requestId")), status);
      }
      // Always bytes: the app decides how to show a file, and nothing here is ever run as a page.
      return c.body(new Uint8Array(read.bytes), 200, { "content-type": "application/octet-stream", "x-content-type-options": "nosniff", "cache-control": "private, no-store" });
    })
    .get("/v1/code-projects/:id/files/archive", auth, async (c) => {
      if (!z.string().uuid().safeParse(c.req.param("id")).success) return c.json(failure("INVALID_ID", "Invalid project", c.get("requestId")), 400);
      const archive = await projectArchive(c.get("userId"), c.req.param("id"));
      if (!archive) return c.json(failure("NOT_FOUND", "There’s no copy of this project’s files yet.", c.get("requestId")), 404);
      return c.body(new Uint8Array(archive.bytes), 200, { "content-type": "application/zip", "content-disposition": `attachment; filename="${archive.name}"`, "cache-control": "private, no-store" });
    })
    .post("/v1/code-projects/:id/files/refresh", auth, async (c) => {
      if (!z.string().uuid().safeParse(c.req.param("id")).success) return c.json(failure("INVALID_ID", "Invalid project", c.get("requestId")), 400);
      const result = await refreshProjectFiles(c.get("userId"), c.req.param("id")).catch((error: unknown) => ({ error: error instanceof Error ? error.message : "The files couldn’t be read." }));
      return "ok" in result ? c.json(await projectFiles(c.get("userId"), c.req.param("id"))) : c.json(failure("CONFLICT", result.error, c.get("requestId")), 409);
    })
    // A cloud project's published site (code-sites.ts): how it is, whether a name is free, publish it.
    .get("/v1/code-projects/:id/site", auth, async (c) => {
      if (!z.string().uuid().safeParse(c.req.param("id")).success) return c.json(failure("INVALID_ID", "Invalid project", c.get("requestId")), 400);
      const found = await siteFor(c.get("userId"), c.req.param("id"));
      if (!found) return c.json(failure("NOT_FOUND", "Project not found", c.get("requestId")), 404);
      return c.json({ ...found, publishes: found.site ? await sitePublishes(c.get("userId"), c.req.param("id")) : [] });
    })
    .get("/v1/code-projects/:id/site/name", auth, async (c) => {
      if (!z.string().uuid().safeParse(c.req.param("id")).success) return c.json(failure("INVALID_ID", "Invalid project", c.get("requestId")), 400);
      const answer = await checkNameFor(c.get("userId"), c.req.param("id"), (c.req.query("name") ?? "").slice(0, 100));
      return answer ? c.json(answer) : c.json(failure("NOT_FOUND", "Project not found", c.get("requestId")), 404);
    })
    .post("/v1/code-projects/:id/site/publish", auth, async (c) => {
      if (!z.string().uuid().safeParse(c.req.param("id")).success) return c.json(failure("INVALID_ID", "Invalid project", c.get("requestId")), 400);
      const body = z.object({ name: z.string().trim().min(1).max(100).optional() }).safeParse(await c.req.json().catch(() => ({})));
      if (!body.success) return c.json(failure("INVALID_REQUEST", "Give the site a name.", c.get("requestId")), 400);
      const result = await publishSite(c.get("userId"), c.req.param("id"), body.data);
      if ("site" in result) return c.json({ site: result.site }, 202);
      if ("needsName" in result) return c.json({ needsName: true, suggestions: result.suggestions });
      return c.json({ ...failure(result.upgrade ? "UPGRADE_REQUIRED" : "CONFLICT", result.error, c.get("requestId")), suggestions: result.suggestions ?? [] }, result.upgrade ? 402 : 409);
    })
    .patch("/v1/code-projects/:id/site", auth, async (c) => {
      if (!z.string().uuid().safeParse(c.req.param("id")).success) return c.json(failure("INVALID_ID", "Invalid project", c.get("requestId")), 400);
      const body = z.object({ name: z.string().trim().min(1).max(100) }).safeParse(await c.req.json().catch(() => null));
      if (!body.success) return c.json(failure("INVALID_REQUEST", "Give the site a name.", c.get("requestId")), 400);
      return siteChange(c, await renameSite(c.get("userId"), c.req.param("id"), body.data.name));
    })
    .delete("/v1/code-projects/:id/site", auth, async (c) => {
      if (!z.string().uuid().safeParse(c.req.param("id")).success) return c.json(failure("INVALID_ID", "Invalid project", c.get("requestId")), 400);
      return siteChange(c, await unpublishSite(c.get("userId"), c.req.param("id")));
    })
    .post("/v1/code-projects/:id/site/domain", auth, async (c) => {
      if (!z.string().uuid().safeParse(c.req.param("id")).success) return c.json(failure("INVALID_ID", "Invalid project", c.get("requestId")), 400);
      const body = z.object({ domain: z.string().trim().min(1).max(300) }).safeParse(await c.req.json().catch(() => null));
      if (!body.success) return c.json(failure("INVALID_REQUEST", "Type your domain, like bakerygh.com.", c.get("requestId")), 400);
      return siteChange(c, await setCustomDomain(c.get("userId"), c.req.param("id"), body.data.domain));
    })
    .delete("/v1/code-projects/:id/site/domain", auth, async (c) => {
      if (!z.string().uuid().safeParse(c.req.param("id")).success) return c.json(failure("INVALID_ID", "Invalid project", c.get("requestId")), 400);
      return siteChange(c, await removeCustomDomain(c.get("userId"), c.req.param("id")));
    })
    // A project's running app: start it (or get the one running), see how it's doing, stop it.
    .get("/v1/code-projects/:id/preview", auth, async (c) => {
      if (!z.string().uuid().safeParse(c.req.param("id")).success) return c.json(failure("INVALID_ID", "Invalid project", c.get("requestId")), 400);
      return c.json({ preview: await previewFor(c.get("userId"), c.req.param("id")) });
    })
    .post("/v1/code-projects/:id/preview", auth, async (c) => {
      if (!z.string().uuid().safeParse(c.req.param("id")).success) return c.json(failure("INVALID_ID", "Invalid project", c.get("requestId")), 400);
      const body = z.object({ restart: z.boolean().optional() }).safeParse(await c.req.json().catch(() => ({})));
      const result = await startPreview(c.get("userId"), { project: c.req.param("id"), restart: body.success ? body.data.restart : false });
      return "preview" in result ? c.json({ preview: result.preview }, 202) : c.json(failure(result.upgrade ? "UPGRADE_REQUIRED" : "CONFLICT", result.error, c.get("requestId")), result.upgrade ? 402 : 409);
    })
    .delete("/v1/code-projects/:id/preview", auth, async (c) => {
      if (!z.string().uuid().safeParse(c.req.param("id")).success) return c.json(failure("INVALID_ID", "Invalid project", c.get("requestId")), 400);
      return c.json({ stopped: await stopPreview(c.get("userId"), c.req.param("id")) });
    })
    .post("/v1/code-projects/:id/runs", auth, async (c) => {
      if (!z.string().uuid().safeParse(c.req.param("id")).success) return c.json(failure("INVALID_ID", "Invalid project", c.get("requestId")), 400);
      const body = z.object({ task: z.string().trim().min(1).max(8_000), permissionMode: z.enum(["supervised", "auto-accept-edits", "full-access"]).optional() }).safeParse(await c.req.json().catch(() => null));
      if (!body.success) return c.json(failure("INVALID_REQUEST", "Say what to build or change.", c.get("requestId")), 400);
      const result = await startProjectRun(c.get("userId"), null, { project: c.req.param("id"), task: body.data.task, permissionMode: body.data.permissionMode });
      return "card" in result ? c.json({ runId: result.runId, card: result.card }, 201) : c.json(failure(result.upgrade ? "UPGRADE_REQUIRED" : "CONFLICT", result.error, c.get("requestId")), result.upgrade ? 402 : 409);
    })
    .get("/v1/decks/:id", auth, async (c) => {
      const row = await ownedDeck(c.get("userId"), c.req.param("id"));
      return row ? c.json(deckView(row)) : c.json(failure("NOT_FOUND", "Deck not found", c.get("requestId")), 404);
    })
    .post("/v1/decks/:id/edits", auth, async (c) => {
      const body = z.object({ instruction: z.string().trim().min(1).max(2_000), slideIds: z.array(z.string().max(40)).max(20).nullable().optional() }).safeParse(await c.req.json().catch(() => null));
      if (!body.success) return c.json(failure("INVALID_EDIT", "Say what to change.", c.get("requestId")), 400);
      const result = await startDeckEdit(c.get("userId"), c.req.param("id"), body.data.instruction, body.data.slideIds ?? null);
      if ("error" in result) return c.json(failure("CONFLICT", result.error ?? "That change couldn't start.", c.get("requestId")), 409);
      return c.json({ card: result.card });
    })
    .post("/v1/decks/:id/undo", auth, async (c) => {
      const result = await undoDeck(c.get("userId"), c.req.param("id"));
      if (!result.row) return c.json(failure(result.status === 404 ? "NOT_FOUND" : "CONFLICT", result.error ?? "There's nothing to undo.", c.get("requestId")), result.status ?? 409);
      return c.json(deckView(result.row));
    })
    .post("/v1/decks/:id/cancel", auth, async (c) => {
      const row = await cancelDeck(c.get("userId"), c.req.param("id"));
      return row ? c.json(deckView(row)) : c.json(failure("CONFLICT", "This deck is no longer being made.", c.get("requestId")), 409);
    })
    .get("/v1/decks/:id/export.pptx", auth, async (c) => {
      const row = await ownedDeck(c.get("userId"), c.req.param("id"));
      if (!row) return c.json(failure("NOT_FOUND", "Deck not found", c.get("requestId")), 404);
      if (!row.slides.length || !["ready", "editing"].includes(row.status)) return c.json(failure("CONFLICT", "The deck isn't finished yet.", c.get("requestId")), 409);
      const bytes = await renderPptx({ title: row.title, theme: row.theme, meta: row.meta, slides: row.slides, sources: row.sources });
      return new Response(new Uint8Array(bytes), {
        headers: {
          "content-type": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
          "content-disposition": deckFilename(row.title),
          "cache-control": "private, no-store",
        },
      });
    })
    .get("/v1/pages/:id", auth, async (c) => {
      const row = await ownedPage(c.get("userId"), c.req.param("id"));
      return row ? c.json(pageView(row)) : c.json(failure("NOT_FOUND", "Page not found", c.get("requestId")), 404);
    })
    .get("/v1/pages/:id/html", auth, async (c) => {
      const html = await pageHtmlForOwner(c.get("userId"), c.req.param("id"));
      if (!html) return c.json(failure("NOT_FOUND", "Page not found", c.get("requestId")), 404);
      return c.html(html, 200, { "cache-control": "private, no-store" });
    })
    .post("/v1/pages/:id/share", auth, async (c) => {
      const body = z.object({ confirmed: z.boolean().optional() }).safeParse(await c.req.json().catch(() => ({})));
      const result = await sharePage(c.get("userId"), c.req.param("id"), body.success ? body.data.confirmed === true : false);
      if (result.status === "error") return c.json(failure(result.code === 404 ? "NOT_FOUND" : "CONFLICT", result.error, c.get("requestId")), result.code);
      return c.json(result);
    })
    .post("/v1/pages/:id/unshare", auth, async (c) => {
      const card = await unsharePage(c.get("userId"), c.req.param("id"));
      return card ? c.json({ card }) : c.json(failure("NOT_FOUND", "Page not found", c.get("requestId")), 404);
    })
    .post("/v1/pages/:id/undo", auth, async (c) => {
      const result = await undoPage(c.get("userId"), c.req.param("id"));
      if (!result.row) return c.json(failure(result.status === 404 ? "NOT_FOUND" : "CONFLICT", result.error ?? "There's nothing to undo.", c.get("requestId")), result.status ?? 409);
      return c.json(pageView(result.row));
    })
    .get("/v1/pages/:id/app", auth, async (c) => {
      const row = await ownedPage(c.get("userId"), c.req.param("id"));
      if (row?.format !== "app") return c.json(failure("NOT_FOUND", "Live page not found", c.get("requestId")), 404);
      return c.json(appView(row, c.get("userId")));
    })
    .get("/v1/pages/:id/v/:version/doc", async (c) => {
      const pageId = c.req.param("id");
      const version = Number(c.req.param("version"));
      if (!Number.isInteger(version) || version < 1 || !docTokenValid(pageId, version, c.req.query("t") ?? "")) return c.text("Not found", 404);
      const doc = await appDocument(pageId, version);
      return doc ? c.body(doc.html, 200, doc.headers) : c.text("Not found", 404);
    })
    .get("/v1/pages/:id/state", auth, async (c) => {
      const key = c.req.query("key");
      const result = key ? await getState(c.get("userId"), c.req.param("id"), key) : await stateKeys(c.get("userId"), c.req.param("id"));
      return result ? c.json(result) : c.json(failure("NOT_FOUND", "Live page not found", c.get("requestId")), 404);
    })
    .put("/v1/pages/:id/state", auth, async (c) => {
      const body = z.object({ key: z.string().min(1).max(200), value: z.unknown().optional() }).safeParse(await c.req.json().catch(() => null));
      if (!body.success) return c.json(failure("INVALID_STATE", "Send {key, value}.", c.get("requestId")), 400);
      const result = await setState(c.get("userId"), c.req.param("id"), body.data.key, body.data.value);
      return "ok" in result ? c.json({}) : c.json(failure(result.status === 404 ? "NOT_FOUND" : "TOO_LARGE", result.error, c.get("requestId")), result.status);
    })
    .get("/v1/pages/:id/shared", auth, async (c) => {
      const page = await ownedLivePage(c.get("userId"), c.req.param("id"));
      if (!page) return c.json(failure("NOT_FOUND", "Live page not found", c.get("requestId")), 404);
      const key = c.req.query("key");
      return c.json(key ? await sharedStore(page).get(key) : await sharedStore(page).keys());
    })
    .post("/v1/pages/:id/shared", auth, async (c) => {
      const page = await ownedLivePage(c.get("userId"), c.req.param("id"));
      if (!page) return c.json(failure("NOT_FOUND", "Live page not found", c.get("requestId")), 404);
      const body = sharedBody.safeParse(await c.req.json().catch(() => null));
      if (!body.success) return c.json(failure("INVALID_SHARED", "Send {key, value} or {key, item}.", c.get("requestId")), 400);
      const store = sharedStore(page);
      const result = "item" in body.data ? await store.append(body.data.key, body.data.item) : await store.set(body.data.key, body.data.value);
      return "ok" in result ? c.json({}) : c.json(failure(result.status === 404 ? "NOT_FOUND" : "TOO_LARGE", result.error, c.get("requestId")), result.status);
    })
    .delete("/v1/pages/:id/shared", auth, async (c) => {
      const page = await ownedLivePage(c.get("userId"), c.req.param("id"));
      if (!page) return c.json(failure("NOT_FOUND", "Live page not found", c.get("requestId")), 404);
      await sharedStore(page).clear();
      return c.json({});
    })
    .get("/v1/pages/:id/data", auth, async (c) => {
      const page = await ownedLivePage(c.get("userId"), c.req.param("id"));
      return page ? c.json(await pageData(page, c.req.query("name") ?? "")) : c.json(failure("NOT_FOUND", "Live page not found", c.get("requestId")), 404);
    })
    .post("/v1/pages/:id/apps/call", auth, async (c) => {
      if (!visitorAllowed(`apps:${c.get("userId")}`, 30, 60_000)) return c.json(failure("RATE_LIMITED", "Too many calls; slow down.", c.get("requestId")), 429);
      const body = z.object({ app: z.string().regex(/^[a-z0-9_]{2,60}$/), tool: z.string().regex(/^[A-Z0-9_]{3,100}$/), arguments: z.record(z.string(), z.unknown()).optional() }).safeParse(await c.req.json().catch(() => null));
      if (!body.success) return c.json(failure("INVALID_CALL", "Send {app, tool, arguments}.", c.get("requestId")), 400);
      const result = await callAppForPage(c.get("userId"), c.req.param("id"), body.data.app, body.data.tool, body.data.arguments ?? {});
      return "result" in result ? c.json(result) : c.json(failure(result.status === 404 ? "NOT_FOUND" : result.status === 403 ? "FORBIDDEN" : "UNAVAILABLE", result.error, c.get("requestId")), result.status);
    })
    .post("/v1/pages/:id/ask", auth, async (c) => {
      const page = await ownedLivePage(c.get("userId"), c.req.param("id"));
      if (!page?.uses?.uses.includes("ask")) return c.json(failure("NOT_FOUND", "This page doesn't take questions.", c.get("requestId")), 404);
      const body = z.object({ prompt: z.string().trim().min(1).max(4_000) }).safeParse(await c.req.json().catch(() => null));
      if (!body.success) return c.json(failure("INVALID_QUESTION", "Ask a question of up to 4,000 characters.", c.get("requestId")), 400);
      const result = await askPageMate(page, body.data.prompt, false);
      return "text" in result ? c.json(result) : c.json(failure("UNAVAILABLE", result.error, c.get("requestId")), result.status);
    })
    .put("/v1/pages/:id/settings", auth, async (c) => {
      const body = z.object({ visitorAsk: z.boolean() }).safeParse(await c.req.json().catch(() => null));
      if (!body.success) return c.json(failure("INVALID_SETTINGS", "Send {visitorAsk}.", c.get("requestId")), 400);
      const row = await setVisitorAsk(c.get("userId"), c.req.param("id"), body.data.visitorAsk);
      return row ? c.json({ visitorAsk: row.visitorAsk }) : c.json(failure("NOT_FOUND", "Live page not found", c.get("requestId")), 404);
    })
    .get("/v1/page-drafts/:id", auth, async (c) => {
      c.header("cache-control", "no-store");
      const draft = await readDraft(c.get("userId"), c.req.param("id"));
      return draft ? c.json(draft) : c.json(failure("NOT_FOUND", "That page is done or gone.", c.get("requestId")), 404);
    })
    .get("/v1/shared-pages", auth, async (c) => c.json({ pages: await sharedPagesOf(c.get("userId")) }))
    .put("/v1/pages/:id/context", auth, async (c) => {
      const body = z.object({ text: z.string().max(4_000) }).safeParse(await c.req.json().catch(() => null));
      if (!body.success) return c.json(failure("INVALID_CONTEXT", "Send {text}, at most 4,000 characters.", c.get("requestId")), 400);
      return (await setContext(c.get("userId"), c.req.param("id"), body.data.text)) ? c.json({}) : c.json(failure("NOT_FOUND", "Live page not found", c.get("requestId")), 404);
    })
    .post("/v1/pages/:id/cancel", auth, async (c) => {
      const row = await cancelPage(c.get("userId"), c.req.param("id"));
      return row ? c.json(pageView(row)) : c.json(failure("CONFLICT", "This page is no longer being made.", c.get("requestId")), 409);
    })
    .get("/v1/missions", auth, async (c) => {
      const chatId = chatIdSchema.safeParse(c.req.query("chatId"));
      if (!chatId.success) return c.json(failure("INVALID_CHAT_ID", "Invalid chat ID", c.get("requestId")), 400);
      return c.json({ mission: await missionForChat(c.get("userId"), chatId.data) });
    })
    .post("/v1/missions/:id/:action{pause|resume|stop}", auth, async (c) => {
      const mission = await setMissionStatus(c.get("userId"), c.req.param("id"), c.req.param("action") as "pause" | "resume" | "stop");
      return mission ? c.json({ mission }) : c.json(failure("CONFLICT", "This mission can't do that right now.", c.get("requestId")), 409);
    })
    .get("/v1/mates", auth, async (c) => c.json(await listMatesAndGroups(c.get("userId"))))
    .get("/v1/mates/:id/notification-settings", auth, async (c) => {
      const id = c.req.param("id");
      if (!z.string().uuid().safeParse(id).success) return c.json(failure("INVALID_ID", "Invalid mate", c.get("requestId")), 400);
      return c.json({ settings: await getMateNotificationSettings(c.get("userId"), id) });
    })
    .put("/v1/mates/:id/notification-settings", auth, validator("json", (value, c) => {
      const parsed = mateNotificationSettingsInput.safeParse(value);
      if (!parsed.success) return c.json(failure("INVALID_NOTIFICATION_SETTINGS", "Check the notification mode and quiet hours", c.get("requestId")), 400);
      return parsed.data;
    }), async (c) => {
      const id = c.req.param("id");
      if (!z.string().uuid().safeParse(id).success) return c.json(failure("INVALID_ID", "Invalid mate", c.get("requestId")), 400);
      return c.json({ settings: await putMateNotificationSettings(c.get("userId"), id, c.req.valid("json")) });
    })
    .post("/v1/mates", auth, validator("json", (value, c) => {
      const parsed = mateInputSchema.safeParse(value);
      if (!parsed.success) return c.json(failure("INVALID_MATE", "Give your mate a name, a role and a colour", c.get("requestId")), 400);
      return parsed.data;
    }), async (c) => c.json({ mate: await createMate(c.get("userId"), c.req.valid("json")) }, 201))
    .patch("/v1/mates/:id", auth, validator("json", (value, c) => {
      const parsed = mateUpdateSchema.safeParse(value);
      if (!parsed.success) return c.json(failure("INVALID_MATE", "Check the mate's details", c.get("requestId")), 400);
      return parsed.data;
    }), async (c) => c.json({ mate: await updateMate(c.get("userId"), c.req.param("id"), c.req.valid("json")) }))
    .post("/v1/leader", auth, validator("json", (value, c) => {
      const parsed = leaderSetupSchema.safeParse(value);
      if (!parsed.success) return c.json(failure("INVALID_MATE", "Check your mate's name, shape and colour", c.get("requestId")), 400);
      return parsed.data;
    }), async (c) => c.json({ mate: await setupLeader(c.get("userId"), c.req.valid("json")) }))
    .delete("/v1/mates/:id", auth, async (c) => {
      await deleteMate(c.get("userId"), c.req.param("id"));
      return c.json({ ok: true });
    })
    .post("/v1/groups", auth, validator("json", (value, c) => {
      const parsed = groupInputSchema.safeParse(value);
      if (!parsed.success) return c.json(failure("INVALID_GROUP", "Name the group and pick 2 to 8 mates", c.get("requestId")), 400);
      return parsed.data;
    }), async (c) => c.json({ group: await createGroup(c.get("userId"), c.req.valid("json")) }, 201))
    .patch("/v1/groups/:chatId", auth, validator("json", (value, c) => {
      const parsed = groupUpdateSchema.safeParse(value);
      if (!parsed.success) return c.json(failure("INVALID_GROUP", "Check the group's details", c.get("requestId")), 400);
      return parsed.data;
    }), async (c) => c.json({ group: await updateGroup(c.get("userId"), c.req.param("chatId"), c.req.valid("json")) }))
    .delete("/v1/groups/:chatId", auth, async (c) => {
      await deleteGroup(c.get("userId"), c.req.param("chatId"));
      return c.json({ ok: true });
    })
    .post("/v1/undo/:id", auth, async (c) => {
      const outcome = await runUndo(c.get("userId"), c.req.param("id"));
      if (outcome === "done") return c.json({ ok: true });
      return outcome === "not_found"
        ? c.json(failure("NOT_FOUND", "This can no longer be undone.", c.get("requestId")), 404)
        : c.json(failure("UNDO_FAILED", "Couldn’t undo that. Check the app directly.", c.get("requestId")), 502);
    })
    .get("/v1/reminders", auth, async (c) => c.json({ reminders: await upcomingReminders(c.get("userId")) }))
    .post("/v1/reminders/:id/cancel", auth, async (c) =>
      (await cancelReminder(c.get("userId"), c.req.param("id"))) ? c.json({ ok: true }) : c.json(failure("NOT_FOUND", "Reminder not found", c.get("requestId")), 404))
    .get("/v1/conversation-history", auth, async (c) => {
      const query = z.string().trim().max(200).safeParse(c.req.query("q") ?? "");
      if (!query.success) return c.json(failure("INVALID_QUERY", "Keep your search under 200 characters", c.get("requestId")), 400);
      const lease = acquireHistorySearch(c.get("userId"));
      if (!lease.allowed) {
        c.header("retry-after", String(lease.retryAfter));
        return c.json(failure("RATE_LIMITED", "Please wait before searching again", c.get("requestId")), 429);
      }
      try {
        return c.json({ moments: await searchConversationHistory(c.get("userId"), query.data) });
      } finally { lease.release(); }
    })
    .post("/v1/memories", auth, validator("json", (value, c) => {
      const parsed = memoryInputSchema.safeParse(value);
      if (!parsed.success) return c.json(failure("INVALID_MEMORY", "Write a short note, up to 500 characters", c.get("requestId")), 400);
      return parsed.data;
    }), async (c) => c.json({ memory: await saveMemory(c.get("userId"), { ...c.req.valid("json"), source: "explicit" }) }, 201))
    .get("/v1/memories", auth, async (c) => c.json({ memories: await listMemories(c.get("userId")), settings: await memorySettings(c.get("userId")) }))
    .get("/v1/about", auth, async (c) => c.json(await getAbout(c.get("userId"))))
    .put("/v1/about", auth, validator("json", (value, c) => {
      const parsed = aboutSchema.safeParse(value);
      if (!parsed.success) return c.json(failure("INVALID_ABOUT", "Keep it under 4,000 characters", c.get("requestId")), 400);
      return parsed.data;
    }), async (c) => c.json(await saveAbout(c.get("userId"), c.req.valid("json"))))
    .patch("/v1/memories/:id", auth, validator("json", (value, c) => {
      const parsed = memoryInputSchema.partial().extend({ mateId: z.null().optional() }).safeParse(value);
      if (!parsed.success) return c.json(failure("INVALID_MEMORY", "Write the memory as a short sentence", c.get("requestId")), 400);
      return parsed.data;
    }), async (c) => {
      const memory = await updateMemory(c.get("userId"), c.req.param("id"), c.req.valid("json"));
      return memory ? c.json({ memory }) : c.json(failure("NOT_FOUND", "Memory not found", c.get("requestId")), 404);
    })
    .delete("/v1/memories/:id", auth, async (c) =>
      (await forgetMemory(c.get("userId"), c.req.param("id"))) ? c.json({ ok: true }) : c.json(failure("NOT_FOUND", "Memory not found", c.get("requestId")), 404))
    .delete("/v1/memories", auth, async (c) => {
      const source = c.req.query("source");
      if (source !== undefined) {
        const parsed = z.enum(IMPORT_SOURCES).safeParse(source.replace(/^import:/, ""));
        if (!source.startsWith("import:") || !parsed.success) return c.json(failure("INVALID_SOURCE", "Unknown import", c.get("requestId")), 400);
        return c.json({ ok: true, removed: await forgetImported(c.get("userId"), parsed.data) });
      }
      await forgetAllMemories(c.get("userId"));
      return c.json({ ok: true });
    })
    .get("/v1/memories/export", auth, async (c) => c.json(await exportMemories(c.get("userId"))))
    .get("/v1/permissions", auth, async (c) => c.json({ grants: await listGrants(c.get("userId")) }))
    .delete("/v1/permissions/:id", auth, async (c) =>
      (await removeGrant(c.get("userId"), c.req.param("id"))) ? c.json({ ok: true }) : c.json(failure("NOT_FOUND", "Permission not found", c.get("requestId")), 404))
    .post("/v1/memories/import", auth, validator("json", (value, c) => {
      const parsed = importRequestSchema.safeParse(value);
      if (!parsed.success) return c.json(failure("INVALID_IMPORT", `Paste between 20 and ${MAX_IMPORT_CHARS.toLocaleString("en")} characters`, c.get("requestId")), 400);
      return parsed.data;
    }), async (c) => {
      await assertUsage(c.get("userId"), "memory-import");
      try {
        return c.json(await previewImport(c.get("userId"), c.req.valid("json")));
      } catch (error) {
        if (error instanceof ImportError) return c.json(failure(error.code, error.message, c.get("requestId")), IMPORT_STATUS[error.code]);
        throw error;
      }
    })
    .post("/v1/memories/import/confirm", auth, validator("json", (value, c) => {
      const parsed = importConfirmSchema.safeParse(value);
      if (!parsed.success) return c.json(failure("INVALID_IMPORT", "Choose up to 150 memories to import", c.get("requestId")), 400);
      return parsed.data;
    }), async (c) => {
      try {
        return c.json(await confirmImport(c.get("userId"), c.req.valid("json")));
      } catch (error) {
        if (error instanceof ImportError) return c.json(failure(error.code, error.message, c.get("requestId")), IMPORT_STATUS[error.code]);
        throw error;
      }
    })
    .patch("/v1/memory-settings", auth, validator("json", (value, c) => {
      const parsed = memorySettingsSchema.safeParse(value);
      if (!parsed.success) return c.json(failure("INVALID_SETTINGS", "Invalid memory settings", c.get("requestId")), 400);
      return parsed.data;
    }), async (c) => {
      const settings = await updateMemorySettings(c.get("userId"), c.req.valid("json"));
      if (c.req.valid("json").memoryEnabled) void processBio(c.get("userId")).catch(() => undefined);
      return c.json({ settings });
    })
    .delete("/v1/account", auth, async (c) => {
      try {
        await deleteAccount(c.get("userId"));
        return c.json({ deleted: true });
      } catch {
        return c.json(failure("ACCOUNT_DELETE_FAILED", "Your account couldn’t be fully deleted. Please try again.", c.get("requestId")), 502);
      }
    })
    .get("/v1/me", auth, async (c) => {
      const userId = c.get("userId");
      return c.json({
        user: { id: userId },
        profile: await dependencies.findProfile(userId),
      });
    })
    .use("/v1/chats/*", bodyLimit({ maxSize: 1_000_000 }))
    .use("/v1/chats/:id/*", async (c, next) => {
      if (!chatIdSchema.safeParse(c.req.param("id")).success)
        return c.json(
          failure("INVALID_CHAT_ID", "Invalid chat ID", c.get("requestId")),
          400,
        );
      await next();
    })
    .get("/v1/chats", auth, async (c) =>
      c.json({ chats: await dependencies.chats.list(c.get("userId")) }),
    )
    .put("/v1/chats/:id/pin", auth, validator("json", (value, c) => {
      const parsed = chatPinInputSchema.safeParse(value);
      if (!parsed.success) return c.json(failure("INVALID_PIN", "Send a boolean pinned value.", c.get("requestId")), 400);
      return parsed.data;
    }), async (c) => {
      const id = c.req.param("id");
      if (!chatIdSchema.safeParse(id).success) return c.json(failure("INVALID_CHAT_ID", "Invalid chat ID", c.get("requestId")), 400);
      const result = await dependencies.chats.setPinned(c.get("userId"), id, c.req.valid("json").pinned);
      return result ? c.json(result) : c.json(failure("NOT_FOUND", "Mate chat not found", c.get("requestId")), 404);
    })
    .put("/v1/chats/:id", auth, async (c) => {
      const id = c.req.param("id");
      if (!chatIdSchema.safeParse(id).success)
        return c.json(
          failure("INVALID_CHAT_ID", "Invalid chat ID", c.get("requestId")),
          400,
        );
      const chat = await dependencies.chats.initialize(c.get("userId"), id);
      if (!chat)
        return c.json(
          failure("NOT_FOUND", "Chat not found", c.get("requestId")),
          404,
        );
      return c.json({ chat });
    })
    .get("/v1/chats/:id", auth, async (c) => {
      const chat = await dependencies.chats.get(
        c.get("userId"),
        c.req.param("id"),
      );
      if (!chat)
        return c.json(
          failure("NOT_FOUND", "Chat not found", c.get("requestId")),
          404,
        );
      return c.json({ chat });
    })
    .post("/v1/chats/:id/watching", auth, async (c) => {
      const [chat] = await getDb().update(chats).set({ watchedAt: new Date() })
        .where(and(eq(chats.id, c.req.param("id")), eq(chats.clerkUserId, c.get("userId"))))
        .returning({ id: chats.id });
      return chat ? c.json({ watching: true }) : c.json(failure("NOT_FOUND", "Chat not found", c.get("requestId")), 404);
    })
    .put("/v1/chats/:id/collaborators", auth, validator("json", (value, c) => {
      const parsed = chatCollaboratorsSchema.safeParse(value);
      if (!parsed.success)
        return c.json(failure("INVALID_COLLABORATORS", "Choose valid collaborators.", c.get("requestId")), 400);
      return parsed.data;
    }), async (c) => {
      const result = await dependencies.chats.setCollaborators(c.get("userId"), c.req.param("id"), c.req.valid("json").mateIds);
      if (!result.ok)
        return c.json(failure(result.reason === "NOT_FOUND" ? "NOT_FOUND" : "INVALID_COLLABORATORS", result.reason === "NOT_FOUND" ? "Mate chat not found." : "One or more mates are unavailable.", c.get("requestId")), result.reason === "NOT_FOUND" ? 404 : 400);
      return c.json({ mateIds: result.mateIds });
    })
    .patch("/v1/chats/:id", auth, async (c) => {
      const parsed = chatMetadataSchema.safeParse(
        await c.req.json().catch(() => null),
      );
      if (!parsed.success)
        return c.json(
          failure("INVALID_CHAT", "Invalid chat metadata", c.get("requestId")),
          400,
        );
      const chat = await dependencies.chats.update(
        c.get("userId"),
        c.req.param("id"),
        parsed.data,
      );
      if (!chat)
        return c.json(
          failure("NOT_FOUND", "Chat not found", c.get("requestId")),
          404,
        );
      return c.json({ chat });
    })
    .delete("/v1/chats/:id", auth, async (c) => {
      if (
        !(await dependencies.chats.delete(c.get("userId"), c.req.param("id")))
      )
        return c.json(
          failure("NOT_FOUND", "Chat not found", c.get("requestId")),
          404,
        );
      return c.json({ ok: true });
    })
    .get("/v1/chats/:id/messages", auth, validator("query", (value, c) => {
      const parsed = z.object({ limit: z.coerce.number().int().min(1).max(200).optional(), before: z.string().min(1).max(160).optional() }).safeParse(value);
      if (!parsed.success) return c.json(failure("INVALID_QUERY", "Invalid page", c.get("requestId")), 400);
      return parsed.data;
    }), async (c) => {
      const { limit, before } = c.req.valid("query");
      if (limit) {
        const page = await dependencies.chats.historyPage(c.get("userId"), c.req.param("id"), { limit, before: before ?? null });
        if (!page) return c.json(failure("NOT_FOUND", "Chat not found", c.get("requestId")), 404);
        return c.json(page);
      }
      const messages = await dependencies.chats.history(
        c.get("userId"),
        c.req.param("id"),
      );
      if (!messages)
        return c.json(
          failure("NOT_FOUND", "Chat not found", c.get("requestId")),
          404,
        );
      return c.json({ messages });
    })
    .put("/v1/chats/:id/messages", auth, async (c) => {
      const parsed = savedMessageSchema.safeParse(
        await c.req.json().catch(() => null),
      );
      if (!parsed.success)
        return c.json(
          failure("INVALID_MESSAGE", "Invalid message", c.get("requestId")),
          400,
        );
      if (
        !(await dependencies.chats.save(
          c.get("userId"),
          c.req.param("id"),
          parsed.data,
        ))
      )
        return c.json(
          failure("NOT_FOUND", "Chat not found", c.get("requestId")),
          404,
        );
      return c.json({ ok: true });
    })
    .delete("/v1/chats/:id/messages", auth, async (c) => {
      const parsed = deletedMessagesSchema.safeParse(
        await c.req.json().catch(() => null),
      );
      if (!parsed.success)
        return c.json(
          failure("INVALID_MESSAGE", "Invalid message IDs", c.get("requestId")),
          400,
        );
      if (
        !(await dependencies.chats.deleteMessages(
          c.get("userId"),
          c.req.param("id"),
          parsed.data.ids,
        ))
      )
        return c.json(
          failure("NOT_FOUND", "Chat not found", c.get("requestId")),
          404,
        );
      return c.json({ ok: true });
    })
    .post("/v1/chat", auth, async (c) => {
      if (process.env.NODE_ENV === "production") return c.json(failure("DURABLE_REQUIRED", "Update the app to use background runs", c.get("requestId")), 426);
      const body = await c.req.json().catch(() => null);
      const parsed = chatRequestSchema.safeParse(body);
      if (!parsed.success || parsed.data.messages.at(-1)?.role !== "user") {
        return c.json(
          failure(
            "INVALID_CHAT",
            "Send a conversation ending with a user message",
            c.get("requestId"),
          ),
          400,
        );
      }
      const upstream = await dependencies.requestChat(
        parsed.data.messages,
        c.req.raw.signal,
        c.get("userId"),
        parsed.data.resumeRunId,
        parsed.data.choice,
      );
      if (!upstream.ok || !upstream.body) {
        return c.json(
          failure(
            "CHAT_UNAVAILABLE",
            "Your mate couldn’t respond right now. Please try again.",
            c.get("requestId"),
          ),
          upstream.status === 503 ? 503 : 502,
        );
      }
      return c.body(upstream.body, 200, {
        "content-type": "text/event-stream; charset=utf-8",
        "cache-control": "no-cache",
      });
    })
    .get("/v1/apps", auth, async (c) => {
      const session = await getIntegrationSession(c.get("userId"));
      return c.json(
        await listApps(session, {
          search: c.req.query("search")?.slice(0, 120),
          cursor: c.req.query("cursor"),
          connected: c.req.query("connected") === "true" ? true : undefined,
        }),
      );
    })
    .get("/v1/apps/:slug", auth, async (c) => {
      const app = await getApp(
        await getIntegrationSession(c.get("userId")),
        c.req.param("slug"),
      );
      if (!app)
        return c.json(
          failure("NOT_FOUND", "App not found", c.get("requestId")),
          404,
        );
      return c.json({ app });
    })
    .post("/v1/apps/:slug/connect", auth, async (c) => {
      const body = z
        .object({
          callbackUrl: z
            .string()
            .max(500)
            .refine((value) => isIntegrationCallback(value, appOrigins())),
        })
        .safeParse(await c.req.json().catch(() => null));
      if (!body.success)
        return c.json(
          failure(
            "INVALID_CALLBACK",
            "Invalid app callback",
            c.get("requestId"),
          ),
          400,
        );
      const session = await getIntegrationSession(c.get("userId"));
      const app = await getApp(session, c.req.param("slug"));
      if (!app)
        return c.json(
          failure("NOT_FOUND", "App not found", c.get("requestId")),
          404,
        );
      if (app.connected || app.noAuth)
        return c.json({ connected: true, connectUrl: null });
      const request = await session.authorize(app.slug, {
        callbackUrl: body.data.callbackUrl,
      });
      invalidateIntegrationCache(c.get("userId"));
      return c.json({
        connected: false,
        connectUrl: request.redirectUrl ?? null,
      });
    })
    .delete("/v1/apps/:slug", auth, async (c) => {
      await disconnectApp(c.get("userId"), c.req.param("slug"));
      return c.json({ ok: true });
    })
    .get("/v1/browser/:id", auth, async (c) => {
      try { return c.json(await browserView(c.req.param("id"), c.get("userId"))); }
      catch { return c.json(failure("BROWSER_UNAVAILABLE", "This browser is unavailable or has expired.", c.get("requestId")), 404); }
    })
    .post("/v1/browser/:id/input", auth, validator("json", (value, c) => {
      const parsed = z.object({ text: z.string().max(2000).optional(), key: z.enum(["Enter", "Tab", "Backspace", "Escape"]).optional() }).refine(v => v.text !== undefined || v.key).safeParse(value);
      if (!parsed.success) return c.json(failure("INVALID_INPUT", "Enter text or a supported key.", c.get("requestId")), 400);
      return parsed.data;
    }), async (c) => {
      const input = c.req.valid("json");
      try { await browserInput(c.req.param("id"), c.get("userId"), input.text, input.key); return c.json({ ok: true }); }
      catch { return c.json(failure("BROWSER_UNAVAILABLE", "Pause the browser before typing, or start a fresh request if it expired.", c.get("requestId")), 409); }
    })
    .post("/v1/browser/:id/pause", auth, async (c) => {
      try { return c.json(await pauseBrowser(c.req.param("id"), c.get("userId"))); }
      catch { return c.json(failure("BROWSER_UNAVAILABLE", "Browser session not found.", c.get("requestId")), 404); }
    })
    .post("/v1/browser/:id/close", auth, async (c) => {
      try { await closeBrowser(c.req.param("id"), c.get("userId"), "cancelled"); return c.json({ ok: true }); }
      catch { return c.json(failure("BROWSER_UNAVAILABLE", "Browser session not found.", c.get("requestId")), 404); }
    })
    .get("/v1/pc", auth, async (c) => {
      const userId = c.get("userId");
      return c.json({ devices: await listDevices(userId, (deviceId) => pcRegistry.online(deviceId, userId)) });
    })
    .get("/v1/pc/activity", auth, async (c) => c.json({ items: await listActivity(c.get("userId")) }))
    .patch("/v1/pc/:id", auth, validator("json", (value, c) => {
      const parsed = pcUpdateSchema.safeParse(value);
      if (!parsed.success) return c.json(failure("INVALID_INPUT", "Send grants (screen, chrome, internet), paused or notify.", c.get("requestId")), 400);
      return parsed.data;
    }), async (c) => {
      if (!z.string().uuid().safeParse(c.req.param("id")).success) return c.json(failure("INVALID_ID", "Invalid PC", c.get("requestId")), 400);
      const userId = c.get("userId");
      const update = c.req.valid("json");
      const device = await updateDevice(userId, c.req.param("id"), update);
      if (!device) return c.json(failure("NOT_FOUND", "PC not found", c.get("requestId")), 404);
      if (update.paused !== undefined && pcRegistry.online(device.id, userId)) notifyPaused(device.id, device.paused);
      if (update.grants && pcRegistry.online(device.id, userId)) notifyGrants(device.id, device.grants);
      // Notices to a linked PC follow its switch now, not only from its next hello.
      if (update.notify !== undefined && pcRegistry.online(device.id, userId)) pcRegistry.setNotify(device.id, device.notify);
      return c.json({ device: { ...device, online: pcRegistry.online(device.id, userId) } });
    })
    .delete("/v1/pc/:id/secret", auth, async (c) => {
      if (!z.string().uuid().safeParse(c.req.param("id")).success) return c.json(failure("INVALID_ID", "Invalid PC", c.get("requestId")), 400);
      if (!(await revokePcSecret(c.get("userId"), c.req.param("id")))) return c.json(failure("NOT_FOUND", "PC not found", c.get("requestId")), 404);
      return c.json({ ok: true });
    })
    .get("/v1/computer", auth, async (c) => {
      const userId = c.get("userId");
      if (!(await computerAvailableFor(userId))) return c.json({ available: false as const });
      return c.json({ available: true as const, ...(await computerView(userId, undefined, { watching: c.req.query("watching") === "1" })) });
    })
    .post("/v1/computer/start", auth, async (c) => {
      const userId = c.get("userId");
      if (!(await computerAvailableFor(userId))) return c.json(failure("COMPUTER_PLAN", "The computer comes with Pro and Max.", c.get("requestId")), 403);
      await assertComputerUsage(userId);
      try { return c.json(await startFromApp(userId)); }
      catch (error) { return c.json(failure("COMPUTER_UNAVAILABLE", error instanceof ComputerError ? error.message : "The computer couldn't be reached.", c.get("requestId")), 409); }
    })
    .get("/v1/computer/goals/:id", auth, async (c) => {
      if (!z.string().uuid().safeParse(c.req.param("id")).success) return c.json(failure("INVALID_ID", "Invalid goal", c.get("requestId")), 400);
      const goal = await ownedGoal(c.get("userId"), c.req.param("id"));
      return goal ? c.json({ card: computerCard(goal) }) : c.json(failure("NOT_FOUND", "Goal not found", c.get("requestId")), 404);
    })
    .post("/v1/computer/goals/:id/cancel", auth, async (c) => {
      if (!z.string().uuid().safeParse(c.req.param("id")).success) return c.json(failure("INVALID_ID", "Invalid goal", c.get("requestId")), 400);
      const goal = await cancelComputerGoal(c.get("userId"), c.req.param("id"));
      return goal ? c.json({ card: computerCard(goal) }) : c.json(failure("CONFLICT", "This task has already finished.", c.get("requestId")), 409);
    })
    .post("/v1/computer/goals/:id/reply", auth, validator("json", (value, c) => {
      const parsed = replySchema.safeParse(value);
      if (!parsed.success) return c.json(failure("INVALID_INPUT", "Choose an answer or type a reply.", c.get("requestId")), 400);
      return parsed.data;
    }), async (c) => {
      if (!z.string().uuid().safeParse(c.req.param("id")).success) return c.json(failure("INVALID_ID", "Invalid goal", c.get("requestId")), 400);
      const goal = await replyToGoal(c.get("userId"), c.req.param("id"), c.req.valid("json"));
      return goal ? c.json({ card: computerCard(goal) }) : c.json(failure("CONFLICT", "This task isn't waiting for an answer.", c.get("requestId")), 409);
    })
    .post("/v1/computer/takeover", auth, async (c) => {
      try { return c.json(await takeOver(c.get("userId"))); }
      catch (error) { return c.json(failure("COMPUTER_UNAVAILABLE", error instanceof ComputerError ? error.message : "The computer couldn't be reached.", c.get("requestId")), 409); }
    })
    .post("/v1/computer/handback", auth, async (c) => {
      try { return c.json(await handBack(c.get("userId"))); }
      catch (error) { return c.json(failure("COMPUTER_UNAVAILABLE", error instanceof ComputerError ? error.message : "The computer couldn't be reached.", c.get("requestId")), 409); }
    })
    .post("/v1/computer/stop", auth, async (c) => {
      try { return c.json(await stopFromApp(c.get("userId"))); }
      catch { return c.json(failure("COMPUTER_UNAVAILABLE", "The computer couldn't be stopped. It stops on its own when idle.", c.get("requestId")), 409); }
    })
    .post("/v1/computer/input", auth, validator("json", (value, c) => {
      const parsed = z.object({ text: z.string().max(2000).optional(), key: z.enum(INPUT_KEYS).optional() }).refine(v => v.text !== undefined || v.key).safeParse(value);
      if (!parsed.success) return c.json(failure("INVALID_INPUT", "Enter text or a supported key.", c.get("requestId")), 400);
      return parsed.data;
    }), async (c) => {
      const input = c.req.valid("json");
      // Never log this body: it can be a password.
      try { await computerInput(c.get("userId"), input); return c.json({ ok: true }); }
      catch (error) { return c.json(failure("COMPUTER_UNAVAILABLE", error instanceof ComputerError ? error.message : "The computer couldn't be reached.", c.get("requestId")), 409); }
    })
    .get("/v1/friends", auth, async (c) => c.json(await listFriends(c.get("userId"))))
    .post("/v1/friends/invites", auth, async (c) => {
      try { return c.json(await createInviteLink(c.get("userId"))); }
      catch (error) { return c.json(failure("FRIENDS", error instanceof FriendError ? error.message : "Couldn't make an invite. Try again.", c.get("requestId")), 429); }
    })
    .post("/v1/friends/invites/email", auth, validator("json", (value, c) => {
      const parsed = z.object({ email: z.string().trim().email().max(320) }).safeParse(value);
      if (!parsed.success) return c.json(failure("INVALID_INPUT", "Enter a valid email address.", c.get("requestId")), 400);
      return parsed.data;
    }), async (c) => {
      try { return c.json(await inviteByEmail(c.get("userId"), c.req.valid("json").email)); }
      catch (error) { return c.json(failure("FRIENDS", error instanceof FriendError ? error.message : "Couldn't send that. Try again.", c.get("requestId")), error instanceof FriendError ? 429 : 502); }
    })
    .get("/v1/friends/invites/:code", auth, async (c) => {
      const preview = await previewInvite(c.req.param("code"), c.get("userId"));
      return preview ? c.json(preview) : c.json(failure("NOT_FOUND", "This invite link doesn't work.", c.get("requestId")), 404);
    })
    .post("/v1/friends/invites/:code/accept", auth, async (c) => {
      try { return c.json(await acceptInvite(c.get("userId"), c.req.param("code"))); }
      catch (error) { return c.json(failure("FRIENDS", error instanceof FriendError ? error.message : "Couldn't connect. Try again.", c.get("requestId")), 409); }
    })
    .post("/v1/friends/invites/:code/decline", auth, async (c) => {
      try { await declineInvite(c.get("userId"), c.req.param("code")); return c.json({ ok: true }); }
      catch (error) { return c.json(failure("FRIENDS", error instanceof FriendError ? error.message : "Couldn't do that.", c.get("requestId")), 409); }
    })
    .get("/v1/profile/name", auth, async (c) => c.json(await myName(c.get("userId"))))
    .put("/v1/profile/name", auth, validator("json", (value, c) => {
      const parsed = nameSchema.safeParse(value);
      if (!parsed.success) return c.json(failure("INVALID_INPUT", "Enter a name, up to 40 characters.", c.get("requestId")), 400);
      return parsed.data;
    }), async (c) => c.json(await setMyName(c.get("userId"), c.req.valid("json").name)))
    .patch("/v1/friends/:userId", auth, validator("json", (value, c) => {
      const parsed = z.object({
        permissions: z.object({ freeTimes: z.boolean(), messages: z.boolean(), answers: z.boolean() }).partial().refine((p) => Object.keys(p).length > 0).optional(),
        nickname: z.string().trim().max(40).nullable().optional(),
      }).refine((v) => v.permissions !== undefined || v.nickname !== undefined).safeParse(value);
      if (!parsed.success) return c.json(failure("INVALID_INPUT", "Choose what to share, or what to call them.", c.get("requestId")), 400);
      return parsed.data;
    }), async (c) => {
      const body = c.req.valid("json");
      try {
        const permissions = body.permissions ? await setPermissions(c.get("userId"), c.req.param("userId"), body.permissions) : undefined;
        const nickname = body.nickname !== undefined ? await setNickname(c.get("userId"), c.req.param("userId"), body.nickname) : undefined;
        return c.json({ ...(permissions ? { permissions } : {}), ...(nickname !== undefined ? { nickname } : {}) });
      }
      catch (error) { return c.json(failure("FRIENDS", error instanceof FriendError ? error.message : "Couldn't save that.", c.get("requestId")), 409); }
    })
    .get("/v1/friends/:userId/activity", auth, async (c) => c.json({ items: await activityWith(c.get("userId"), c.req.param("userId")) }))
    .get("/v1/requests/:id", auth, async (c) => {
      if (!z.string().uuid().safeParse(c.req.param("id")).success) return c.json(failure("INVALID_ID", "Invalid request", c.get("requestId")), 400);
      const card = await requestFor(c.get("userId"), c.req.param("id"));
      return card ? c.json({ card }) : c.json(failure("NOT_FOUND", "Request not found", c.get("requestId")), 404);
    })
    .post("/v1/requests/:id/reply", auth, validator("json", (value, c) => {
      const parsed = z.union([
        z.object({ action: z.literal("send"), text: z.string().trim().min(1).max(1_000).optional(), always: z.boolean().optional() }),
        z.object({ action: z.literal("decline") }),
        z.object({ action: z.literal("pick"), slot: z.number().int().min(0).max(5) }),
      ]).safeParse(value);
      if (!parsed.success) return c.json(failure("INVALID_INPUT", "Send an answer or pass.", c.get("requestId")), 400);
      return parsed.data;
    }), async (c) => {
      if (!z.string().uuid().safeParse(c.req.param("id")).success) return c.json(failure("INVALID_ID", "Invalid request", c.get("requestId")), 400);
      try { return c.json({ card: await replyToRequest(c.get("userId"), c.req.param("id"), c.req.valid("json")) }); }
      catch (error) { return c.json(failure("REQUEST", error instanceof RequestError ? error.message : "Couldn't send that. Try again.", c.get("requestId")), 409); }
    })
    .post("/v1/requests/:id/cancel", auth, async (c) => {
      if (!z.string().uuid().safeParse(c.req.param("id")).success) return c.json(failure("INVALID_ID", "Invalid request", c.get("requestId")), 400);
      try { return c.json({ card: await cancelRequest(c.get("userId"), c.req.param("id")) }); }
      catch (error) { return c.json(failure("REQUEST", error instanceof RequestError ? error.message : "Couldn't cancel that.", c.get("requestId")), 409); }
    })
    .delete("/v1/friends/:userId", auth, async (c) => {
      await removeFriend(c.get("userId"), c.req.param("userId"));
      return c.json({ ok: true });
    })
    .post("/v1/friends/:userId/block", auth, async (c) => {
      await blockFriend(c.get("userId"), c.req.param("userId"));
      return c.json({ ok: true });
    })
    .post("/internal/pc/:deviceId/call", bodyLimit({ maxSize: 2_000_000 }), async (c) => {
      if (!internalAuthorized(c.req.header("x-mates-internal"))) return c.json(failure("UNAUTHORIZED", "Internal secret required", c.get("requestId")), 401);
      const body = pcCallSchema.safeParse(await c.req.json().catch(() => null));
      if (!body.success || !z.string().uuid().safeParse(c.req.param("deviceId")).success) return c.json(failure("INVALID_INPUT", "Send userId, method and params for a PC id.", c.get("requestId")), 400);
      try {
        const result = await callDevice(body.data.userId, c.req.param("deviceId"), body.data.method, body.data.params, body.data.timeoutMs);
        return c.json({ ok: true, result } satisfies PcCallReply);
      } catch (error) {
        const pc = error instanceof PcError ? error : new PcError("PC_FAILED", "The PC couldn't do that.");
        const status = pc.code === "PC_TIMEOUT" ? 504 : pc.code === "NOT_YOURS" ? 403 : 409;
        return c.json({ ok: false, code: pc.code, message: pc.message } satisfies PcCallReply, status);
      }
    })
    .post("/internal/pc/notify", bodyLimit({ maxSize: 64_000 }), async (c) => {
      if (!internalAuthorized(c.req.header("x-mates-internal"))) return c.json(failure("UNAUTHORIZED", "Internal secret required", c.get("requestId")), 401);
      const body = pcNotifySchema.safeParse(await c.req.json().catch(() => null));
      if (!body.success) return c.json(failure("INVALID_INPUT", "Send userId, title, body and data.", c.get("requestId")), 400);
      const { userId, id, covers, ...message } = body.data;
      return c.json(noticeLinked(pcRegistry, userId, message, undefined, undefined, { id, covers }));
    })
    .use("/internal/*", async (c, next) => {
      if (!adminAuthorized(c.req.header("x-admin-key"))) return c.json(failure("UNAUTHORIZED", "Admin key required", c.get("requestId")), 401);
      await next();
    })
    .put("/internal/users/:id/plan", validator("json", (value, c) => {
      const parsed = z.object({ plan: z.enum(PLAN_IDS), recordPayment: z.boolean().default(true), grossMicros: z.number().int().min(0).optional(), storeFeeMicros: z.number().int().min(0).optional() }).safeParse(value);
      if (!parsed.success) return c.json(failure("INVALID_PLAN", "Choose a plan: starter, plus, pro, max or none", c.get("requestId")), 400);
      return parsed.data;
    }), async (c) => {
      const body = c.req.valid("json");
      await setPlan(c.req.param("id"), body.plan, { period: body.recordPayment ? { grossMicros: body.grossMicros, storeFeeMicros: body.storeFeeMicros } : undefined });
      return c.json({ usage: await usageState(c.req.param("id")) });
    })
    .get("/internal/finance/summary", async (c) => {
      const month = /^\d{4}-\d{2}$/;
      const now = new Date().toISOString().slice(0, 7);
      const from = month.test(c.req.query("from") ?? "") ? c.req.query("from")! : now;
      const to = month.test(c.req.query("to") ?? "") ? c.req.query("to")! : now;
      return c.json(await financeSummary(from, to));
    })
    .get("/internal/finance/costs", async (c) => {
      const day = /^\d{4}-\d{2}-\d{2}$/;
      const today = new Date().toISOString().slice(0, 10);
      const from = day.test(c.req.query("from") ?? "") ? c.req.query("from")! : `${today.slice(0, 8)}01`;
      const to = day.test(c.req.query("to") ?? "") ? c.req.query("to")! : today;
      const groupBy = (Object.keys(GROUPS) as CostGroup[]).find((key) => key === c.req.query("groupBy")) ?? "source";
      return c.json({ from, to, groupBy, rows: await financeCosts(from, to, groupBy) });
    })
    .get("/internal/finance/users/:id", async (c) => c.json(await financeUser(c.req.param("id"))))
    .get("/internal/finance/latency", async (c) => {
      const day = /^\d{4}-\d{2}-\d{2}$/;
      const today = new Date().toISOString().slice(0, 10);
      const from = day.test(c.req.query("from") ?? "") ? c.req.query("from")! : `${today.slice(0, 8)}01`;
      const to = day.test(c.req.query("to") ?? "") ? c.req.query("to")! : today;
      return c.json({ from, to, rows: await financeLatency(from, to) });
    })
    .notFound((c) =>
      c.json(failure("NOT_FOUND", "Route not found", c.get("requestId")), 404),
    )
    .onError((error, c) => {
      if (error instanceof UsageLimitError) {
        const noPlan = error.reason === "no_plan";
        return c.json({ error: { code: noPlan ? "plan_required" : "usage_limit", message: error.message, requestId: c.get("requestId"), window: noPlan ? null : error.reason, resetsAt: error.resetsAt, plan: error.plan, upgradeUrl: upgradeUrl() } }, noPlan ? 402 : 429);
      }
      if (["IDEMPOTENCY_CONFLICT", "RUN_ALREADY_ACTIVE", "RESUME_CONFLICT", "ROUTINE_CONFLICT"].includes(error.message)) return c.json(failure("CONFLICT", "This task changed or is already running. Refresh before trying again.", c.get("requestId")), 409);
      if (error instanceof PresentError) return c.json(failure(error.code, error.message, c.get("requestId")), error.code === "NOT_LIVE" ? 409 : error.code === "NOT_FOUND" ? 404 : 422);
      if (error instanceof CallError) {
        const answers = { NOT_FOUND: [404, "Call or chat not found"], INVALID_MATES: [400, "Pick mates you have, up to four on a call"], ENDED: [409, "This call has ended"] } as const;
        const [status, message] = answers[error.code];
        return c.json(failure(error.code, message, c.get("requestId")), status);
      }
      if (error instanceof MateError) {
        const answers = {
          NAME_TAKEN: [409, "You already have a mate with that name"],
          LIMIT: [409, "You can have up to 20 mates"],
          DEFAULT_MATE: [409, "Your lead mate can't be removed"],
          NOT_FOUND: [404, "Mate or group not found"],
          INVALID_MEMBERS: [400, "Pick 2 to 8 of your mates"],
        } as const;
        const [status, message] = answers[error.code];
        return c.json(failure(error.code, message, c.get("requestId")), status);
      }
      if (error.message === "WORKER_NOT_CONFIGURED") return c.json(failure("WORKER_UNAVAILABLE", "Background execution is not configured yet.", c.get("requestId")), 503);
      if (error instanceof IntegrationUnavailable)
        return c.json(
          failure("CONNECTIONS_UNAVAILABLE", error.message, c.get("requestId")),
          503,
        );
      console.error("api_request_failed", { requestId: c.get("requestId"), name: error.name });
      return c.json(
        failure(
          "INTERNAL_ERROR",
          "An unexpected error occurred",
          c.get("requestId"),
        ),
        500,
      );
    });
}

export const app = createApp();
export type AppType = ReturnType<typeof createApp>;
