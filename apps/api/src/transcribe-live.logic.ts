/**
 * Live dictation's rules (transcribe-live.ts): Deepgram's streaming endpoint, what its messages
 * mean, and how the words add up. Words arrive as they're heard: a guess for the phrase being
 * spoken (interim), replaced until Deepgram settles it (final); settled phrases join up in order.
 */

const LIVE_ENDPOINT = "wss://api.deepgram.com/v1/listen";

/** A session ends by itself after this long, so a mic left open doesn't run up usage. */
export const LIVE_MAX_MS = 5 * 60_000;
/** The client says who it is this soon after connecting, or the connection closes. */
export const LIVE_HELLO_MS = 5_000;

/** Nova-3 live: the same model, language, formatting and key terms as a clip, plus words as they're heard. */
export function liveListenUrl(keyterms: string[]): string {
  const params = new URLSearchParams({
    model: "nova-3",
    language: "en",
    smart_format: "true",
    punctuate: "true",
    interim_results: "true",
    // Pauses this long end a phrase, so words settle quickly as you talk.
    endpointing: "300",
    utterance_end_ms: "1000",
    vad_events: "true",
  });
  for (const term of keyterms) params.append("keyterm", term);
  return `${LIVE_ENDPOINT}?${params.toString()}`;
}

export type LiveEvent = { kind: "words"; text: string; final: boolean } | { kind: "utteranceEnd" } | null;

/** What one Deepgram message means for the person speaking; null for anything else. */
export function liveEvent(raw: unknown): LiveEvent {
  let body: unknown = raw;
  if (typeof raw === "string") {
    try {
      body = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  const message = body as { type?: unknown; is_final?: unknown; channel?: { alternatives?: { transcript?: unknown }[] } };
  if (message?.type === "UtteranceEnd") return { kind: "utteranceEnd" };
  if (message?.type !== "Results") return null;
  const text = message.channel?.alternatives?.[0]?.transcript;
  if (typeof text !== "string") return null;
  return { kind: "words", text: text.trim(), final: message.is_final === true };
}

/** Settled phrases joined in order into what was said. */
export const joinFinals = (finals: readonly string[]) => finals.filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
