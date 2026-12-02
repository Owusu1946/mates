import { describe, expect, it } from "vitest";
import { joinFinals, liveEvent, liveListenUrl } from "./transcribe-live.logic.js";

describe("live dictation", () => {
  it("asks Deepgram for Nova-3 words as they're heard, with the key terms", () => {
    const url = new URL(liveListenUrl(["Kofi", "East Legon"]));
    expect(url.protocol).toBe("wss:");
    expect(url.searchParams.get("model")).toBe("nova-3");
    expect(url.searchParams.get("interim_results")).toBe("true");
    expect(url.searchParams.getAll("keyterm")).toEqual(["Kofi", "East Legon"]);
  });

  it("reads Deepgram's messages: guesses, settled words, the end of a phrase, nothing else", () => {
    expect(liveEvent(JSON.stringify({ type: "Results", is_final: false, channel: { alternatives: [{ transcript: "book a " }] } }))).toEqual({ kind: "words", text: "book a", final: false });
    expect(liveEvent({ type: "Results", is_final: true, channel: { alternatives: [{ transcript: "Book a table." }] } })).toEqual({ kind: "words", text: "Book a table.", final: true });
    expect(liveEvent({ type: "UtteranceEnd" })).toEqual({ kind: "utteranceEnd" });
    expect(liveEvent({ type: "Metadata" })).toBeNull();
    expect(liveEvent("not json")).toBeNull();
  });

  it("joins settled phrases in order", () => {
    expect(joinFinals(["Book a table", "", "for two at 8."])).toBe("Book a table for two at 8.");
  });
});
