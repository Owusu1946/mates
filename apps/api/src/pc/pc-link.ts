import { verifyToken as verifyClerkToken } from "@clerk/backend";
import type { WSContext, WSEvents } from "hono/ws";
import { getEnv } from "../env.js";
import { logActivity, recentSentNotices, revokeDeviceSecret, secretOf, setDeviceActive, setDeviceCodeRepos, setDevicePaused, touchDevice, upsertDevice } from "./pc-devices.js";
import { reportFromDevice } from "../code-device.js";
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


let hosting = false;
export function hostPcLinks() {
  hosting = true;
}
export const hostsPcLinks = () => hosting;

export const pcRegistry = new PcRegistry({
  log: (entry) => void logActivity(entry).catch((error) => console.warn("pc_activity_failed", { message: error instanceof Error ? error.message : String(error) })),
});

export function callDevice(userId: string, deviceId: string, method: string, params: unknown, timeoutMs?: number) {
  return pcRegistry.call(userId, deviceId, method, params, clampTimeout(timeoutMs));
}

export function notifyPaused(deviceId: string, paused: boolean) {
  pcRegistry.setPaused(deviceId, paused);
  pcRegistry.send(deviceId, { type: "paused", paused });
}

export async function revokePcSecret(userId: string, deviceId: string) {
  if (!(await revokeDeviceSecret(userId, deviceId))) return false;
  if (pcRegistry.online(deviceId, userId)) pcRegistry.close(deviceId, 4401, { type: "error", code: "UNAUTHORIZED", message: "This PC was signed out." });
  return true;
}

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
    }
  };

  const refuse = (ws: WSContext, code: number, error: string, message: string) => {
    reply(ws, { type: "error", code: error, message });
    try {
      ws.close(code, error);
    } catch {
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
    const secret = identity.viaSecret ? null : newDeviceSecret();
    let row: Awaited<ReturnType<typeof upsertDevice>>;
    try {
      row = await upsertDevice(who, frame.device, frame.paused, {
        timezone: frame.timezone,
        notify: frame.notifications,
        codeRepos: frame.codeRepos,
        ...(secret ? { secretHash: hashSecret(secret) } : { requireSecretHash: hashSecret(frame.deviceSecret!) }),
      });
    } catch (error) {
      warn("pc_link_upsert_failed")(error);
      return refuse(ws, 1011, "UNAVAILABLE", "Couldn't link this PC. Try again.");
    }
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
      } else if (frame.type === "repos") {
        void setDeviceCodeRepos(userId, deviceId, frame.codeRepos).catch(warn("pc_link_repos_failed"));
      } else if (frame.type === "code") {
        void reportFromDevice(userId, deviceId, frame).catch(warn("pc_link_code_report_failed"));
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
