import { randomUUID } from "node:crypto";
import { createClerkClient } from "@clerk/backend";
import { and, eq, inArray } from "drizzle-orm";
import { getDb } from "./db/client.js";
import {
  codeRunActivities,
  codeSitePublishes,
  codeSites,
  agentRuns,
  attachments,
  browserSessions,
  calls,
  chats,
  codePreviews,
  codeProjects,
  codeRuns,
  computerGoals,
  computers,
  decks,
  pcActivity,
  pcDevices,
  pages,
  pageDrafts,
  delegations,
  deviceTokens,
  findings,
  friendInvites,
  friends,
  mateRequests,
  githubInstallations,
  integrationSessions,
  mates,
  memories,
  mateNotificationSettings,
  proactiveNotifications,
  messageFeedback,
  messageReactions,
  missions,
  profiles,
  recallEntries,
  reminders,
  routines,
  morningBriefSettings,
  morningBriefs,
  slackLinks,
  slackQueue,
  slackRuns,
  textLinkCodes,
  textLinks,
  textQueue,
  textRuns,
  undoActions,
  actionGrants,
  planPeriods,
  usageDaily,
  usageEvents,
  usageWindows,
  watches,
  habitNudges,
  habits,
  interests,
  activityEvents,
  meetingPreps,
  planGrants,
  billingEvents,
} from "./db/schema.js";
import { deleteComputerFor } from "./computers.js";
import { deleteProjectVolume } from "./computer.js";
import { removeSiteHosting, siteHosting } from "./code-sites.js";
import { deleteFriendRowsAbout } from "./friends.js";
import { deleteRequestsTo } from "./mate-requests.js";
import { getEnv } from "./env.js";
import { githubConfigured, uninstallAll } from "./github.js";
import { getComposio } from "./integrations.js";
import { deleteWatchTriggers } from "./watches.js";
import { stopObserving } from "./habits/observers.js";

// Delete children before their parents; unlisted child tables use ON DELETE CASCADE.
export const ACCOUNT_TABLES = [
  codeRunActivities,
  codeRuns,
  codePreviews,
  codeSitePublishes,
  codeSites,
  codeProjects,
  computerGoals,
  computers,
  pcActivity,
  pcDevices,
  decks,
  pages,
  pageDrafts,
  routines,
  morningBriefSettings,
  morningBriefs,
  slackRuns,
  slackQueue,
  slackLinks,
  textRuns,
  textQueue,
  textLinks,
  textLinkCodes,
  delegations,
  findings,
  friendInvites,
  friends,
  mateRequests,
  browserSessions,
  agentRuns,
  recallEntries,
  attachments,
  memories,
  reminders,
  undoActions,
  actionGrants,
  deviceTokens,
  missions,
  calls,
  messageFeedback,
  messageReactions,
  chats,
  mateNotificationSettings,
  proactiveNotifications,
  mates,
  integrationSessions,
  githubInstallations,
  usageWindows,
  watches,
  habitNudges,
  habits,
  interests,
  activityEvents,
  meetingPreps,
  planGrants,
  billingEvents,
  profiles,
] as const;

export const ACCOUNT_LEDGERS = [usageEvents, usageDaily, planPeriods] as const;

async function disconnectAllApps(userId: string) {
  if (!process.env.COMPOSIO_API_KEY) return;
  const composio = getComposio();
  // Re-list after each pass rather than paging: deleting shifts any cursor.
  for (let pass = 0; pass < 10; pass++) {
    const accounts = await composio.connectedAccounts.list({ userIds: [userId] });
    if (!accounts.items.length) return;
    for (const account of accounts.items) await composio.connectedAccounts.delete(account.id);
  }
  throw new Error("Some apps could not be disconnected.");
}

// Delete data before Clerk so a partial failure can still be retried by signing in.
export async function deleteAccount(userId: string) {
  const db = getDb();
  await db
    .update(delegations)
    .set({ cancelRequested: true })
    .where(and(eq(delegations.clerkUserId, userId), inArray(delegations.status, ["queued", "running"])));
  await disconnectAllApps(userId);
  if (githubConfigured()) await uninstallAll(userId);
  await deleteWatchTriggers(userId).catch(() => undefined);
  await stopObserving(userId).catch(() => undefined);
  await deleteComputerFor(userId);
  // A project's files live on a volume of its own, and its published site on Vercel, outside the database.
  for (const project of await getDb().select({ id: codeProjects.id }).from(codeProjects).where(eq(codeProjects.clerkUserId, userId))) {
    await removeSiteHosting(await siteHosting(project.id));
    await deleteProjectVolume(project.id);
  }
  await deleteFriendRowsAbout(userId);
  await deleteRequestsTo(userId);
  const anonymous = `deleted_${randomUUID()}`;
  const [first, ...rest] = [
    ...ACCOUNT_LEDGERS.map((table) => db.update(table).set({ clerkUserId: anonymous }).where(eq(table.clerkUserId, userId))),
    ...ACCOUNT_TABLES.map((table) => db.delete(table).where(eq(table.clerkUserId, userId))),
  ];
  await db.batch([first!, ...rest]);
  await createClerkClient({ secretKey: getEnv().CLERK_SECRET_KEY }).users.deleteUser(userId);
}
