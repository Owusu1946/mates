import { describe, expect, it } from "vitest";
import { answeringMate, linkCodeOf, lineStateOf, mayText, newLinkCode, normalizeHandle, nudgeFor, nudgeText, takeTapback, optOutOf, plainText, smsLink, STICKY_MS, tapbackFor, toBubbles } from "./texting.logic.js";

describe("texting rules", () => {
  it("keeps one form of each handle", () => {
    expect(normalizeHandle(" +1 (628) 282-2212 ")).toBe("+16282822212");
    expect(normalizeHandle("16282822212")).toBe("+16282822212");
    expect(normalizeHandle("Kenneth@iCloud.com")).toBe("kenneth@icloud.com");
  });

  it("knows Linq's opt-out keywords exactly, and a stop said in words", () => {
    for (const keyword of ["STOP", "UNSUBSCRIBE", "OPTOUT", "CANCEL", "END", "QUIT", " STOP "]) expect(optOutOf(keyword)).toBe("keyword");
    for (const optOut of ["OPT OUT", "opt out", "Opt-Out", "optout "]) expect(optOutOf(optOut)).toBe(optOut.trim().toUpperCase() === "OPTOUT" ? "keyword" : "keyword");
    // Case-sensitive: "stop" alone isn't a Linq keyword, and "stop the timer" isn't a request at all.
    expect(optOutOf("stop")).toBeNull();
    expect(optOutOf("Cancel my 3pm meeting")).toBeNull();
    expect(optOutOf("stop the timer")).toBeNull();
    for (const words of ["please stop texting me", "Don't message me again", "no more texts to me please", "unsubscribe me", "leave me alone"]) expect(optOutOf(words)).toBe("intent");
  });

  it("reads a link code, and makes six-digit ones", () => {
    expect(linkCodeOf("LINK 482913")).toBe("482913");
    expect(linkCodeOf("  link 482913 ")).toBe("482913");
    expect(linkCodeOf("LINK 4829")).toBeNull();
    expect(linkCodeOf("please LINK 482913")).toBeNull();
    expect(newLinkCode(() => 0)).toBe("100000");
    expect(newLinkCode(() => 0.999999)).toMatch(/^\d{6}$/);
    expect(smsLink("+16282822212", "482913")).toBe("sms:+16282822212&body=LINK%20482913");
  });

  it("answers a short thanks or ok with a tapback, like a person would", () => {
    expect(tapbackFor("Thanks!")).toBe("love");
    expect(tapbackFor("thank you so much")).toBe("love");
    expect(tapbackFor("ok")).toBe("like");
    expect(tapbackFor("Sounds good.")).toBe("like");
    expect(tapbackFor("👍")).toBe("like");
    expect(tapbackFor("hahaha")).toBe("laugh");
    expect(tapbackFor("ok, now book it for Friday")).toBeNull();
    expect(tapbackFor("what time is it in Malé?")).toBeNull();
  });

  it("turns Markdown into plain text a person would send", () => {
    expect(plainText("## Flights\n**Emirates** from *$820*\n- [Book](https://emirates.com)\n- `EK 787`")).toBe("Flights\nEmirates from $820\n• Book: https://emirates.com\n• EK 787");
    expect(plainText("| Airline | Price |\n|---|---|\n| Emirates | $820 |")).toContain("Emirates   $820");
  });

  it("keeps short answers whole and splits long ones into at most two texts", () => {
    expect(toBubbles("Sure, done.")).toEqual(["Sure, done."]);
    const long = Array.from({ length: 8 }, (_, i) => `Paragraph ${i} ${"word ".repeat(60)}`).join("\n\n");
    const bubbles = toBubbles(long);
    expect(bubbles.length).toBe(2);
    expect(bubbles.join("\n\n")).toBe(plainText(long));
    expect(toBubbles("")).toEqual([]);
  });

  it("answers with the mate you named, then stays with them for a while, then back to the lead", () => {
    const lead = { id: "lead" }, ama = { id: "ama" };
    const now = Date.now();
    expect(answeringMate(ama, [lead, ama], lead, { mateId: null, at: null }, now)).toBe(ama);
    expect(answeringMate(null, [lead, ama], lead, { mateId: "ama", at: new Date(now - 60_000) }, now)).toBe(ama);
    expect(answeringMate(null, [lead, ama], lead, { mateId: "ama", at: new Date(now - STICKY_MS - 1) }, now)).toBe(lead);
    expect(answeringMate(null, [lead], lead, { mateId: "gone", at: new Date(now) }, now)).toBe(lead);
  });

  it("follows Linq's health rules: never opted-out, pause critical or limited, hold proactive on warnings", () => {
    expect(mayText("HEALTHY", "WATCH", "proactive")).toBe(true);
    expect(mayText("OPTED_OUT", "HEALTHY", "reply")).toBe(false);
    expect(mayText("CRITICAL", "HEALTHY", "reply")).toBe(false);
    expect(mayText("HEALTHY", "DELIVERY_LIMITED", "reply")).toBe(false);
    expect(mayText("AT_RISK", "HEALTHY", "reply")).toBe(true);
    expect(mayText("AT_RISK", "HEALTHY", "proactive")).toBe(false);
    expect(mayText("HEALTHY", "NEEDS_ATTENTION", "proactive")).toBe(false);
    expect(mayText(null, null, "reply")).toBe(true);
  });

  it("reads a line's new state, falling back to its reputation when the state is missing", () => {
    expect(lineStateOf({ new_state: "WATCH", new_reputation: "HEALTHY" })).toBe("WATCH");
    expect(lineStateOf({ new_reputation: "CRITICAL" })).toBe("CRITICAL");
    expect(lineStateOf({})).toBeNull();
  });
});

