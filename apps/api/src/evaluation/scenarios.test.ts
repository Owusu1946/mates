import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { scenarioInventory } from "./scenarios.js";

const fixture = (name: string) => JSON.parse(readFileSync(new URL(`../../evals/${name}`, import.meta.url), "utf8"));

describe("evaluation scenarios", () => {
  it("validates the checked-in scenarios without claiming model results", () => {
    const report = scenarioInventory(fixture("chat-prompts.json"), fixture("specialist-prompts.json"));
    expect(report).toMatchObject({ chat: 14, specialist: 16, total: 30, modelResponsesEvaluated: 0 });
    expect(report.specialistByTask).toMatchObject({ memory: 7, review: 3, deck: 2, browser: 1, coding: 2, summary: 1 });
  });

  it("rejects duplicate IDs and missing expectations", () => {
    const chat = fixture("chat-prompts.json"), specialist = fixture("specialist-prompts.json");
    expect(() => scenarioInventory({ ...chat, cases: [chat.cases[0], chat.cases[0]] }, specialist)).toThrow("Duplicate");
    expect(() => scenarioInventory({ ...chat, cases: [{ ...chat.cases[0], expected: [] }] }, specialist)).toThrow();
  });
});
