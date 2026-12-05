import { verifyToken as verifyClerkToken } from "@clerk/backend";
import type { WSContext, WSEvents } from "hono/ws";
import { getEnv } from "../env.js";
import { logActivity, recentSentNotices, revokeDeviceSecret, secretOf, setDeviceActive, setDevicePaused, touchDevice, upsertDevice } from "./pc-devices.js";
import {
  clampTimeout,
  hashSecret,
  helloIdentity,
  newDeviceSecret,
  noticeText,
  parseAppFrame,
  PC_ACTIVE_EVERY_MS,
  PC_HELLO_MS,
  PC_REPLAY_MS,
  PcRegistry,
  replayable,
  seenDue,
  type LinkSocket,
  type ServerFrame,
} from "./pc-link.logic.js";

/**
 * The PC link (GET /v1/pc/link, a WebSocket): the desktop app keeps it open while you're signed in,
 * so mates' cloud agent can later use your own computer through it. A WebSocket can't carry an auth
 * header from the app, so the first message says who you are and which PC this is:
 *
 *   app → { type: "hello", token | deviceSecret, device: { id, name, platform, appVersion, capabilities },
 *           paused, timezone?, notifications? }
 *                                          within 10 s, else the link closes (4408); timezone is the PC's
 *                                          IANA zone, notifications this PC's own switch (default true)
 *   API → { type: "ready", grants, paused, deviceSecret? }
 *                                          linked; paused is true if the PC or the phone paused it
 *   API → { type: "call", id, method, params }
 *   app → { type: "result", id, ok: true, result } | { type: "result", id, ok: false, error }
 *   app → { type: "state", paused }        the user paused or resumed from the PC
 *   API → { type: "paused", paused }       the user paused or resumed from the phone or the app
 *   API → { type: "grants", grants }       the user changed what mates may use (screen, chrome, internet)
 *   app → { type: "ping" }  API → { type: "pong" }   every 25 s; lastSeenAt is written once a minute
 *   app → { type: "active" }               the person is using this PC; about once a minute while they
 *                                          are, and activeAt is written at most once a minute
 *   API → { type: "notify", id, title, body, data }  a notice for the person (pc-notify.ts); data is
 *                                          what a tap opens, the same as the phone's push
 *   app → { type: "notified", id }         the PC got that notice
 *   API → { type: "error", code, message } then closes: 4401 bad sign-in, 4409 the id is another
 *                                          account's (the app makes a new id), 4400 a bad hello
 *
 * Device secret: a hello with a Clerk token gets a new random secret in `ready` (the old one stops
 * working); pc_devices keeps only its SHA-256. The app keeps it, encrypted, and later says hello with
 * `deviceSecret` instead of a token, so it links again with no page open (closed to the tray, started
 * at login). A wrong or revoked secret is refused (4401) and the app goes back to asking its page for
 * a token. Signing out revokes it (DELETE /v1/pc/:id/secret), which also ends a live link (4401).
 *
 * Catch-up: once linked, a PC with notifications on is sent again the notices of the last 15 minutes
 * (sent rows of the proactive outbox, results and unprompted ones, each with the row's id) that it
 * hasn't said `notified` for. Acks live in this process's memory (PcRegistry.acks), so after a
 * restart one recent notice may come again; the app drops ids it has already shown. Notices sent
 * straight through pushToUser with no outbox row (approvals, friends…) aren't sent again.
 *
 * A PC's id is made by the app and kept; it can only ever belong to the account that first linked it.
 * A second hello for the same PC replaces the first socket (4000), failing the calls waiting on it.
 *
 * The registry lives in this process's memory, which assumes ONE API replica (Railway replicas = 1).
 * The Trigger worker can't hold sockets; it reaches a PC through POST /internal/pc/:id/call (pc-call.ts)
 * and sends notices through POST /internal/pc/notify (pc-notify.ts).
 */

let hosting = false;
/** Called by the API's server (index.ts): this process holds the PC links. The worker never does. */
export function hostPcLinks() {
  hosting = true;
}
/** Whether this process holds the PC links, so a PC not linked here isn't linked anywhere. */
export const hostsPcLinks = () => hosting;

export const pcRegistry = new PcRegistry({
  log: (entry) => void logActivity(entry).catch((error) => console.warn("pc_activity_failed", { message: error instanceof Error ? error.message : String(error) })),
});

/** Asks the user's linked PC to do something; rejects with a PcError (PC_OFFLINE, NOT_YOURS, PC_PAUSED, PC_TIMEOUT, or the PC's own code). */
export function callDevice(userId: string, deviceId: string, method: string, params: unknown, timeoutMs?: number) {
  return pcRegistry.call(userId, deviceId, method, params, clampTimeout(timeoutMs));
}

/** Pause or resume from the phone or the app: kept by the registry and told to the PC if it's linked. */
export function notifyPaused(deviceId: string, paused: boolean) {
  pcRegistry.setPaused(deviceId, paused);
  pcRegistry.send(deviceId, { type: "paused", paused });
}

/**
 * Signing out on a PC: its device secret stops working, and a live link ends (4401), so the app
 * needs a sign-in again. False when the PC isn't the user's.
 */
export async function revokePcSecret(userId: string, deviceId: string) {
  if (!(await revokeDeviceSecret(userId, deviceId))) return false;
  if (pcRegistry.online(deviceId, userId)) pcRegistry.close(deviceId, 4401, { type: "error", code: "UNAUTHORIZED", message: "This PC was signed out." });
  return true;
}

