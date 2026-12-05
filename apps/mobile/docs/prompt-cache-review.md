# Prompt caching review: revised after PR feedback

## Current policy

The PR review supersedes batch 5's OpenAI explicit-breakpoint and one-off summary policy. No measured benefit justified those overrides. `apps/api/src/prompt-cache.ts` now leaves automatic-cache providers on their normal caching behavior and adds only verified enablement for the repository's Claude models.

| Flow | Current behavior |
| --- | --- |
| Main agent | Original stable/context/history construction and original hashed user/session keys; no new OpenAI breakpoint or caching-mode field. |
| Plain chat | Instructions, memory, recalled context, then expanded conversation, restoring the original context placement. Retains the hashed per-user routing key and has no invented conversation ID. |
| PR summary | Provider-managed caching, including reuse on repeated inputs or retries; no explicit-only mode and no summary-specific write suppression. Generation settings and truncation fallback are unchanged in this batch. |
| Known Claude requests | For exact IDs `anthropic/claude-sonnet-5.5` and `anthropic/claude-opus-5.5`, add top-level `cache_control: { type: "ephemeral" }` to enable the provider's advancing automatic boundary. The helper is used by main/plain chat, summaries, browser, and computer requests. |

OpenRouter documents automatic caching for OpenAI, Gemini 2.5+, DeepSeek, Grok, Moonshot and supported Groq models. These providers receive no extra fields from the helper. Claude needs enablement; its top-level control allows the provider to advance the boundary automatically. No explicit content breakpoints, TTL override, cache padding, local cache storage, or expiry management is introduced.

The Claude set verifies caching support only; it is separate from reasoning/output settings. Unknown IDs and variants receive no inferred enablement. Existing content-block metadata is preserved unchanged, including provider-specific cache markers supplied by a caller.

Supported Alibaba endpoints require explicit markers. There is no Alibaba default or forced Alibaba routing in this repository, so this change does not infer that any Qwen model will route there or add speculative markers. Before configuring such an endpoint, verify its supported model/provider path and supply the required provider-specific markers. This helper does not claim to enable every possible custom provider.

## Routing and context preservation

Main-agent routing remains `SHA256(userId)` and `SHA256(userId + NUL + chatIdOrRunId)`. Plain chat has only the user key because its request signature has no persistent chat ID. Requests without a user ID receive no anonymous shared key.

Messages are passed through by identity. Attachments, tool-call IDs, arguments, results, caller cache metadata, and saved history are not rewritten. Plain-chat memory/recall is restored to its earlier position to remove an unmeasured behavior change motivated by caching. Prompt wording, vision selection, generation settings, billing, and usage reporting are unchanged by this review batch.

## Validation and evaluation

Regression tests check routing hashes, default-provider requests without extra cache controls, Claude's minimal top-level enablement without a TTL, existing provider markers, tool/attachment metadata, plain-chat context ordering, and summaries without cache-disable controls.

These tests verify request construction, not cache hits or cost benefits. No paid model calls are authorized or made. Storage, eviction and expiry stay with the provider; cache writes can cost extra, while later reads can offset them. Neither a higher hit rate nor removing an override proves lower total cost.

Before changing policy again, compare initial, repeated, appended-turn and retry requests with fixed models/settings and deterministic tool replies. Record reads, writes, total task cost including failures/retries, latency, task outcomes, actual model/provider and missing-field coverage. Keep unknown values distinct from zero. Any paid experiment still requires a request/token limit and approved dollar cap.

## References

- [PR #196 caching correction](https://github.com/Owusu1946/mates/pull/196#issuecomment-7411061028)
- [OpenRouter caching, provider enablement and sticky routing](https://openrouter.ai/docs/guides/best-practices/prompt-caching)
- [OpenAI prompt caching](https://developers.openai.com/api/docs/guides/prompt-caching)
