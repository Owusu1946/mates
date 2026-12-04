import { describe, expect, it, vi } from "vitest";

vi.mock("../db/client.js", () => ({ getDb: () => { throw new Error("no database in tests"); } }));
const { openChatLink, replyTexts } = await import("./texting.js");

const answer = (text: string, card?: Record<string, unknown>) => [
  { type: "text", text },
  ...(card ? [{ type: "tool-call", toolName: "cooper_workflow", result: card }] : []),
];

describe("texted replies", () => {
  it("sends the answer as plain texts, with the mate's name when it isn't your lead", () => {
    expect(replyTexts({ status: "completed", content: answer("**Done.** Booked for *Friday*.") }, "mate_1", "")).toEqual(["Done. Booked for Friday."]);
    expect(replyTexts({ status: "completed", content: answer("On it.") }, "mate_2", "Ama: ")).toEqual(["Ama: On it."]);
  });

  it("points to the app for what has to be done there, never approving by text", () => {
    const texts = replyTexts({ status: "waiting", content: answer("I’d like to send this email.", { kind: "approval", phase: "waiting", label: "Approve sending the email" }) }, "mate_1", "");
    expect(texts).toEqual([`I’d like to send this email.

Approve sending the email. Open it in Mates:
${openChatLink("mate_1")}`]);
    expect(openChatLink("mate_1")).toMatch(/\/v1\/texting\/open\?chat=mate_1$/);
  });

  it("says so when it couldn't finish, and stays quiet when it was stopped", () => {
    expect(replyTexts({ status: "failed", content: [] }, "mate_1", "")).toEqual(["Sorry, I couldn’t finish that. Try again in a moment?"]);
    expect(replyTexts({ status: "cancelled", content: answer("half an answer") }, "mate_1", "")).toEqual([]);
  });
});
