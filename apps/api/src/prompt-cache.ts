import { createHash } from "node:crypto";

// OpenRouter documents explicit OpenAI caching for GPT-5.6+. Restrict to verified repository IDs.
const explicitCacheModels = new Set(["openai/gpt-5.6-luna", "openai/gpt-5.6-sol", "openai/gpt-6-luna"]);
const digest = (value: string) => createHash("sha256").update(value).digest("hex");

/** Preserve the main agent's existing accounting key and sticky-session derivation byte for byte. */
export function cacheRouting(userId?: string, conversationId?: string): { prompt_cache_key?: string; session_id?: string } {
  if (!userId) return {};
  return {
    prompt_cache_key: digest(userId),
    ...(conversationId ? { session_id: digest(`${userId}\0${conversationId}`) } : {}),
  };
}

/** Mark the stable first system message, after attachment expansion, without changing history. */
export function conversationCache<T extends { role: unknown; content: unknown }>(
  model: string,
  messages: T[],
  userId?: string,
  conversationId?: string,
) {
  const routing = cacheRouting(userId, conversationId);
  if (!explicitCacheModels.has(model)) return { ...routing, messages };
  return {
    ...routing,
    // Add stable boundaries without disabling automatic history breakpoints or changing TTL.
    messages: messages.map((message, index) => {
      if (index !== 0 || message.role !== "system" || typeof message.content !== "string" || !message.content) return message;
      return {
        ...message,
        content: [{ type: "text", text: message.content, prompt_cache_breakpoint: { mode: "explicit" } }],
      };
    }),
  };
}

/** One-off summary evidence is unlikely to be read again; no markers means no writes in explicit mode. */
export function oneShotCache(model: string) {
  return explicitCacheModels.has(model) ? { prompt_cache_options: { mode: "explicit" as const } } : {};
}
