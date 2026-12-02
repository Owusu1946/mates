import { verifyToken as verifyClerkToken } from "@clerk/backend";
import type { WSContext, WSEvents } from "hono/ws";
import { getEnv } from "./env.js";
import { listMatesAndGroups } from "./mates.js";
import { keytermsFor, transcriptionConfigured } from "./transcription.js";
import { joinFinals, LIVE_HELLO_MS, LIVE_MAX_MS, liveEvent, liveListenUrl } from "./transcribe-live.logic.js";
import { assertUsage } from "./usage/gate.js";
import { perMinute } from "./usage/prices.js";
import { recordUsage } from "./usage/record.js";

/**
 * Live dictation (GET /v1/transcribe/live, a WebSocket): the app streams what you say and gets
 * your words back as they're heard, through Deepgram Nova-3's live endpoint, which only this server
 * can reach (its key never leaves it). A browser can't send an auth header on a WebSocket, so the
 * first message says who you are:
 *
 *   app → { type: "start", token }        then audio (WebM/Opus chunks), then { type: "stop" }
 *   API → { type: "ready" }                once Deepgram listens
 *         { type: "words", text, final }   a guess for the phrase being spoken, then the settled phrase
 *         { type: "pause" }                you stopped talking for a moment
 *         { type: "done", text }           everything settled, when it ends
 *         { type: "error", message }
 *
 * A session ends by itself after five minutes, and is metered by the time audio streamed.
 */

type Reply = { type: "ready" } | { type: "words"; text: string; final: boolean } | { type: "pause" } | { type: "done"; text: string } | { type: "error"; message: string };

async function bytesOf(data: unknown): Promise<ArrayBuffer | null> {
  if (data instanceof ArrayBuffer) return data;
  if (ArrayBuffer.isView(data)) return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
  if (data instanceof Blob) return data.arrayBuffer();
  return null;
}

export function liveTranscription(): WSEvents {
  let userId: string | null = null;
  let deepgram: WebSocket | null = null;
  const waiting: ArrayBuffer[] = [];
  const finals: string[] = [];
  let firstAudio = 0;
  let lastAudio = 0;
  let ended = false;
  let starting = false;
  let hello: ReturnType<typeof setTimeout> | undefined;
  let cap: ReturnType<typeof setTimeout> | undefined;
  let flushWait: ReturnType<typeof setTimeout> | undefined;

  const reply = (ws: WSContext, message: Reply) => {
    try {
      ws.send(JSON.stringify(message));
    } catch {
      // The app has gone.
    }
  };

  const meter = () => {
    if (!userId || !firstAudio) return;
    const seconds = Math.max(1, Math.round((lastAudio - firstAudio) / 1000));
    void recordUsage({ userId, source: "transcribe", provider: "deepgram", seconds, costMicros: perMinute("TRANSCRIBE_MINUTE", seconds), estimated: true });
    firstAudio = 0;
  };

  /** Everything settled goes back once, then both ends close. */
  const finish = (ws: WSContext) => {
    if (ended) return;
    ended = true;
    clearTimeout(cap);
    clearTimeout(flushWait);
    meter();
    reply(ws, { type: "done", text: joinFinals(finals) });
    try {
      deepgram?.close();
    } catch {
      // Already closed.
    }
    ws.close(1000);
  };

  /** Asks Deepgram for its last words; if it doesn't answer soon, ends with what there is. */
  const stop = (ws: WSContext) => {
    if (ended) return;
    if (deepgram?.readyState === WebSocket.OPEN) {
      deepgram.send(JSON.stringify({ type: "CloseStream" }));
      flushWait = setTimeout(() => finish(ws), 3_000);
    } else finish(ws);
  };

  const fail = (ws: WSContext, message: string) => {
    if (ended) return;
    reply(ws, { type: "error", message });
    finish(ws);
  };

  async function start(ws: WSContext, token: unknown) {
    if (starting || userId) return;
    starting = true;
    if (!transcriptionConfigured()) return fail(ws, "Voice typing isn’t set up on this server yet.");
    try {
      userId = (await verifyClerkToken(String(token ?? ""), { secretKey: getEnv().CLERK_SECRET_KEY })).sub;
    } catch {
      return fail(ws, "Your session ended. Sign in again to use your voice.");
    }
    clearTimeout(hello);
    try {
      await assertUsage(userId, "transcribe");
    } catch {
      return fail(ws, "You’ve used this week’s allowance.");
    }
    const names = await listMatesAndGroups(userId).then((list) => list.mates.map((mate) => mate.name), () => [] as string[]);
    if (ended) return;
    const socket = new WebSocket(liveListenUrl(keytermsFor(names)), ["token", process.env.DEEPGRAM_API_KEY!]);
    socket.binaryType = "arraybuffer";
    deepgram = socket;
    socket.onopen = () => {
      for (const chunk of waiting.splice(0)) socket.send(chunk);
      reply(ws, { type: "ready" });
    };
    socket.onmessage = (message) => {
      const event = liveEvent(typeof message.data === "string" ? message.data : new TextDecoder().decode(message.data as ArrayBuffer));
      if (event?.kind === "words") {
        if (event.final && event.text) finals.push(event.text);
        reply(ws, { type: "words", text: event.text, final: event.final });
      } else if (event?.kind === "utteranceEnd") reply(ws, { type: "pause" });
    };
    socket.onerror = () => fail(ws, "Voice typing stopped. Try again.");
    socket.onclose = () => finish(ws);
    cap = setTimeout(() => stop(ws), LIVE_MAX_MS);
  }

  return {
    onOpen(_event, ws) {
      hello = setTimeout(() => fail(ws, "Say who you are first."), LIVE_HELLO_MS);
    },
    async onMessage(event, ws) {
      if (ended) return;
      if (typeof event.data === "string") {
        let message: { type?: unknown; token?: unknown };
        try {
          message = JSON.parse(event.data) as typeof message;
        } catch {
          return;
        }
        if (message.type === "start") await start(ws, message.token);
        else if (message.type === "stop") stop(ws);
        return;
      }
      if (!userId) return;
      const chunk = await bytesOf(event.data);
      if (!chunk?.byteLength) return;
      lastAudio = Date.now();
      if (!firstAudio) firstAudio = lastAudio;
      if (deepgram?.readyState === WebSocket.OPEN) deepgram.send(chunk);
      else if (waiting.length < 200) waiting.push(chunk);
    },
    onClose() {
      clearTimeout(hello);
      clearTimeout(cap);
      clearTimeout(flushWait);
      ended = true;
      meter();
      try {
        deepgram?.close();
      } catch {
        // Already closed.
      }
    },
  };
}
