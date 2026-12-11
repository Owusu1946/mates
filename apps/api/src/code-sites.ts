import { isSafePath } from "@muse-clone/code-core";
import { templateById } from "@muse-clone/code-templates";
import { tasks } from "@trigger.dev/sdk";
import { and, count, desc, eq, gte, inArray, lt, ne, or } from "drizzle-orm";
import JSZip from "jszip";
import { refreshProjectFiles } from "./code-files.js";
import { buildFailure, customDomain, dnsRecords, nameCandidates, PUBLISH_DAILY_LIMIT, registeredDomain, siteBehind, siteHost, siteName, siteUrl, type DnsRecord } from "./code-sites.logic.js";
import { getDb } from "./db/client.js";
import { chatMessages, chats, codeProjects, codeProjectSnapshots, codeSitePublishes, codeSites, type CodeSiteStatus } from "./db/schema.js";
import { pushReturnTripToUser } from "./delivery.js";
import { userPlan } from "./usage/gate.js";
import { canCode } from "./usage/plans.js";
import { addProjectDomain, addRedirectDomain, createDeployment, createProject, deleteProject as deleteVercelProject, getDomainConfig, getProjectDomain, removeProjectDomain, uploadFiles, VercelError, vercelConfigured, verifyProjectDomain, waitForDeployment, type SiteFile } from "./vercel.js";

/**
 * Publishing a cloud project's site, at `<name>.askorin.app`: its source as of the last run (the
 * snapshot code-files.ts keeps) goes to a Vercel project of its own, and Vercel builds it. No
 * sandbox is needed, so publishing works while the mates' computers are busy or down. A site goes
 * live only when you publish it; a later run changes it only when you publish again.
 */

/** Longer than the worker may take (its maxDuration), so a publish this old has died. */
const STUCK_MS = 20 * 60_000;

export type SiteView = {
  name: string;
  url: string;
  status: CodeSiteStatus;
  error: string | null;
  publishedAt: string | null;
  publishedRunId: string | null;
  /** The project changed since it was published: there's an update to publish. */
  behind: boolean;
  /** Your own address for it: waiting until its DNS points here, with the records to set. */
  domain: DomainView | null;
};

export type DomainView = { name: string; status: "waiting" | "live"; records: DnsRecord[] };

async function ownedProject(userId: string, id: string) {
  const [row] = await getDb().select().from(codeProjects).where(and(eq(codeProjects.id, id), eq(codeProjects.clerkUserId, userId)));
  return row ?? null;
}

const snapshotInfo = async (projectId: string) => {
  const [row] = await getDb().select({ runId: codeProjectSnapshots.runId, commit: codeProjectSnapshots.commit, createdAt: codeProjectSnapshots.createdAt, archiveBytes: codeProjectSnapshots.archiveBytes }).from(codeProjectSnapshots).where(eq(codeProjectSnapshots.projectId, projectId));
  return row ?? null;
};

function view(site: typeof codeSites.$inferSelect, snapshot: { commit: string | null; createdAt: Date } | null, domain: DomainView | null = null): SiteView {
  const published = site.publishedAt;
  const behind = siteBehind(site, snapshot);
  return {
    name: site.name,
    url: site.url ?? siteUrl(site.name),
    status: site.status,
    error: site.error,
    publishedAt: published?.toISOString() ?? null,
    publishedRunId: site.publishedRunId,
    behind,
    domain: domain ?? (site.customDomain ? { name: site.customDomain, status: site.domainVerified ? "live" : "waiting", records: [] } : null),
  };
}

/**
 * The project's site, or null with names to suggest when it was never published. `publishable`:
 * whether it can be at all (a cloud project made from a website template), so apps offer it only then.
 */
export async function siteFor(userId: string, projectId: string): Promise<{ site: SiteView | null; suggestions: string[]; publishable: boolean } | null> {
  const project = await ownedProject(userId, projectId);
  if (!project) return null;
  const publishable = !project.deviceId && Boolean(templateById(project.template)?.site) && vercelConfigured();
  const [site] = await getDb().select().from(codeSites).where(eq(codeSites.projectId, projectId));
  if (site) return { site: view(site, await snapshotInfo(projectId), await domainView(site)), suggestions: [], publishable };
  return { site: null, suggestions: publishable ? await freeNames(nameCandidates(project.name), projectId, 3) : [], publishable };
}