describe("texting first", () => {
  const day = 24 * 60 * 60_000;
  const now = Date.now();
  it("backs off when someone stops replying, as Linq asks: a day, a few days, a last one, then nothing", () => {
    expect(nudgeFor(0, null, now)).toBe("send");
    expect(nudgeFor(1, new Date(now - day / 2), now)).toBe("hold");
    expect(nudgeFor(1, new Date(now - day), now)).toBe("send");
    expect(nudgeFor(2, new Date(now - 2 * day), now)).toBe("hold");
    expect(nudgeFor(2, new Date(now - 3 * day), now)).toBe("send");
    expect(nudgeFor(3, new Date(now - 3 * day), now)).toBe("last");
    expect(nudgeFor(4, new Date(now - 30 * day), now)).toBe("hold");
  });

  it("writes a notice as one text, with a link only when it needs you", () => {
    expect(nudgeText([{ title: "Flights", body: "Found a **cheaper** fare to Accra." }], { prefix: "", link: null })).toBe("Found a cheaper fare to Accra.");
    expect(nudgeText([{ title: "A task still needs you", body: "Approve the booking." }], { prefix: "Ama: ", link: "https://x/open" })).toBe("Ama: Approve the booking.\n\nOpen it in Mates:\nhttps://x/open");
    expect(nudgeText([{ title: "Flights", body: "Done." }, { title: "Inbox", body: "2 new." }], { prefix: "", link: null })).toBe("2 updates:\n• Flights: Done.\n• Inbox: 2 new.");
  });
});

describe("reacting", () => {
  it("reads the mate's tapback tag as the answer streams, and leaves other text alone", () => {
    expect(takeTapback("")).toEqual({ state: "wait" });
    expect(takeTapback("[rea")).toEqual({ state: "wait" });
    expect(takeTapback(" [react:lo")).toEqual({ state: "wait" });
    expect(takeTapback("[react:love] Congrats!")).toEqual({ state: "done", reaction: "love", text: "Congrats!" });
    expect(takeTapback("[react:question]\nNot sure yet.")).toEqual({ state: "done", reaction: "question", text: "Not sure yet." });
    expect(takeTapback("[react:hug] hi")).toEqual({ state: "done", reaction: null, text: "[react:hug] hi" });
    expect(takeTapback("Sure, booked.")).toEqual({ state: "done", reaction: null, text: "Sure, booked." });
    expect(takeTapback("[1] first source")).toEqual({ state: "done", reaction: null, text: "[1] first source" });
  });
});
