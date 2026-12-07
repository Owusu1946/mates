import { createHash } from "node:crypto";

const digest = (value: string) => createHash("sha256").update(value).digest("hex");
// These repository models require enabling Claude's provider-managed automatic cache boundary.
const automaticClaudeModels = new Set(["anthropic/claude-sonnet-5.5", "anthropic/claude-opus-5.5"]);

export function providerCaching(model: string) {
  return automaticClaudeModels.has(model) ? { cache_control: { type: "ephemeral" as const } } : {};
}

export function cacheRouting(userId?: string, conversationId?: string): { prompt_cache_key?: string; session_id?: string } {
  if (!userId) return {};
  return {
    prompt_cache_key: digest(userId),
    ...(conversationId ? { session_id: digest(`${userId}\0${conversationId}`) } : {}),
  };
}

export function conversationCache<T extends { role: unknown; content: unknown }>(
  model: string,
  messages: T[],
  userId?: string,
  conversationId?: string,
) {
  return { ...cacheRouting(userId, conversationId), ...providerCaching(model), messages };
}
