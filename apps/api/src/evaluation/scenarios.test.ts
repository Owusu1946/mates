import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { scenarioInventory } from "./scenarios.js";

const fixture = (name: string) => JSON.parse(readFileSync(new URL(`../../evals/${name}`, import.meta.url), "utf8"));

describe("evaluation scenarios", () => {
  it("rejects duplicate IDs and missing expectations", () => {
    const chat = fixture("chat-prompts.json"), specialist = fixture("specialist-prompts.json");
    expect(() => scenarioInventory({ ...chat, cases: [chat.cases[0], chat.cases[0]] }, specialist)).toThrow("Duplicate");
    expect(() => scenarioInventory({ ...chat, cases: [{ ...chat.cases[0], expected: [] }] }, specialist)).toThrow();
  });
});
