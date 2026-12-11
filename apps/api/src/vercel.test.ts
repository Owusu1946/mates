import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { addProjectDomain, addRedirectDomain, createDeployment, getDomainConfig, uploadFiles, VercelError, waitForDeployment } from "./vercel.js";

type Sent = { url: URL; init: RequestInit };
let sent: Sent[] = [];
let answer: (sent: Sent) => { status?: number; body?: unknown } = () => ({ body: {} });

beforeEach(() => {
  sent = [];
  vi.stubEnv("VERCEL_TOKEN", "tok");
  vi.stubEnv("VERCEL_TEAM_ID", "team_1");
  vi.stubGlobal("fetch", async (url: URL, init: RequestInit) => {
    const request = { url, init };
    sent.push(request);
    const { status = 200, body = {} } = answer(request);
    return new Response(JSON.stringify(body), { status });
  });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("vercel", () => {
  it("uploads each file by its SHA-1, for the team, a few at a time", async () => {
    const files = Array.from({ length: 10 }, (_, i) => ({ path: `f${i}.txt`, bytes: Buffer.from(`file ${i}`) }));
    const uploaded = await uploadFiles(files);
    expect(sent).toHaveLength(10);
    expect(sent[0]!.url.pathname).toBe("/v2/files");
    expect(sent[0]!.url.searchParams.get("teamId")).toBe("team_1");
    const headers = new Headers(sent[0]!.init.headers);
    expect(headers.get("authorization")).toBe("Bearer tok");
    expect(headers.get("x-vercel-digest")).toBe(createHash("sha1").update("file 0").digest("hex"));
    expect(uploaded[3]).toEqual({ file: "f3.txt", sha: createHash("sha1").update("file 3").digest("hex"), size: 6 });
  });

  it("deploys to production with our build settings, skipping Vercel's detection prompt", async () => {
    answer = () => ({ body: { id: "dpl_1", url: "x.vercel.app", readyState: "QUEUED" } });
    const deployment = await createDeployment({ projectId: "prj_1", name: "mates-p1", files: [{ file: "index.html", sha: "abc", size: 3 }], settings: { framework: "vite", outputDirectory: "dist" } });
    expect(deployment.id).toBe("dpl_1");
    expect(sent[0]!.url.searchParams.get("skipAutoDetectionConfirmation")).toBe("1");
    expect(JSON.parse(sent[0]!.init.body as string)).toEqual({ name: "mates-p1", project: "prj_1", target: "production", files: [{ file: "index.html", sha: "abc", size: 3 }], projectSettings: { framework: "vite", outputDirectory: "dist" } });
  });

  it("waits until the build is done", async () => {
    const states = ["QUEUED", "BUILDING", "READY"];
    answer = () => ({ body: { id: "dpl_1", url: "x", readyState: states.shift() } });
    const sleep = vi.fn(async () => undefined);
    expect((await waitForDeployment("dpl_1", { sleep })).readyState).toBe("READY");
    expect(sleep).toHaveBeenCalledTimes(2);
  });

  it("gives up waiting after the time limit, with the state it had", async () => {
    answer = () => ({ body: { id: "dpl_1", url: "x", readyState: "BUILDING" } });
    expect((await waitForDeployment("dpl_1", { timeoutMs: 0, sleep: async () => undefined })).readyState).toBe("BUILDING");
  });

  it("raises Vercel's own error", async () => {
    answer = () => ({ status: 403, body: { error: { code: "forbidden", message: "Not allowed" } } });
    await expect(createDeployment({ projectId: "p", name: "n", files: [], settings: { framework: null } })).rejects.toMatchObject({ status: 403, code: "forbidden", message: "Not allowed" });
  });

  it("treats a domain already on this project as added", async () => {
    answer = ({ init }) => (init.method === "POST" ? { status: 409, body: { error: { code: "domain_already_exists", message: "exists" } } } : { body: { name: "bakery.askorin.app", verified: true } });
    expect(await addProjectDomain("prj_1", "bakery.askorin.app")).toEqual({ name: "bakery.askorin.app", verified: true });
  });

  it("refuses a domain another project has", async () => {
    answer = ({ init }) => (init.method === "POST" ? { status: 409, body: { error: { code: "domain_already_in_use", message: "in use" } } } : { status: 404, body: { error: { code: "not_found", message: "no" } } });
    await expect(addProjectDomain("prj_1", "bakery.askorin.app")).rejects.toBeInstanceOf(VercelError);
  });

  it("reads a domain's DNS for one project, and adds www as a redirect", async () => {
    answer = () => ({ body: { misconfigured: true } });
    await getDomainConfig("bakerygh.com", "prj_1");
    expect(sent[0]!.url.pathname).toBe("/v6/domains/bakerygh.com/config");
    expect(sent[0]!.url.searchParams.get("projectIdOrName")).toBe("prj_1");
    await addRedirectDomain("prj_1", "www.bakerygh.com", "bakerygh.com");
    expect(JSON.parse(sent[1]!.init.body as string)).toEqual({ name: "www.bakerygh.com", redirect: "bakerygh.com", redirectStatusCode: 308 });
  });
});
