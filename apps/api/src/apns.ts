import { createPrivateKey, sign } from "node:crypto";
import http2 from "node:http2";

/**
 * Apple's push service, spoken directly: Live Activities need the `liveactivity` push type, which
 * Expo's push service doesn't send (docs.expo.dev widgets, "Remote updates with push
 * notifications"). Token-based auth: a JWT signed with the .p8 key, refreshed every 50 minutes
 * (Apple refuses one refreshed more often than every 20, and one older than an hour).
 */

export type ApnsEnvironment = "production" | "development";
export type ApnsResult = { ok: true; environment: ApnsEnvironment } | { ok: false; status: number; reason: string; gone: boolean };
export type ApnsRequest = { environment: ApnsEnvironment; token: string; headers: Record<string, string>; body: string };
export type ApnsTransport = (request: ApnsRequest) => Promise<{ status: number; body: string }>;

const HOSTS: Record<ApnsEnvironment, string> = { production: "https://api.push.apple.com", development: "https://api.sandbox.push.apple.com" };
const JWT_LIFETIME_MS = 50 * 60_000;

export const apnsConfigured = () => Boolean(process.env.APNS_KEY_ID && process.env.APNS_PRIVATE_KEY && (process.env.APNS_TEAM_ID ?? DEFAULT_TEAM));
const DEFAULT_TEAM = "6KBN2JVL76";
const bundleId = () => process.env.APNS_BUNDLE_ID ?? "app.askorin.mates";

const base64url = (value: Buffer | string) => Buffer.from(value).toString("base64url");

/** An APNs provider token: ES256 over `{alg, kid}.{iss, iat}`, with the signature as raw r‖s. */
export function providerToken(keyId: string, teamId: string, privateKeyPem: string, nowMs: number) {
  const header = base64url(JSON.stringify({ alg: "ES256", kid: keyId }));
  const claims = base64url(JSON.stringify({ iss: teamId, iat: Math.floor(nowMs / 1000) }));
  const signature = sign("sha256", Buffer.from(`${header}.${claims}`), { key: createPrivateKey(privateKeyPem), dsaEncoding: "ieee-p1363" });
  return `${header}.${claims}.${base64url(signature)}`;
}

let cached: { token: string; at: number } | null = null;
function currentToken(now = Date.now()) {
  if (cached && now - cached.at < JWT_LIFETIME_MS) return cached.token;
  // Environments hold a .p8 as one line, with its line breaks written as \n.
  const pem = process.env.APNS_PRIVATE_KEY!.replace(/\\n/g, "\n");
  cached = { token: providerToken(process.env.APNS_KEY_ID!, process.env.APNS_TEAM_ID ?? DEFAULT_TEAM, pem, now), at: now };
  return cached.token;
}

const sessions = new Map<ApnsEnvironment, http2.ClientHttp2Session>();
function session(environment: ApnsEnvironment) {
  const open = sessions.get(environment);
  if (open && !open.closed && !open.destroyed) return open;
  const next = http2.connect(HOSTS[environment]);
  next.on("error", () => sessions.delete(environment));
  next.on("close", () => sessions.delete(environment));
  // An idle connection shouldn't keep a worker process alive.
  next.unref();
  sessions.set(environment, next);
  return next;
}

const http2Transport: ApnsTransport = ({ environment, token, headers, body }) =>
  new Promise((resolve, reject) => {
    const stream = session(environment).request({ ":method": "POST", ":path": `/3/device/${token}`, ...headers });
    let status = 0;
    let text = "";
    stream.setTimeout(10_000, () => stream.close(http2.constants.NGHTTP2_CANCEL));
    stream.on("response", (head) => (status = Number(head[":status"] ?? 0)));
    stream.on("data", (chunk: Buffer) => (text += chunk.toString("utf8")));
    stream.on("end", () => resolve({ status, body: text }));
    stream.on("error", reject);
    stream.end(body);
  });

const reasonOf = (body: string) => {
  try {
    return String((JSON.parse(body) as { reason?: unknown }).reason ?? "");
  } catch {
    return "";
  }
};

/**
 * Sends one Live Activity push. A token from a dev build belongs to the sandbox, so when it isn't
 * known which, production goes first and the sandbox is tried when production calls the token bad.
 * `gone` means the activity has ended or the app was removed: stop sending to it.
 */
export async function sendLiveActivity(
  token: string,
  payload: unknown,
  options: { priority: 5 | 10; environment?: ApnsEnvironment | null },
  transport: ApnsTransport = http2Transport,
): Promise<ApnsResult> {
  const headers = {
    authorization: `bearer ${currentToken()}`,
    "apns-push-type": "liveactivity",
    "apns-topic": `${bundleId()}.push-type.liveactivity`,
    "apns-priority": String(options.priority),
    "content-type": "application/json",
  };
  const body = JSON.stringify(payload);
  const order: ApnsEnvironment[] = options.environment ? [options.environment] : ["production", "development"];
  let last: ApnsResult = { ok: false, status: 0, reason: "NotSent", gone: false };
  for (const environment of order) {
    const answer = await transport({ environment, token, headers, body });
    if (answer.status === 200) return { ok: true, environment };
    const reason = reasonOf(answer.body);
    last = { ok: false, status: answer.status, reason, gone: answer.status === 410 || reason === "Unregistered" || reason === "ExpiredToken" };
    if (!(answer.status === 400 && reason === "BadDeviceToken")) break;
  }
  return last;
}