/** Changed grants from the phone or the app, told to the PC if it's linked: it refuses screen calls without `screen`. */
export function notifyGrants(deviceId: string, grants: Record<string, unknown>) {
  pcRegistry.send(deviceId, { type: "grants", grants: Object.fromEntries(Object.entries(grants).filter((entry): entry is [string, boolean] => typeof entry[1] === "boolean")) });
}

const warn = (event: string) => (error: unknown) => console.warn(event, { message: error instanceof Error ? error.message : String(error) });

export function pcLink(): WSEvents {
  let userId: string | null = null;
  let deviceId: string | null = null;
  let socket: LinkSocket | null = null;
  let greeting = false;
  let closed = false;
  let seenAt = Date.now();
  let activeWrittenAt = 0;
  let hello: ReturnType<typeof setTimeout> | undefined;

  const reply = (ws: WSContext, frame: ServerFrame) => {
    try {
      ws.send(JSON.stringify(frame));
    } catch {
      // The app has gone.
    }
  };

  const refuse = (ws: WSContext, code: number, error: string, message: string) => {
    reply(ws, { type: "error", code: error, message });
    try {
      ws.close(code, error);
    } catch {
      // Already closed.
    }
  };

  async function greet(ws: WSContext, frame: Extract<NonNullable<ReturnType<typeof parseAppFrame>>, { type: "hello" }>) {
    if (greeting || userId) return;
    greeting = true;
    const identity = await helloIdentity(frame, {
      verifyToken: async (token) => (await verifyClerkToken(token, { secretKey: getEnv().CLERK_SECRET_KEY })).sub || null,
      secretOf,
    });
    const unauthorized = () => refuse(ws, 4401, "UNAUTHORIZED", "Your session ended. Sign in again.");
    if (!identity) return unauthorized();
    const who = identity.userId;
    clearTimeout(hello);
    // A token hello gets a new secret (the old one stops working); a secret hello keeps its own.
    const secret = identity.viaSecret ? null : newDeviceSecret();
    let row: Awaited<ReturnType<typeof upsertDevice>>;
    try {
      row = await upsertDevice(who, frame.device, frame.paused, {
        timezone: frame.timezone,
        notify: frame.notifications,
        ...(secret ? { secretHash: hashSecret(secret) } : { requireSecretHash: hashSecret(frame.deviceSecret!) }),
      });
    } catch (error) {
      warn("pc_link_upsert_failed")(error);
      return refuse(ws, 1011, "UNAVAILABLE", "Couldn't link this PC. Try again.");
    }
    // With a secret, no row means it was revoked meanwhile; that PC is the owner's, never another's.
    if (!row) return identity.viaSecret ? unauthorized() : refuse(ws, 4409, "NOT_YOURS", "This PC is linked to another account.");
    if (closed) return;
    userId = who;
    deviceId = frame.device.id;
    socket = { send: (data) => ws.send(data), close: (code, reason) => ws.close(code, reason) };
    seenAt = Date.now();
    pcRegistry.attach(deviceId, userId, socket, row.paused, { notify: frame.notifications, activeAt: row.activeAt?.getTime() ?? 0 });
    const grants = Object.fromEntries(Object.entries(row.grants ?? {}).filter((entry): entry is [string, boolean] => typeof entry[1] === "boolean"));
    reply(ws, { type: "ready", grants, paused: row.paused, ...(secret ? { deviceSecret: secret } : {}) });
    if (frame.notifications) void catchUp(ws, userId, deviceId).catch(warn("pc_link_catch_up_failed"));
  }

  /** Sends again the last 15 minutes' notices this PC hasn't acknowledged. */
  async function catchUp(ws: WSContext, user: string, device: string) {
    const now = Date.now();
    const rows = await recentSentNotices(user, new Date(now - PC_REPLAY_MS));
    if (closed) return;
    for (const notice of replayable(rows, (id) => pcRegistry.acks.has(device, id, now), now)) {
      reply(ws, { type: "notify", id: notice.id, ...noticeText(notice) });
    }
  }

  return {
    onOpen(_event, ws) {
      hello = setTimeout(() => refuse(ws, 4408, "HELLO_TIMEOUT", "Say who you are first."), PC_HELLO_MS);
    },
    async onMessage(event, ws) {
      if (closed) return;
      const frame = parseAppFrame(event.data);
      if (!frame) {
        if (!userId) refuse(ws, 4400, "BAD_FRAME", "That wasn't a hello.");
        return;
      }
      if (frame.type === "hello") return greet(ws, frame);
      if (!userId || !deviceId || !socket) return;
      if (frame.type === "result") pcRegistry.settle(deviceId, socket, frame);
      else if (frame.type === "state") {
        pcRegistry.setPaused(deviceId, frame.paused);
        void setDevicePaused(userId, deviceId, frame.paused).catch(warn("pc_link_paused_failed"));
      } else if (frame.type === "ping") {
        reply(ws, { type: "pong" });
        const now = Date.now();
        if (seenDue(seenAt, now)) {
          seenAt = now;
          void touchDevice(userId, deviceId).catch(warn("pc_link_seen_failed"));
        }
      } else if (frame.type === "notified") {
        pcRegistry.acks.ack(deviceId, frame.id, Date.now());
      } else if (frame.type === "active") {
        const now = Date.now();
        pcRegistry.markActive(deviceId, now);
        if (now - activeWrittenAt >= PC_ACTIVE_EVERY_MS) {
          activeWrittenAt = now;
          void setDeviceActive(userId, deviceId, new Date(now)).catch(warn("pc_link_active_failed"));
        }
      }
    },
    onClose() {
      closed = true;
      clearTimeout(hello);
      if (deviceId && socket) {
        pcRegistry.detach(deviceId, socket);
        if (userId) void touchDevice(userId, deviceId).catch(warn("pc_link_seen_failed"));
      }
    },
  };
}
