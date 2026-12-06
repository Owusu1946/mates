import type { LookupScope } from "./lookup-scope.js";
import { Composio } from "@composio/core";
import { OpenAIProvider } from "@composio/openai";
import { eq } from "drizzle-orm";
import { getDb } from "./db/client.js";
import { integrationSessions } from "./db/schema.js";
import type { RideSummary } from "./mcp/ride-conversation.js";
import type { RideHandoff } from "./mcp/ride-links.js";
import type { ScreenPoint } from "./screen-point.js";

export type AppConnection = {
  slug: string;
  name: string;
  logo?: string;
  connected: boolean;
  noAuth: boolean;
  status: string;
};
export type WorkflowCard = {
  kind: "step" | "connection" | "choice" | "results" | "browser" | "schedule" | "approval" | "memory" | "plan" | "speaker" | "team" | "handoff" | "comparison" | "note" | "code" | "sources" | "call" | "deck" | "watch" | "prep" | "consult" | "memories" | "mate" | "github" | "rides" | "ride_location" | "computer" | "friend_request" | "page" | "screen_marks";
  phase: "running" | "done" | "error" | "waiting";
  label: string;
  detail?: string;
  lookupScopes?: LookupScope[];
  /** Saved provider recovery; arguments and account identifiers remain server-side. */
  recovery?: { id: string; retryable: boolean; attempt: number; retryAt?: string; partial: boolean; uncertainWrite: boolean; connectionRequired?: boolean };
  rides?: RideSummary & { handoffs?: (RideHandoff | null)[] };
  rideLocation?: { destination: string; country: "gh" | "gb"; mode: "best" | "rides" | "transit"; service?: "passenger" | "delivery" };
  routineId?: string;
  routineVersion?: number;
  routineSpec?: Record<string, unknown>;
  nextRunAt?: string;
  approvalFields?: { label: string; value: string }[];
  /** An action waiting for the user: whether "Always allow" is offered (never for money), who it reaches, and what they chose. */
  approval?: {
    mate: string;
    category: "send" | "share" | "delete" | "spend";
    targets: string[];
    canAlways: boolean;
    unattended: boolean;
    choice?: "allow" | "always" | "decline";
    /** Why the outbound check held it, in plain words (A6). */
    reason?: string;
    /** Several actions in one request: their titles, after the first. */
    more?: string[];
  };
  /** Live progress for the "working" status line; collapses to "Worked for …" when done. */
  /** `app`: the toolkit a step used (gmail, googlecalendar), so clients can show its logo. */
  activity?: { label: string; state: "running" | "done" | "waiting" | "error" | "cancelled" | "observed"; app?: string; startedAt?: string }[];
  /** Authoritative run lifecycle; optional for older saved cards and clients. */
  activityStatus?: "queued" | "running" | "waiting" | "completed" | "failed" | "cancelled";
  startedAt?: string;
  finishedAt?: string;
  memory?: { id: string; text: string; action: "saved" | "updated" | "forgotten" };
  /** In a group, marks whose reply the following text is. */
  speaker?: { id: string; name: string; color: string; shape?: string; gradient: [string, string, string] };
  /** Who the leader handed this round to, each with their task and live status. */
  handoff?: {
    round?: number;
    /** The user tagged these mates themselves: "You asked …", not "… handed off". */
    asked?: boolean;
    from: { id: string; name: string; color: string; shape?: string; gradient: [string, string, string] };
    items: { mate: { id: string; name: string; color: string; shape?: string; gradient: [string, string, string] }; task: string; status: "queued" | "working" | "review" | "changes" | "done" | "waiting" | "failed"; step?: string; id?: string }[];
  };
  /** A lead mate's decision summary after several mates answered the same question. */
  comparison?: {
    lead: { id: string; name: string };
    perMate: { mate: { id: string; name: string; role: string }; recommendation: string; basis: string }[];
    disagreements: string[];
    suggestion: string;
    failedMates: { id: string; name: string }[];
  };
  /** A job on the mates' computer: live steps, check results, and the pull request it opened. */
  code?: {
    runId: string;
    repo: string;
    branch: string;
    status: "queued" | "cloning" | "coding" | "checking" | "pushing" | "done" | "failed" | "cancelled";
    checks: { name: string; command: string; passed: boolean; output: string }[];
    /** What the computer has been doing, newest last ("Editing src/app.ts"). */
    activity?: { at: string; text: string }[];
    /** Dollars spent on the coding model, once the run has ended. */
    costUsd?: number;
    pr?: { number: number; url: string; title: string; additions?: number; deletions?: number; files?: number; draft?: boolean };
    /** Already failing before the change, diff warnings, a failed install, or running out of time. */
    notes?: { kind: "already_failing" | "still_failing" | "warning" | "install_failed" | "out_of_time"; text: string }[];
    error?: string;
  };
  /** A goal on the mates' desktop: live steps, what it's waiting for, and the receipt. */
  computer?: {
    goalId: string;
    goal: string;
    /** Where it runs, when that's the user's own PC; missing means the cloud computer. */
    place?: "pc";
    status: "queued" | "running" | "waiting" | "done" | "failed" | "cancelled";
    waitingFor?: "login" | "approval" | "question" | "user_control";
    /** What the mate is asking while waiting: the login, the exact action to approve, or a question. */
    question?: string;
    /** Newest last ("Opening jumia.com.gh"). */
    steps: { at: string; label: string }[];
    summary?: string;
    evidence?: { label: string; url?: string }[];
    /** Files it made: an attachment id to download, or why it stayed on the computer. */
    files?: { name: string; size: number; id?: string; contentType?: string; skipped?: "too_big" | "type" | "limit" }[];
    error?: string;
  };
  /** A page a mate made: building progress, its sections, and whether it's shared. */
  page?: {
    pageId: string;
    title: string;
    emoji: string | null;
    status: "queued" | "outlining" | "writing" | "ready" | "editing" | "failed" | "cancelled";
    built: number;
    total: number;
    version: number;
    sections: string[];
    /** "app": a live page the mate wrote, shown inline (GET /v1/pages/:id/app); absent: a document. */
    format?: "app";
    /** A live page's height in the chat until it reports its own. */
    height?: number;
    /** While a live page is being written: its draft, drawn in the chat as it grows (GET /v1/page-drafts/:id). */
    draftId?: string;
    shared: boolean;
    url?: string;
    /** The latest change in a line. */
    summary?: string;
    updatedAt: string;
    error?: string;
  };
  /** A request between your mate and a friend's: an update or a question, as the viewer sees it. */
  friendRequest?: {
    id: string;
    kind: "tell" | "ask" | "find_time";
    /** sent: you asked; received: a friend's mate asked you. */
    role: "sent" | "received";
    friendUserId: string;
    friendName: string;
    text: string;
    status: "held" | "delivered" | "waiting" | "answered" | "declined" | "expired" | "cancelled";
    /** allowed: it went through on its own, from the friend's permissions; asked: it waited for them. */
    policy: "allowed" | "asked";
    /** The receiver's mate's suggested answer, only on the receiver's card while it waits. */
    draft?: string;
    answer?: { text: string; by: "mate" | "person" };
    /** find_time: what it is, the three times on offer while it waits, and the booking once picked. */
    meeting?: { title: string; kind: string; durationMin: number; place: string | null };
    slots?: { start: string; end: string; reason: string }[];
    booked?: { start: string; end: string; link: string | null; ics: string | null };
    /** Someone not on Mates: the link and message for the sender to send them, while it waits. */
    guest?: { url: string; message: string };
  };
  /** Connect GitHub so a mate can open pull requests; Continue retries the request. */
  github?: { mate: string };
  /** The web pages an answer drew on, cited ones first: shown as a Sources pill under the answer. */
  sources?: { id: string; url: string; title: string; domain: string; publishedAt: string | null; favicon: string }[];
  /** A slide deck a mate is building or has built; the app loads the slides by `deckId`. */
  deck?: {
    deckId: string;
    title: string;
    status: "queued" | "outlining" | "writing" | "ready" | "editing" | "failed" | "cancelled";
    built: number;
    total: number;
    version: number;
    slides: { id: string; layout: string; title: string }[];
    error?: string;
  };
  /** A watch ("watch for X, then do Y"); the app keeps it current by `watchId`. */
  watch?: {
    watchId: string;
    version: number;
    title: string;
    kind: "web" | "app";
    condition: string;
    action: string;
    status: "active" | "paused" | "fired" | "expired" | "cancelled" | "failed";
    /** "every 4 hours" for web watches; null for app watches, which wait for the app's event. */
    every: string | null;
    app: string | null;
    lastNote: string | null;
    lastCheckedAt: string | null;
    expiresAt: string;
    firedAt: string | null;
  };
  /** Several memories saved at once (from "About you"): a quiet "Memory updated" chip. */
  memories?: { count: number };
  /** A mate checked what another mate knows about the user ("Checked with Esi"). */
  /** Rings over the user's own screen (screen-point.ts), drawn by the desktop app's summon bar. */
  screen?: ScreenPoint;
  consult?: { mate: { id: string; name: string; color: string; shape?: string; gradient: [string, string, string] }; question: string; found: number };
  /** A brief before a calendar meeting with other people. */
  prep?: {
    prepId: string;
    title: string;
    startsAt: string;
    attendees: { name: string | null; email: string; lastContact: string | null }[];
    brief: string;
    openItems: string[];
    usual: string | null;
    meetingUrl: string | null;
    mateId: string;
    mateName: string;
  };
  /** A finished voice call: who was on it, how long, the summary and action items. */
  call?: { callId: string; durationSec: number; summary: string; actionItems: string[]; mates: { id: string; name: string; color: string; shape?: string; gradient: [string, string, string] }[]; lines: number };
  /** A mission note a mate just wrote. */
  note?: { title: string; version: number; author: string; chatId: string };
  /** A team the leader assembled for a mission. */
  /** A mate the lead just created, with its own chat. */
  mate?: { id: string; name: string; role: string; roleDescription: string; color: string; shape?: string | null; gradient: [string, string, string]; chatId: string };
  /** `mission` false: a group to talk in; true or absent (older cards): a team working on a mission. */
  team?: { chatId: string; name: string; mission?: boolean; members: { id: string; name: string; role: string; color: string; shape?: string; gradient: [string, string, string] }[] };
  plan?: {
    summary: string;
    actions: {
      id: string;
      title: string;
      kind: "app" | "reminder";
      app?: string;
      logo?: string;
      details: { label: string; value: string }[];
      status: "proposed" | "running" | "done" | "failed" | "skipped";
      verification?: "confirmed" | "failed" | "unconfirmed";
      completedAt?: string;
      error?: string;
      links?: { label: string; url: string }[];
      undo?: { kind: "app" | "reminder"; id: string; expiresAt?: string };
    }[];
  };
  toolkit?: string;
  name?: string;
  logo?: string;
  resumeRunId?: string;
  browserSessionId?: string;
  browserStatus?: string;
  browserUrl?: string;
  browserSteps?: { label: string; state: "running" | "done" | "waiting" | "error" }[];
  stage?: "discovery" | "preparation" | "execution" | "summary";
  options?: {
    id: string;
    label: string;
    detail?: string;
    toolkit: string;
    logo?: string;
    accountId?: string;
  }[];
  items?: {
    sourceId: string;
    title: string;
    subtitle?: string;
    preview?: string;
    url?: string;
    metrics?: string[];
    product?: {
      price: string | null;
      currency: string | null;
      imageUrl: string | null;
      specs: string | null;
      availability: "in_stock" | "out_of_stock" | "unknown";
      seller: string;
      observedAt: string;
    };
  }[];
  followUps?: { label: string; prompt: string }[];
};
let composio: Composio<OpenAIProvider> | undefined;
/**
 * The session and its tool list are cached briefly, per process: they don't change when apps are
 * connected or removed, and a stored session that has expired is replaced within two minutes.
 * Connected apps are never cached here: connecting finishes on Composio's side, which tells no
 * process, and the API and the worker each keep their own memory.
 */
