import { describe, expect, it } from "vitest";
import { buildMemoryExtractionMessages } from "./memory-extraction.js";

describe("memory extraction request evidence", () => {
  it("preserves exact memory IDs, categories, and scopes in structured evidence", () => {
    const existing = [
      { id: "shared-1", text: "Lives in Accra", category: "location", mateId: null },
      { id: "own-1", text: "Savings goal", category: "goals", mateId: "esi" },
    ];
    const before = JSON.stringify(existing);
    const messages = buildMemoryExtractionMessages({ existing, userText: "I moved to Tema", assistantText: "Understood", speaker: { name: "Esi", role: "Finance mate" } });
    expect(messages.map((m) => m.role)).toEqual(["system", "user"]);
    expect(JSON.parse(messages[1].content)).toEqual({
      speaker: { name: "Esi", role: "Finance mate" },
      existingMemories: [
        { id: "shared-1", text: "Lives in Accra", category: "location", scope: "shared" },
        { id: "own-1", text: "Savings goal", category: "goals", scope: "mine" },
      ],
      latestExchange: { user: "I moved to Tema", assistant: "Understood" },
    });
    expect(JSON.stringify(existing)).toBe(before);
  });

  it("keeps speaker and exchange text out of the stable instruction message", () => {
    const first = buildMemoryExtractionMessages({ existing: [], userText: "First exchange", assistantText: "First answer" });
    const second = buildMemoryExtractionMessages({ existing: [], userText: "Second exchange", assistantText: "Second answer", speaker: { name: "User-defined mate", role: "User-defined role" } });
    expect(first[0]).toEqual(second[0]);
    expect(JSON.parse(first[1].content).speaker).toBeNull();
    expect(first[1]).not.toEqual(second[1]);
  });

  it("retains the previous user and assistant clipping limits", () => {
    const messages = buildMemoryExtractionMessages({ existing: [], userText: "u".repeat(7000), assistantText: "a".repeat(4000) });
    const { latestExchange } = JSON.parse(messages[1].content);
    expect(latestExchange.user).toHaveLength(6000);
    expect(latestExchange.assistant).toHaveLength(3000);
  });
});