/** Which of these names no other project has, in order, at most `limit`. */
async function freeNames(names: string[], projectId: string, limit: number) {
  if (!names.length) return [];
  const taken = await getDb().select({ name: codeSites.name }).from(codeSites).where(and(inArray(codeSites.name, names), ne(codeSites.projectId, projectId)));
  const used = new Set(taken.map((row) => row.name));
  return names.filter((name) => !used.has(name)).slice(0, limit);
}

export type NameAnswer = { name: string; available: true } | { available: false; error: string; suggestions: string[] };

/** Whether a name can be this project's address, as you type it. */
export async function checkName(projectId: string, projectName: string, raw: string): Promise<NameAnswer> {
  const checked = siteName(raw);
  if ("error" in checked) return { available: false, error: checked.error, suggestions: await freeNames(nameCandidates(projectName), projectId, 3) };
  const [free] = await freeNames([checked.name], projectId, 1);
  if (free) return { name: free, available: true };
  const base = checked.name.slice(0, 36);
  return { available: false, error: `${siteHost(checked.name)} is taken.`, suggestions: await freeNames([...nameCandidates(checked.name), `${base}-${new Date().getFullYear()}`, ...nameCandidates(projectName)], projectId, 3) };
}

export async function checkNameFor(userId: string, projectId: string, raw: string) {
  const project = await ownedProject(userId, projectId);
  return project ? checkName(projectId, project.name, raw) : null;
}

export type PublishResult = { site: SiteView } | { needsName: true; suggestions: string[] } | { error: string; upgrade?: boolean; suggestions?: string[] };

const uniqueViolation = (error: unknown) => String((error as { cause?: { code?: string }; code?: string }).cause?.code ?? (error as { code?: string }).code) === "23505";

/**
 * Publishes the project as it is after its last run. The first time it needs a name (the site
 * keeps it after that). Answers at once; the build carries on in the worker (`runPublish`).
 */
export async function publishSite(userId: string, projectId: string, input: { name?: string; chatId?: string | null } = {}): Promise<PublishResult> {
  const project = await ownedProject(userId, projectId);
  if (!project) return { error: "That project wasn’t found." };
  if (project.deviceId) return { error: "That project lives on your computer. Publishing is for projects in the mates’ cloud for now." };
  const template = templateById(project.template);
  if (!template?.site) return { error: `${project.name} is a ${template?.name.toLowerCase() ?? "project"}, not a website, so there’s no site to publish.` };
  if (!project.scaffolded) return { error: `${project.name} has nothing in it yet. Build something first.` };
  if (!canCode(await userPlan(userId))) return { error: "Publishing sites comes with the Pro and Max plans.", upgrade: true };
  if (!vercelConfigured()) return { error: "Publishing isn’t set up on this server yet." };

  const [{ today = 0 } = {}] = await getDb().select({ today: count() }).from(codeSitePublishes).where(and(eq(codeSitePublishes.clerkUserId, userId), gte(codeSitePublishes.createdAt, new Date(Date.now() - 24 * 3_600_000))));
  if (today >= PUBLISH_DAILY_LIMIT()) return { error: `You’ve published ${today} times today. Try again tomorrow.` };

  let [site] = await getDb().select().from(codeSites).where(eq(codeSites.projectId, projectId));
  // One publish at a time; one stuck longer than any build (its worker died) can be replaced.
  const stuckBefore = new Date(Date.now() - STUCK_MS);
  if (site?.status === "publishing" && site.updatedAt > stuckBefore) return { site: view(site, await snapshotInfo(projectId)) };

  // The source to publish: the run's snapshot, or one taken now for a project from before them.
  let snapshot = await snapshotInfo(projectId);
  if (!snapshot) {
    const taken = await refreshProjectFiles(userId, projectId).catch((error: unknown) => ({ error: error instanceof Error ? error.message : "The files couldn’t be read." }));
    if ("error" in taken) return { error: taken.error };
    snapshot = await snapshotInfo(projectId);
  }
  if (!snapshot?.archiveBytes) return { error: `${project.name} is too big to publish from here (over 15 MB of source).` };

  if (!site) {
    if (!input.name) return { needsName: true, suggestions: await freeNames(nameCandidates(project.name), projectId, 3) };
    const answer = await checkName(projectId, project.name, input.name);
    if (!answer.available) return { error: answer.error, suggestions: answer.suggestions };
    try {
      [site] = await getDb().insert(codeSites).values({ projectId, clerkUserId: userId, name: answer.name, status: "publishing" }).returning();
    } catch (error) {
      if (!uniqueViolation(error)) throw error;
      // Someone took it a moment ago, or this project's own publish raced this one.
      const [own] = await getDb().select().from(codeSites).where(eq(codeSites.projectId, projectId));
      if (own) return { site: view(own, snapshot) };
      return { error: `${siteHost(answer.name)} was just taken.`, suggestions: await freeNames(nameCandidates(project.name), projectId, 3) };
    }
  } else {
    // The row is claimed first, so two publishes at once can't both start.
    const [claimed] = await getDb().update(codeSites).set({ status: "publishing", error: null, updatedAt: new Date() }).where(and(eq(codeSites.projectId, projectId), or(ne(codeSites.status, "publishing"), lt(codeSites.updatedAt, stuckBefore)))).returning();
    if (!claimed) return { site: view(site, snapshot) };
    site = claimed;
  }

  const [publish] = await getDb().insert(codeSitePublishes).values({ projectId, clerkUserId: userId, runId: snapshot.runId, commit: snapshot.commit, chatId: input.chatId ?? null, status: "building" }).returning();
  try {
    await tasks.trigger("cooper-site-publish", { publishId: publish!.id }, { concurrencyKey: projectId, idempotencyKey: `site_${publish!.id}` });
  } catch (error) {
    await finish(site!, publish!.id, { error: "The publish couldn’t start. Try again." });
    throw error;
  }
  return { site: view(site!, snapshot) };
}

