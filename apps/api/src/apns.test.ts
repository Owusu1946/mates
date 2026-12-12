import { createPublicKey, generateKeyPairSync, verify } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { providerToken, sendLiveActivity, type ApnsRequest } from "./apns.js";

const { privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
const pem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
vi.stubEnv("APNS_KEY_ID", "KEY123");
vi.stubEnv("APNS_TEAM_ID", "TEAM123");
vi.stubEnv("APNS_PRIVATE_KEY", pem.replace(/\n/g, "\\n"));

describe("the APNs provider token", () => {
  it("is an ES256 JWT Apple can check with the key's public half", () => {
    const token = providerToken("KEY123", "TEAM123", pem, 1_700_000_000_000);
    const [header, claims, signature] = token.split(".");
    expect(JSON.parse(Buffer.from(header!, "base64url").toString())).toEqual({ alg: "ES256", kid: "KEY123" });
    expect(JSON.parse(Buffer.from(claims!, "base64url").toString())).toEqual({ iss: "TEAM123", iat: 1_700_000_000 });
    const ok = verify("sha256", Buffer.from(`${header}.${claims}`), { key: createPublicKey(privateKey), dsaEncoding: "ieee-p1363" }, Buffer.from(signature!, "base64url"));
    expect(ok).toBe(true);
  });
});

describe("sending a Live Activity push", () => {
  it("uses the liveactivity push type and the app's liveactivity topic", async () => {
    const sent: ApnsRequest[] = [];
    const result = await sendLiveActivity("tok", { aps: {} }, { priority: 5, environment: "production" }, async (request) => (sent.push(request), { status: 200, body: "" }));
    expect(result).toEqual({ ok: true, environment: "production" });
    expect(sent[0]!.headers).toMatchObject({ "apns-push-type": "liveactivity", "apns-topic": "app.askorin.mates.push-type.liveactivity", "apns-priority": "5" });
    expect(sent[0]!.headers.authorization).toMatch(/^bearer [\w-]+\.[\w-]+\.[\w-]+$/);
  });

  it("tries the sandbox when production calls a dev build's token bad, and remembers which answered", async () => {
    const tried: string[] = [];
    const result = await sendLiveActivity("tok", {}, { priority: 10 }, async ({ environment }) => {
      tried.push(environment);
      return environment === "production" ? { status: 400, body: JSON.stringify({ reason: "BadDeviceToken" }) } : { status: 200, body: "" };
    });
    expect(tried).toEqual(["production", "development"]);
    expect(result).toEqual({ ok: true, environment: "development" });
  });

  it("says when an activity is gone, so it isn't sent to again", async () => {
    const result = await sendLiveActivity("tok", {}, { priority: 5, environment: "production" }, async () => ({ status: 410, body: JSON.stringify({ reason: "Unregistered" }) }));
    expect(result).toMatchObject({ ok: false, gone: true });
    const other = await sendLiveActivity("tok", {}, { priority: 5, environment: "production" }, async () => ({ status: 429, body: JSON.stringify({ reason: "TooManyRequests" }) }));
    expect(other).toMatchObject({ ok: false, gone: false, reason: "TooManyRequests" });
  });
});
