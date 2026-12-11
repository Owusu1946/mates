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

  recovery?: { id: string; retryable: boolean; attempt: number; retryAt?: string; partial: boolean; uncertainWrite: boolean; connectionRequired?: boolean };
  rides?: RideSummary & { handoffs?: (RideHandoff | null)[] };
  rideLocation?: { destination: string; country: "gh" | "gb"; mode: "best" | "rides" | "transit"; service?: "passenger" | "delivery" };
  routineId?: string;
  routineVersion?: number;
  routineSpec?: Record<string, unknown>;
  nextRunAt?: string;
  approvalFields?: { label: string; value: string }[];
  approval?: {
    mate: string;
    category: "send" | "share" | "delete" | "spend";
    targets: string[];
    canAlways: boolean;
    unattended: boolean;
    choice?: "allow" | "always" | "decline";
    reason?: string;
    more?: string[];
  };
  activity?: { label: string; state: "running" | "done" | "waiting" | "error" | "cancelled" | "observed"; app?: string; startedAt?: string }[];
  activityStatus?: "queued" | "running" | "waiting" | "completed" | "failed" | "cancelled";
  startedAt?: string;
  finishedAt?: string;
  memory?: { id: string; text: string; action: "saved" | "updated" | "forgotten" };
  speaker?: { id: string; name: string; color: string; shape?: string; gradient: [string, string, string] };
  handoff?: {
    round?: number;
    asked?: boolean;
    from: { id: string; name: string; color: string; shape?: string; gradient: [string, string, string] };
    items: { mate: { id: string; name: string; color: string; shape?: string; gradient: [string, string, string] }; task: string; status: "queued" | "working" | "review" | "changes" | "done" | "waiting" | "failed"; step?: string; id?: string }[];
  };
  comparison?: {
    lead: { id: string; name: string };
    perMate: { mate: { id: string; name: string; role: string }; recommendation: string; basis: string }[];
    disagreements: string[];
    suggestion: string;
    failedMates: { id: string; name: string }[];
  };
  code?: {
    runId: string;
    repo: string;
    /** The project it ran in; none for a GitHub repo's run. */
    projectId?: string;
    /** Where it works: your computer, or the mates' cloud. */
    place?: "computer" | "cloud";
    branch: string;
    status: "queued" | "cloning" | "coding" | "checking" | "pushing" | "done" | "failed" | "cancelled";
    checks: { name: string; command: string; passed: boolean; output: string }[];
    activity?: { at: string; text: string }[];
    costUsd?: number;
    pr?: { number: number; url: string; title: string; additions?: number; deletions?: number; files?: number; draft?: boolean };
    notes?: { kind: "already_failing" | "still_failing" | "warning" | "install_failed" | "out_of_time"; text: string }[];
    error?: string;
  };
  computer?: {
    goalId: string;
    goal: string;
    place?: "pc";
    status: "queued" | "running" | "waiting" | "done" | "failed" | "cancelled";
    waitingFor?: "login" | "approval" | "question" | "user_control";
    question?: string;
    steps: { at: string; label: string }[];
    summary?: string;
    evidence?: { label: string; url?: string }[];
    files?: { name: string; size: number; id?: string; contentType?: string; skipped?: "too_big" | "type" | "limit" }[];
    error?: string;
  };
  page?: {
    pageId: string;
    title: string;
    emoji: string | null;
    status: "queued" | "outlining" | "writing" | "ready" | "editing" | "failed" | "cancelled";
    built: number;
    total: number;
    version: number;
    sections: string[];
    format?: "app";
    height?: number;
    draftId?: string;
    shared: boolean;
    url?: string;
    summary?: string;
    updatedAt: string;
    error?: string;
  };
  friendRequest?: {
    id: string;
    kind: "tell" | "ask" | "find_time";
    role: "sent" | "received";
    friendUserId: string;
    friendName: string;
    text: string;
    status: "held" | "delivered" | "waiting" | "answered" | "declined" | "expired" | "cancelled";
    policy: "allowed" | "asked";
    draft?: string;
    answer?: { text: string; by: "mate" | "person" };
    meeting?: { title: string; kind: string; durationMin: number; place: string | null };
    slots?: { start: string; end: string; reason: string }[];
    booked?: { start: string; end: string; link: string | null; ics: string | null };
    guest?: { url: string; message: string };
  };
  github?: { mate: string };
  sources?: { id: string; url: string; title: string; domain: string; publishedAt: string | null; favicon: string }[];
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
  watch?: {
    watchId: string;
    version: number;
    title: string;
    kind: "web" | "app";
    condition: string;
    action: string;
    status: "active" | "paused" | "fired" | "expired" | "cancelled" | "failed";
    every: string | null;
    app: string | null;
    lastNote: string | null;
    lastCheckedAt: string | null;
    expiresAt: string;
    firedAt: string | null;
  };
  memories?: { count: number };
  screen?: ScreenPoint;
  consult?: { mate: { id: string; name: string; color: string; shape?: string; gradient: [string, string, string] }; question: string; found: number };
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
  call?: { callId: string; durationSec: number; summary: string; actionItems: string[]; mates: { id: string; name: string; color: string; shape?: string; gradient: [string, string, string] }[]; lines: number };
  note?: { title: string; version: number; author: string; chatId: string };
  mate?: { id: string; name: string; role: string; roleDescription: string; color: string; shape?: string | null; gradient: [string, string, string]; chatId: string };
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