/** A failure worth showing as it is; anything else is shown as a plain "try again". */
class PublishError extends Error {}

/** What Vercel gets: every file the snapshot lists, out of its zip. */
export async function siteFiles(archive: Buffer, files: { path: string }[]): Promise<SiteFile[]> {
  const zip = await JSZip.loadAsync(archive);
  const out: SiteFile[] = [];
  for (const { path } of files) {
    const entry = isSafePath(path) ? zip.file(path) : null;
    if (entry) out.push({ path, bytes: await entry.async("nodebuffer") });
  }
  return out;
}

async function finish(site: typeof codeSites.$inferSelect, publishId: string, outcome: { live: { url: string; deploymentId: string; runId: string | null; commit: string | null } } | { error: string }) {
  const now = new Date();
  if ("live" in outcome) {
    await getDb().update(codeSitePublishes).set({ status: "live", readyAt: now }).where(eq(codeSitePublishes.id, publishId));
    await getDb().update(codeSites).set({ status: "live", url: outcome.live.url, liveDeploymentId: outcome.live.deploymentId, publishedRunId: outcome.live.runId, publishedCommit: outcome.live.commit, publishedAt: now, error: null, updatedAt: now }).where(eq(codeSites.projectId, site.projectId));
    return;
  }
  await getDb().update(codeSitePublishes).set({ status: "failed", error: outcome.error }).where(eq(codeSitePublishes.id, publishId));
  // A site that was live stays live as it was: only the update failed.
  const status: CodeSiteStatus = site.liveDeploymentId ? "live" : "failed";
  await getDb().update(codeSites).set({ status, error: outcome.error, updatedAt: now }).where(eq(codeSites.projectId, site.projectId));
}

/**
 * Says how a publish went: in the chat that asked for it, and as a notification, since a build
 * takes a minute or two and you may have moved on. Never throws: the site is live either way.
 */
