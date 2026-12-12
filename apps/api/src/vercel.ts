import { createHash } from "node:crypto";

/**
 * Vercel's REST API, for publishing sites (code-sites.ts): one Vercel project per Mates project,
 * deployed from its source files, which Vercel builds itself (vercel.com/docs/rest-api). Only what
 * publishing needs, on plain fetch.
 */

const API = "https://api.vercel.com";
/** Files uploaded at once: enough to be quick, few enough not to trip Vercel's rate limits. */
const UPLOADS_AT_ONCE = 8;

export const vercelConfigured = () => Boolean(process.env.VERCEL_TOKEN);

export class VercelError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

async function call<T>(path: string, init: RequestInit & { query?: Record<string, string> } = {}): Promise<T> {
  const url = new URL(path, API);
  if (process.env.VERCEL_TEAM_ID) url.searchParams.set("teamId", process.env.VERCEL_TEAM_ID);
  for (const [key, value] of Object.entries(init.query ?? {})) url.searchParams.set(key, value);
  const headers = new Headers(init.headers);
  headers.set("authorization", `Bearer ${process.env.VERCEL_TOKEN}`);
  if (typeof init.body === "string") headers.set("content-type", "application/json");
  const response = await fetch(url, { ...init, headers });
  const text = await response.text();
  const body = text ? (JSON.parse(text) as { error?: { code?: string; message?: string } }) : {};
  if (!response.ok) throw new VercelError(response.status, body.error?.code ?? "unknown", body.error?.message ?? `Vercel answered ${response.status}`);
  return body as T;
}

export type SiteSettings = { framework: string | null; outputDirectory?: string };

/** A new project, private to us: the name is ours, never shown. */
export async function createProject(name: string, settings: SiteSettings) {
  const project = await call<{ id: string }>("/v11/projects", {
    method: "POST",
    body: JSON.stringify({ name, framework: settings.framework, ...(settings.outputDirectory ? { outputDirectory: settings.outputDirectory } : {}) }),
  });
  return project.id;
}

export const deleteProject = (projectId: string) => call(`/v9/projects/${encodeURIComponent(projectId)}`, { method: "DELETE" });

export type SiteFile = { path: string; bytes: Buffer };

/** Uploads one file by its SHA-1; one Vercel already has is accepted again at once. */
async function uploadFile(file: SiteFile) {
  const sha = createHash("sha1").update(file.bytes).digest("hex");
  await call("/v2/files", { method: "POST", body: new Uint8Array(file.bytes), headers: { "content-type": "application/octet-stream", "x-vercel-digest": sha, "content-length": String(file.bytes.length) } });
  return { file: file.path, sha, size: file.bytes.length };
}

export async function uploadFiles(files: SiteFile[]) {
  const uploaded: { file: string; sha: string; size: number }[] = [];
  for (let start = 0; start < files.length; start += UPLOADS_AT_ONCE) {
    uploaded.push(...(await Promise.all(files.slice(start, start + UPLOADS_AT_ONCE).map(uploadFile))));
  }
  return uploaded;
}

export type DeploymentState = "QUEUED" | "INITIALIZING" | "BUILDING" | "READY" | "ERROR" | "CANCELED" | "BLOCKED";
export type Deployment = { id: string; url: string; readyState: DeploymentState; errorMessage?: string | null };

/** A production deployment of these files, which Vercel builds with the settings given. */
export function createDeployment(input: { projectId: string; name: string; files: { file: string; sha: string; size: number }[]; settings: SiteSettings }) {
  return call<Deployment>("/v13/deployments", {
    method: "POST",
    // Our settings win over what Vercel would detect, without asking.
    query: { skipAutoDetectionConfirmation: "1" },
    body: JSON.stringify({
      name: input.name,
      project: input.projectId,
      target: "production",
      files: input.files,
      projectSettings: { framework: input.settings.framework, ...(input.settings.outputDirectory ? { outputDirectory: input.settings.outputDirectory } : {}) },
    }),
  });
}

export const getDeployment = (id: string) => call<Deployment>(`/v13/deployments/${encodeURIComponent(id)}`);

export const deploymentDone = (state: DeploymentState) => state === "READY" || state === "ERROR" || state === "CANCELED";

/** Waits for a deployment to finish building, checking every few seconds, up to `timeoutMs`. */
export async function waitForDeployment(id: string, { timeoutMs = 10 * 60_000, everyMs = 4_000, sleep = (ms: number) => new Promise((done) => setTimeout(done, ms)) } = {}) {
  const until = Date.now() + timeoutMs;
  for (;;) {
    const deployment = await getDeployment(id);
    if (deploymentDone(deployment.readyState) || Date.now() >= until) return deployment;
    await sleep(everyMs);
  }
}

export type DomainVerification = { type: string; domain: string; value: string; reason: string };
export type ProjectDomain = { name: string; verified: boolean; verification?: DomainVerification[] };

/** Points a domain at the project; one Vercel already has on it answers as it is. */
export async function addProjectDomain(projectId: string, name: string): Promise<ProjectDomain> {
  try {
    return await call<ProjectDomain>(`/v10/projects/${encodeURIComponent(projectId)}/domains`, { method: "POST", body: JSON.stringify({ name }) });
  } catch (error) {
    // 409 is also a domain on another project: only this project's own copy answers.
    if (!(error instanceof VercelError) || error.status !== 409) throw error;
    const own = await getProjectDomain(projectId, name).catch(() => null);
    if (!own) throw error;
    return own;
  }
}

export const getProjectDomain = (projectId: string, name: string) => call<ProjectDomain>(`/v9/projects/${encodeURIComponent(projectId)}/domains/${encodeURIComponent(name)}`);

export const removeProjectDomain = (projectId: string, name: string) => call(`/v9/projects/${encodeURIComponent(projectId)}/domains/${encodeURIComponent(name)}`, { method: "DELETE" });

export const verifyProjectDomain = (projectId: string, name: string) => call<ProjectDomain>(`/v9/projects/${encodeURIComponent(projectId)}/domains/${encodeURIComponent(name)}/verify`, { method: "POST" });

/** Points `name` at another of the project's domains instead, e.g. www.bakerygh.com at bakerygh.com. */
export const addRedirectDomain = (projectId: string, name: string, to: string) =>
  call<ProjectDomain>(`/v10/projects/${encodeURIComponent(projectId)}/domains`, { method: "POST", body: JSON.stringify({ name, redirect: to, redirectStatusCode: 308 }) });

export type DomainConfig = {
  misconfigured: boolean;
  recommendedIPv4?: { rank: number; value: string[] }[];
  recommendedCNAME?: { rank: number; value: string }[];
};

/** How the domain's DNS is set now, and what Vercel would have it set to, for this project. */
export const getDomainConfig = (name: string, projectId: string) => call<DomainConfig>(`/v6/domains/${encodeURIComponent(name)}/config`, { query: { projectIdOrName: projectId } });
