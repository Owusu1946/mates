import { createHmac, timingSafeEqual } from "node:crypto";
import { saveAttachment } from "../attachments.js";
import { voicesFor } from "../calls.js";

/**
 * Voice notes back: when someone texts a mate a voice note, the answer comes back as one, in the
 * mate's own call voice (calls.ts voicesFor), as an iMessage voice bubble (Linq's voice memo,
 * D/guides/messaging/voice-memos: a public HTTPS URL, MP3 accepted, up to 10 MB).
 * Speech is Inworld TTS-2, the voice agent's, called directly (docs.inworld.ai, Synthesize speech:
 * POST /tts/v1/voice, Basic auth, up to 2,000 characters, base64 `audioContent`).
 */

export const voiceConfigured = () => !!process.env.INWORLD_API_KEY;
/** Longer answers go as texts: a long voice note is worse than reading. */
export const VOICE_CHARS = 1_200;
const LINK_FOR_MS = 24 * 60 * 60_000;

export async function speak(text: string, mateId: string): Promise<Buffer | null> {
  const response = await fetch("https://api.inworld.ai/tts/v1/voice", {
    method: "POST",
    signal: AbortSignal.timeout(30_000),
    headers: { authorization: `Basic ${process.env.INWORLD_API_KEY}`, "content-type": "application/json" },
    body: JSON.stringify({ text: text.slice(0, 2_000), voiceId: voicesFor([mateId]).get(mateId), modelId: "inworld-tts-2", audioConfig: { audioEncoding: "MP3", bitRate: 64_000 } }),
  }).catch(() => null);
  if (!response?.ok) {
    console.warn("text_voice_failed", { status: response?.status });
    return null;
  }
  const body = (await response.json().catch(() => ({}))) as { audioContent?: string };
  return body.audioContent ? Buffer.from(body.audioContent, "base64") : null;
}

const signature = (userId: string, id: string, expires: number) =>
  createHmac("sha256", `voice:${process.env.LINQ_WEBHOOK_SECRET ?? ""}`).update(`${userId}:${id}:${expires}`).digest("base64url");

/** Speaks the answer and keeps it as an attachment, at a signed URL Linq can fetch for a day. */
export async function voiceNoteUrl(userId: string, mateId: string, text: string, publicUrl: string, now = Date.now()) {
  const bytes = await speak(text, mateId);
  if (!bytes) return null;
  const saved = await saveAttachment(userId, { name: "voice-note.mp3", contentType: "audio/mpeg", bytes });
  const expires = now + LINK_FOR_MS;
  return `${publicUrl}/v1/texting/voice/${saved.id}.mp3?u=${encodeURIComponent(userId)}&e=${expires}&s=${signature(userId, saved.id, expires)}`;
}

export function voiceNoteAllowed(userId: string, id: string, expires: number, given: string, now = Date.now()) {
  if (!process.env.LINQ_WEBHOOK_SECRET || !Number.isFinite(expires) || expires < now) return false;
  const expected = Buffer.from(signature(userId, id, expires));
  const actual = Buffer.from(given);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
