/** Verified against OpenRouter's public catalog on 2026-12-04. Unknown overrides keep provider defaults. */
const verifiedOpenAI = new Set(["openai/gpt-5.6-luna", "openai/gpt-5.6-sol", "openai/gpt-6-luna"]);

/** Only greetings/thanks already classified by the chat router get reasoning disabled. */
export function chatSettings(model: string, trivial: boolean) {
  return trivial && verifiedOpenAI.has(model)
    ? { reasoning: { effort: "none" as const }, verbosity: "low" as const }
    : {};
}

/** Summary output and reasoning share this budget; do not reuse it for coding or rich artifacts. */
export function summarySettings(model: string) {
  return verifiedOpenAI.has(model)
    ? { reasoning: { effort: "low" as const }, verbosity: "low" as const, max_tokens: 1_200 }
    : {};
}