async function tell(publish: typeof codeSitePublishes.$inferSelect, projectName: string, outcome: { url: string; first: boolean } | { error: string }) {
  const text = "url" in outcome
    ? `**${projectName}** is ${outcome.first ? "live" : "updated"} at [${outcome.url.replace(/^https:\/\//, "")}](${outcome.url}).`
    : `**${projectName}** didn’t go live. ${outcome.error}`;
  try {
    if (publish.chatId) {
      const [latest] = await getDb().select({ id: chatMessages.id }).from(chatMessages).where(eq(chatMessages.chatId, publish.chatId)).orderBy(desc(chatMessages.createdAt)).limit(1);
      const messageId = `site_${publish.id}`;
      await getDb().batch([
        getDb().insert(chatMessages).values({
          chatId: publish.chatId,
          id: messageId,
          parentId: latest?.id ?? null,
          message: { id: messageId, role: "assistant", createdAt: new Date().toISOString(), content: [{ type: "text", text }], status: { type: "complete", reason: "stop" }, metadata: { custom: { sitePublishId: publish.id } } },
        }).onConflictDoNothing(),
        getDb().update(chats).set({ updatedAt: new Date() }).where(eq(chats.id, publish.chatId)),
      ]);
    }
    await pushReturnTripToUser({
      userId: publish.clerkUserId,
      chatId: publish.chatId,
      sourceKey: `site:${publish.id}`,
      title: "url" in outcome ? `${projectName} is ${outcome.first ? "live" : "updated"}` : `${projectName} didn’t go live`,
      body: "url" in outcome ? outcome.url.replace(/^https:\/\//, "") : outcome.error,
      data: { url: "url" in outcome ? outcome.url : undefined, chatId: publish.chatId ?? undefined, messageId: publish.chatId ? `site_${publish.id}` : undefined },
    });
  } catch (error) {
    console.warn("site_tell_failed", { publishId: publish.id, error: error instanceof Error ? error.message : String(error) });
  }
}

/** The worker's half (cooper-site-publish): upload, build, point the address at it. */
export async function runPublish(publishId: string) {
  const [publish] = await getDb().select().from(codeSitePublishes).where(eq(codeSitePublishes.id, publishId));
  if (!publish || publish.status !== "building") return;
  const [site] = await getDb().select().from(codeSites).where(eq(codeSites.projectId, publish.projectId));
  const [project] = await getDb().select().from(codeProjects).where(eq(codeProjects.id, publish.projectId));
  const [snapshot] = await getDb().select().from(codeProjectSnapshots).where(eq(codeProjectSnapshots.projectId, publish.projectId));
  if (!site || !project) return;
  // Settings as they are now, so a template's later fix applies to the next publish.
  const settings = templateById(project.template)?.site;
  try {
    if (!settings || !snapshot?.archive) throw new PublishError("There’s nothing to publish in this project.");
    let vercelProjectId = site.vercelProjectId;
    if (!vercelProjectId) {
      vercelProjectId = await createProject(`mates-${project.id}`, settings);
      await getDb().update(codeSites).set({ vercelProjectId }).where(eq(codeSites.projectId, project.id));
    }
    const files = await uploadFiles(await siteFiles(snapshot.archive, snapshot.files));
    const created = await createDeployment({ projectId: vercelProjectId, name: `mates-${project.id}`, files, settings });
    await getDb().update(codeSitePublishes).set({ deploymentId: created.id }).where(eq(codeSitePublishes.id, publishId));
    const built = await waitForDeployment(created.id);
    if (built.readyState !== "READY") throw new PublishError(buildFailure(built));
    // The address follows the project's newest production deployment, so it's added once.
    await addProjectDomain(vercelProjectId, siteHost(site.name));
    await finish(site, publishId, { live: { url: siteUrl(site.name), deploymentId: built.id, runId: snapshot.runId, commit: snapshot.commit } });
    await tell(publish, project.name, { url: site.customDomain && site.domainVerified ? `https://${site.customDomain}` : siteUrl(site.name), first: !site.liveDeploymentId });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.warn("site_publish_failed", { projectId: project.id, publishId, error: message });
    const shown = error instanceof PublishError ? message : "Publishing didn’t work. Try again in a minute.";
    await finish(site, publishId, { error: shown });
    await tell(publish, project.name, { error: shown });
  }
}

/** The project's past publishes, newest first. */
export async function sitePublishes(userId: string, projectId: string, limit = 10) {
  const rows = await getDb().select().from(codeSitePublishes).where(and(eq(codeSitePublishes.projectId, projectId), eq(codeSitePublishes.clerkUserId, userId))).orderBy(desc(codeSitePublishes.createdAt)).limit(limit);
  return rows.map((row) => ({ id: row.id, runId: row.runId, status: row.status, error: row.error, createdAt: row.createdAt.toISOString(), readyAt: row.readyAt?.toISOString() ?? null }));
}

/** The project's Vercel project, read before the project is deleted (its site row goes with it). */
export async function siteHosting(projectId: string) {
  const [site] = await getDb().select({ vercelProjectId: codeSites.vercelProjectId }).from(codeSites).where(eq(codeSites.projectId, projectId));
  return site?.vercelProjectId ?? null;
}

/** Once the project is deleted: its Vercel project goes too, so nothing of it stays live. */
export async function removeSiteHosting(vercelProjectId: string | null) {
  if (vercelProjectId) await deleteVercelProject(vercelProjectId).catch((error: unknown) => console.warn("site_delete_failed", { vercelProjectId, error: error instanceof Error ? error.message : String(error) }));
}

const ownedSite = async (userId: string, projectId: string) => {
  const [site] = await getDb().select().from(codeSites).where(and(eq(codeSites.projectId, projectId), eq(codeSites.clerkUserId, userId)));
  return site ?? null;
};

/** The domain apex gets www sent to it too, as people type either. */
const wantsWww = (domain: string) => domain === registeredDomain(domain);

/**
 * Your own domain's state, checked with Vercel while it's waiting for DNS (Vercel checks again
 * itself; asking also verifies it as soon as it can be). Once it's live it isn't checked again.
 */
async function domainView(site: typeof codeSites.$inferSelect): Promise<DomainView | null> {
  if (!site.customDomain || !site.vercelProjectId) return null;
  if (site.domainVerified) return { name: site.customDomain, status: "live", records: [] };
  try {
    let domain = await getProjectDomain(site.vercelProjectId, site.customDomain);
    if (!domain.verified) domain = await verifyProjectDomain(site.vercelProjectId, site.customDomain).catch(() => domain);
    const config = await getDomainConfig(site.customDomain, site.vercelProjectId);
    const live = domain.verified && !config.misconfigured;
    if (live) await getDb().update(codeSites).set({ domainVerified: true, updatedAt: new Date() }).where(eq(codeSites.projectId, site.projectId));
    return { name: site.customDomain, status: live ? "live" : "waiting", records: live ? [] : dnsRecords(site.customDomain, config, domain.verified ? [] : domain.verification, wantsWww(site.customDomain)) };
  } catch (error) {
    console.warn("site_domain_check_failed", { projectId: site.projectId, error: error instanceof Error ? error.message : String(error) });
    return { name: site.customDomain, status: "waiting", records: [] };
  }
}

async function dropDomain(vercelProjectId: string, domain: string) {
  for (const name of wantsWww(domain) ? [`www.${domain}`, domain] : [domain]) {
    await removeProjectDomain(vercelProjectId, name).catch((error: unknown) => {
      if (!(error instanceof VercelError && error.status === 404)) throw error;
    });
  }
}

export type SiteChange = { site: SiteView } | { error: string; suggestions?: string[] };

/** Puts the site at your own domain too; it goes live there once your DNS points at it. */
export async function setCustomDomain(userId: string, projectId: string, raw: string): Promise<SiteChange> {
  const site = await ownedSite(userId, projectId);
  if (!site?.vercelProjectId || site.status === "unpublished") return { error: "Publish the site first, then add your domain." };
  const checked = customDomain(raw);
  if ("error" in checked) return checked;
  if (site.customDomain === checked.domain) return { site: view(site, await snapshotInfo(projectId), await domainView(site)) };
  try {
    await addProjectDomain(site.vercelProjectId, checked.domain);
    if (wantsWww(checked.domain)) await addRedirectDomain(site.vercelProjectId, `www.${checked.domain}`, checked.domain).catch((error: unknown) => {
      if (!(error instanceof VercelError && error.status === 409)) throw error;
    });
  } catch (error) {
    if (error instanceof VercelError && error.status === 409) return { error: `${checked.domain} is already used by another site. Remove it there first.` };
    if (error instanceof VercelError && error.status === 400) return { error: error.message };
    throw error;
  }
  if (site.customDomain) await dropDomain(site.vercelProjectId, site.customDomain).catch(() => undefined);
  const [saved] = await getDb().update(codeSites).set({ customDomain: checked.domain, domainVerified: false, updatedAt: new Date() }).where(eq(codeSites.projectId, projectId)).returning();
  return { site: view(saved!, await snapshotInfo(projectId), await domainView(saved!)) };
}

export async function removeCustomDomain(userId: string, projectId: string): Promise<SiteChange> {
  const site = await ownedSite(userId, projectId);
  if (!site) return { error: "This project has no site." };
  if (site.customDomain && site.vercelProjectId) await dropDomain(site.vercelProjectId, site.customDomain);
  const [saved] = await getDb().update(codeSites).set({ customDomain: null, domainVerified: false, updatedAt: new Date() }).where(eq(codeSites.projectId, projectId)).returning();
  return { site: view(saved!, await snapshotInfo(projectId)) };
}

/**
 * Takes the site down: its Vercel project goes, with every address on it. The name stays this
 * project's, and its history stays, so publishing again brings it back at the same address.
 */
export async function unpublishSite(userId: string, projectId: string): Promise<SiteChange> {
  const site = await ownedSite(userId, projectId);
  if (!site) return { error: "This project has no site." };
  if (site.status === "publishing" && site.updatedAt > new Date(Date.now() - STUCK_MS)) return { error: "It’s publishing right now. Wait for that to finish, then take it down." };
  if (site.vercelProjectId) await deleteVercelProject(site.vercelProjectId).catch((error: unknown) => {
    if (!(error instanceof VercelError && error.status === 404)) throw error;
  });
  const [saved] = await getDb()
    .update(codeSites)
    .set({ status: "unpublished", vercelProjectId: null, liveDeploymentId: null, url: null, customDomain: null, domainVerified: false, error: null, updatedAt: new Date() })
    .where(eq(codeSites.projectId, projectId))
    .returning();
  return { site: view(saved!, await snapshotInfo(projectId)) };
}

/** A new name for the site's address; the old address stops working. */
export async function renameSite(userId: string, projectId: string, raw: string): Promise<SiteChange> {
  const site = await ownedSite(userId, projectId);
  if (!site) return { error: "This project has no site." };
  if (site.status === "publishing") return { error: "It’s publishing right now. Rename it when that’s done." };
  const [project] = await getDb().select({ name: codeProjects.name }).from(codeProjects).where(eq(codeProjects.id, projectId));
  const answer = await checkName(projectId, project?.name ?? site.name, raw);
  if (!answer.available) return { error: answer.error, suggestions: answer.suggestions };
  if (answer.name === site.name) return { site: view(site, await snapshotInfo(projectId)) };
  let saved: typeof codeSites.$inferSelect | undefined;
  try {
    [saved] = await getDb().update(codeSites).set({ name: answer.name, url: site.url ? siteUrl(answer.name) : null, updatedAt: new Date() }).where(eq(codeSites.projectId, projectId)).returning();
  } catch (error) {
    if (!uniqueViolation(error)) throw error;
    return { error: `${siteHost(answer.name)} was just taken.`, suggestions: await freeNames(nameCandidates(answer.name), projectId, 3) };
  }
  // A live site moves now: the new address first, so it's never without one.
  if (site.vercelProjectId && site.liveDeploymentId) {
    try {
      await addProjectDomain(site.vercelProjectId, siteHost(answer.name));
    } catch (error) {
      await getDb().update(codeSites).set({ name: site.name, url: site.url }).where(eq(codeSites.projectId, projectId));
      throw error;
    }
    await removeProjectDomain(site.vercelProjectId, siteHost(site.name)).catch(() => undefined);
  }
  return { site: view(saved!, await snapshotInfo(projectId), await domainView(saved!)) };
}

export const publishTool = {
  type: "function" as const,
  function: {
    name: "cooper_project_publish",
    description:
      "Put one of the user's cloud projects live on the web at its own address, <name>.askorin.app, as its last run left it, or publish an update to a site that's already live. Only when they ask for it (\"put it live\", \"publish the update\"): a published site is public. The first time it needs a name for the address: use the one they gave, or leave name out to get suggestions to offer them. Returns at once; the build takes a minute or two, and the user is told in this chat when it's live.",
    parameters: {
      type: "object",
      additionalProperties: false,
      properties: {
        project: { type: "string", description: "The project's id or name." },
        name: { type: "string", description: "The address's first part, e.g. \"bakery\" for bakery.askorin.app. Only for the first publish; a live site keeps its name." },
      },
      required: ["project"],
    },
  },
};

/** What the mate is told about a publish it asked for, and what to say next. */
export function publishAnswer(project: string, result: PublishResult) {
  if ("site" in result) {
    const address = result.site.url.replace(/^https:\/\//, "");
    return { publishing: true, project, address: result.site.url, next: `Tell the user in one short sentence that ${project} is going live at ${address} in a minute or two, and that you'll say here when it is. Don't describe steps or give the link as ready yet.` };
  }
  if ("needsName" in result) {
    const first = result.suggestions[0];
    return { needsName: true, project, suggestions: result.suggestions.map(siteHost), next: `Ask the user what the address should be${first ? `, suggesting ${siteHost(first)}` : ""}. Then call cooper_project_publish again with the name they choose.` };
  }
  return { error: result.error, ...(result.suggestions?.length ? { suggestions: result.suggestions.map(siteHost), next: "Offer these free addresses instead and ask which they want." } : {}) };
}

/** Where the project's site is live, for offering an update after a run; null when it isn't. */
export async function liveAddress(projectId: string) {
  const [site] = await getDb().select({ name: codeSites.name, status: codeSites.status, customDomain: codeSites.customDomain, domainVerified: codeSites.domainVerified }).from(codeSites).where(eq(codeSites.projectId, projectId));
  if (!site || site.status !== "live") return null;
  return site.customDomain && site.domainVerified ? site.customDomain : siteHost(site.name);
}