const SESSION_CACHE_MS = 2 * 60_000;
type IntegrationSession = Awaited<ReturnType<ReturnType<typeof getComposio>["use"]>>;
const sessionCache = new Map<string, { expiresAt: number; value: Promise<IntegrationSession> }>();
const toolsCache = new Map<string, { userId: string; expiresAt: number; value: Promise<Awaited<ReturnType<IntegrationSession["tools"]>>> }>();
export class IntegrationUnavailable extends Error {
  constructor(configured = true) {
    super(
      configured
        ? "App connections are temporarily unavailable. Please try again."
        : "App connections need a valid Composio key on the server.",
    );
  }
}
async function integrationRequest<T>(request: () => Promise<T>) {
  try {
    return await request();
  } catch (error) {
    const status = (error as { status?: number }).status;
    throw new IntegrationUnavailable(status !== 401 && status !== 403);
  }
}
export function getComposio() {
  if (!process.env.COMPOSIO_API_KEY) throw new IntegrationUnavailable(false);
  return (composio ??= new Composio({
    apiKey: process.env.COMPOSIO_API_KEY,
    provider: new OpenAIProvider(),
  }));
}
export async function getIntegrationSession(userId: string) {
  const cached = sessionCache.get(userId);
  if (cached && cached.expiresAt > Date.now()) return cached.value;
  const value = loadIntegrationSession(userId);
  sessionCache.set(userId, { expiresAt: Date.now() + SESSION_CACHE_MS, value });
  try { return await value; } catch (error) { sessionCache.delete(userId); throw error; }
}
async function loadIntegrationSession(userId: string) {
  const client = getComposio();
  const [stored] = await getDb()
    .select()
    .from(integrationSessions)
    .where(eq(integrationSessions.clerkUserId, userId));
  if (stored) {
    try {
      return await client.use(stored.sessionId);
    } catch (error) {
      // Only replace an expired/missing session; service outages must not orphan live sessions.
      const status = (error as { status?: number }).status;
      if (status !== 404 && status !== 410)
        throw new IntegrationUnavailable(status !== 401 && status !== 403);
    }
  }
  // No toolkit allowlist: discovery spans the full Composio app catalog, as in Muse.
  const session = await integrationRequest(() =>
    client.create(userId, { manageConnections: false }),
  );
  await getDb()
    .insert(integrationSessions)
    .values({ clerkUserId: userId, sessionId: session.sessionId })
    .onConflictDoUpdate({
      target: integrationSessions.clerkUserId,
      set: { sessionId: session.sessionId, updatedAt: new Date() },
    });
  return session;
}
type Session = Awaited<ReturnType<typeof getIntegrationSession>>;
export function invalidateIntegrationCache(userId?: string) {
  if (userId) {
    sessionCache.delete(userId);
    for (const [key, entry] of toolsCache) if (entry.userId === userId) toolsCache.delete(key);
    return;
  }
  sessionCache.clear();
  toolsCache.clear();
}
/** Keyed by session: a run pinned to a chosen account has its own session and its own tools. */
export async function getIntegrationTools(userId: string, session: Session) {
  const cached = toolsCache.get(session.sessionId);
  if (cached && cached.expiresAt > Date.now()) return cached.value;
  const value = session.tools();
  toolsCache.set(session.sessionId, { userId, expiresAt: Date.now() + SESSION_CACHE_MS, value });
  try { return await value; } catch (error) { toolsCache.delete(session.sessionId); throw error; }
}
export async function listApps(
  session: Session,
  options: { search?: string; cursor?: string; connected?: boolean } = {},
) {
  return loadApps(session, options);
}
async function loadApps(
  session: Session,
  options: { search?: string; cursor?: string; connected?: boolean },
) {
  const data = await integrationRequest(() =>
    session.toolkits({
      search: options.search,
      cursor: options.cursor,
      isConnected: options.connected,
      limit: 40,
    }),
  );
  return {
    apps: data.items.map((app): AppConnection => ({
      slug: app.slug,
      name: app.name,
      logo: app.logo,
      connected: app.connection?.isActive ?? false,
      noAuth: app.isNoAuth,
      status: app.connection?.connectedAccount?.status ?? "NOT_CONNECTED",
    })),
    nextCursor: data.cursor ?? null,
  };
}
export async function getApp(
  session: Session,
  slug: string,
): Promise<AppConnection | null> {
  const data = await integrationRequest(() =>
    session.toolkits({ toolkits: [slug] }),
  );
  const app = data.items.find((item) => item.slug === slug);
  return app
    ? {
        slug: app.slug,
        name: app.name,
        logo: app.logo,
        connected: app.connection?.isActive ?? false,
        noAuth: app.isNoAuth,
        status: app.connection?.connectedAccount?.status ?? "NOT_CONNECTED",
      }
    : null;
}
export async function disconnectApp(userId: string, slug: string) {
  invalidateIntegrationCache(userId);
  const accounts = await getComposio().connectedAccounts.list({
    userIds: [userId],
    toolkitSlugs: [slug],
  });
  for (const account of accounts.items)
    await getComposio().connectedAccounts.delete(account.id);
}
