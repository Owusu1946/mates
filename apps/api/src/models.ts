/** Fast, cheap default for chat, tool use and browsing. */
export const CHAT_MODEL = process.env.OPENROUTER_CHAT_MODEL ?? "openai/gpt-5.6-luna";
/** Same family's flagship; used for the rest of a run once the default writes tool calls as text. */
export const FALLBACK_MODEL = process.env.OPENROUTER_FALLBACK_MODEL ?? "openai/gpt-5.6-sol";
/** Sees pictures: describes attachments, and answers a step with one when the chat model can't (vision.ts). */
export const VISION_MODEL = process.env.OPENROUTER_VISION_MODEL ?? "openai/gpt-5.6-luna";
/** The coding agent on the mates' computer; the flagship, since a weak change costs a whole PR. */
export const CODE_MODEL = process.env.OPENROUTER_CODE_MODEL ?? FALLBACK_MODEL;
/**
 * The mate driving the desktop. Anthropic's models lead the computer-use benchmarks (OSWorld 2.1,
 * November 2026); routine steps use Sonnet, and a step that fails twice escalates to Opus. Check
 * the OpenRouter slugs when they change.
 */
export const COMPUTER_MODEL = process.env.OPENROUTER_COMPUTER_MODEL ?? "anthropic/claude-sonnet-5.5";
export const COMPUTER_HARD_MODEL = process.env.OPENROUTER_COMPUTER_HARD_MODEL ?? "anthropic/claude-opus-5.5";

/** Plain chat follows CHAT_MODEL unless independently configured. */
export const PLAIN_CHAT_MODEL = process.env.OPENROUTER_PLAIN_CHAT_MODEL?.trim() || CHAT_MODEL;
/** Browser work retains its previous default, independently of a stronger chat configuration. */
export const BROWSER_MODEL = process.env.OPENROUTER_BROWSER_MODEL?.trim() || "openai/gpt-5.6-luna";
/** PR summaries can be evaluated separately from coding; existing CHAT_MODEL overrides still apply. */
export const SUMMARY_MODEL = process.env.OPENROUTER_SUMMARY_MODEL?.trim() || CHAT_MODEL;
