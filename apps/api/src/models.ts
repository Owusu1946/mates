export const CHAT_MODEL = process.env.OPENROUTER_CHAT_MODEL ?? "openai/gpt-5.6-luna";
export const FALLBACK_MODEL = process.env.OPENROUTER_FALLBACK_MODEL ?? "openai/gpt-5.6-sol";
export const VISION_MODEL = process.env.OPENROUTER_VISION_MODEL ?? "openai/gpt-5.6-luna";
export const CODE_MODEL = process.env.OPENROUTER_CODE_MODEL ?? FALLBACK_MODEL;
export const COMPUTER_MODEL = process.env.OPENROUTER_COMPUTER_MODEL ?? "anthropic/claude-sonnet-5.5";
export const COMPUTER_HARD_MODEL = process.env.OPENROUTER_COMPUTER_HARD_MODEL ?? "anthropic/claude-opus-5.5";

export const PLAIN_CHAT_MODEL = process.env.OPENROUTER_PLAIN_CHAT_MODEL?.trim() || CHAT_MODEL;
export const BROWSER_MODEL = process.env.OPENROUTER_BROWSER_MODEL?.trim() || "openai/gpt-5.6-luna";
export const SUMMARY_MODEL = process.env.OPENROUTER_SUMMARY_MODEL?.trim() || CHAT_MODEL;
