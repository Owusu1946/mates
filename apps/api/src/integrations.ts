import type { WorkflowCard } from "@muse-clone/client-core";
import { Composio } from "@composio/core";
import { OpenAIProvider } from "@composio/openai";
import { eq } from "drizzle-orm";
import { getDb } from "./db/client.js";
import { integrationSessions } from "./db/schema.js";

export type AppConnection = {
  slug: string;
  name: string;
  logo?: string;
  connected: boolean;
  noAuth: boolean;
  status: string;
};
export type { WorkflowCard } from "@muse-clone/client-core";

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
