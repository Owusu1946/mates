const LIVE_ENDPOINT = "wss://api.deepgram.com/v1/listen";

export const LIVE_MAX_MS = 5 * 60_000;
export const LIVE_HELLO_MS = 5_000;

export function liveListenUrl(keyterms: string[]): string {
  const params = new URLSearchParams({
    model: "nova-3",
    language: "en",
    smart_format: "true",
    punctuate: "true",
    interim_results: "true",
    endpointing: "300",
    utterance_end_ms: "1000",
    vad_events: "true",
  });
  for (const term of keyterms) params.append("keyterm", term);
  return `${LIVE_ENDPOINT}?${params.toString()}`;
}

export type LiveEvent = { kind: "words"; text: string; final: boolean } | { kind: "utteranceEnd" } | null;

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

export const joinFinals = (finals: readonly string[]) => finals.filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
