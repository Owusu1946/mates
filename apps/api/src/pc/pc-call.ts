import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { callDevice, pcRegistry } from "./pc-link.js";
import { clampTimeout, PcError } from "./pc-link.logic.js";

/**
 * Reaching a user's PC from anywhere: the API holds the PC's socket (pc-link.ts), but the Trigger
 * worker, where the computer agent runs, can't. So a caller in the API process calls the PC
 * directly, and anyone else (the worker) asks the API over POST /internal/pc/:deviceId/call,
 * authenticated by the shared PC_LINK_SECRET in x-mates-internal.
 */

export const pcCallSchema = z.object({
  userId: z.string().min(1).max(200),
  method: z.string().min(1).max(60),
  params: z.unknown().optional(),
  timeoutMs: z.number().int().positive().optional(),
});

/** The internal header against PC_LINK_SECRET, timing-safe; with no secret set, nobody gets in. */
export function internalAuthorized(header: string | undefined, secret = process.env.PC_LINK_SECRET) {
  if (!secret || !header) return false;
  const a = Buffer.from(header);
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** The API's own address, for the worker's calls into it. */
export const publicUrl = () => (process.env.API_PUBLIC_URL ?? "https://mates-production.up.railway.app").replace(/\/$/, "");

/** The internal route's answer. */
export type PcCallReply = { ok: true; result: unknown } | { ok: false; code: string; message: string };

/** Calls the user's PC, here when it's linked to this process, else through the API. Rejects with a PcError. */
export async function callPc(userId: string, deviceId: string, method: string, params: unknown, timeoutMs?: number): Promise<unknown> {
  if (pcRegistry.online(deviceId)) return callDevice(userId, deviceId, method, params, timeoutMs);
  const secret = process.env.PC_LINK_SECRET;
  if (!secret) throw new PcError("PC_OFFLINE", "PC_LINK_SECRET isn't set, so the PC can't be reached from here.");
  const deadline = clampTimeout(timeoutMs);
  let response: Response;
  try {
    response = await fetch(`${publicUrl()}/internal/pc/${encodeURIComponent(deviceId)}/call`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-mates-internal": secret },
      body: JSON.stringify({ userId, method, params: params ?? null, timeoutMs: deadline }),
      signal: AbortSignal.timeout(deadline + 5_000),
    });
  } catch {
    throw new PcError("PC_OFFLINE", "The API couldn't be reached.");
  }
  const reply = (await response.json().catch(() => null)) as PcCallReply | null;
  if (reply?.ok === true) return reply.result;
  if (reply && reply.ok === false) throw new PcError(reply.code, reply.message);
  throw new PcError("PC_FAILED", `The API answered ${response.status}.`);
}
