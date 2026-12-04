# Prompt caching review: batch 5

## Changes

`apps/api/src/prompt-cache.ts` prepares outgoing OpenRouter requests. New breakpoint and caching-mode controls apply only to the exact verified IDs `openai/gpt-5.6-luna`, `openai/gpt-5.6-sol`, and `openai/gpt-6-luna`. Unknown overrides, earlier models, variants, and other providers receive no new breakpoint or mode fields. Per-user routing keys apply independently of the model.

| Flow | Before | After |
| --- | --- | --- |
| Main agent | Stable instructions first; implicit caching; hashed user key and chat/run session ID | Add one explicit breakpoint after the first system message, retaining automatic history caching and identical key/session derivation. |
| Plain chat | Instructions, changing memory/recall, conversation; no user cache key | Instructions, conversation, changing memory/recall. Mark the first system message for supported models and add the hashed per-user cache key. |
| PR summary | Automatic caching of a request dominated by one-off task/diff/notes | For supported models, use explicit-only mode without any markers to avoid cache writes on that request. |

The first system message contains reusable instructions; main-agent persona context remains the second message and is still available to automatic conversation caching. Only one explicit boundary is added. The change does not pad prompts, remove context, or force every request into explicit-only caching.

Plain chat uses the existing `buildPromptMessages` ordering, matching the main agent's approach. Memory and recalled context keep their system roles and contents but move after conversation history. This changes context placement and needs behavioral evaluation, particularly for corrections, pronouns, preferences, and attachment references. The existing untrusted-content instructions still apply.

Markers are applied after attachment expansion, solely when serializing a provider request. Saved history, checkpoints, image/file blocks, tool-call IDs, arguments, and results are preserved. The first message must be a nonempty system string; already structured content is retained without rewriting or discarding metadata. `ProviderMessage` now explicitly declares its existing required `role` so the typed prompt builder can consume expanded messages.

## Routing, tools, and history

Main-agent cache accounting remains `SHA256(userId)`. Sticky session routing remains `SHA256(userId + NUL + chatIdOrRunId)`. Tests compare the results with the previous formulas, separate users, and preserve keys across resumed calls. No timestamp, random value, or prompt-version suffix is added to these keys. Plain chat lacks a persistent chat ID in its function signature; it sends only the per-user key rather than inventing a conversation ID. Requests without a user ID receive no shared anonymous key.

The main agent already sorts tools by name. Its conditional catalog and end-of-run tool filtering remain intact: clarification, usage limits, and completion can reduce available tools. Those changes can invalidate cache reuse because tool definitions participate in the upstream prefix. We do not keep unwanted tools enabled to improve a cache metric. Stable tool names do not guarantee identical schemas; changes in connector definitions, availability, or schema serialization still need investigation using prompt/tool size measurements and exported request fixtures.

Automatic history boundaries remain enabled for main and plain chat; there is no top-level `prompt_cache_options.mode` in those requests. An explicit stable boundary gives the provider another place to look for a reusable prefix when conversation content changes. It does not ensure a cache hit or a latency improvement. Feature-dependent instruction changes, model changes, reasoning/verbosity changes, tool schemas, provider routing, expiry, and attachment expansion can still prevent reuse.

## Modes and lifetime

OpenRouter documents explicit OpenAI breakpoints on text content blocks for GPT-5.6 and later. A request-level explicit-only mode with no breakpoint disables caching for a one-off request. PR summaries use that pattern because their clipped task/diff/notes are normally generated once per coding run. Repeated identical summaries could otherwise benefit from caching; compare actual read/write usage before generalizing this choice to other tasks.

Both current guides describe a minimum eligible prefix of 1,024 tokens for these models. Characters are not token measurements, and a short marked instruction will not qualify merely because a marker exists. No filler is added to meet the minimum. Neither cache retention nor TTL is set in this batch; default lifetime applies. Longer TTLs can increase write prices, and upstream/API-surface differences require separate verification before enabling them.

Specialist extraction/review, slide/page generation, and browser/computer requests keep their existing cache controls. Slide/page generation may have valuable reusable rules/layout prefixes; extraction and review need their own reuse distributions. These are evaluation candidates, not evidence that the same summary policy should apply everywhere. No caching settings are added to embeddings or delegated coding-agent internals.

## Evaluation and cost comparison

The deterministic tests verify wire construction, not provider cache hits. Compare the parent revision and this batch with fixed model/settings and synthetic dry-run tools, after paid evaluation approval:

1. Send an initial conversation request and an exact repeat. Label the first cold-intended, not proven cold. Keep baseline and candidate cohorts isolated during the experiment without changing production user keys.
2. Append a user turn with unchanged earlier history, then change only memory, recalled context, or current time. Check stable instruction bytes and unchanged conversation ordering independently of cache usage.
3. Change persona, feature flags, available tools, or schemas; record the expected prefix changes. Include a paused/resumed run with the same chat ID and a different user's otherwise identical request.
4. Compare a normal tool loop with its final filtered-tools request. Count tool calls and task success so a cache improvement cannot hide a behavior regression.
5. Compare one-off summaries and repeated identical summary inputs. Explicit-only summary requests should report no cache writes if the gateway honors the controls. Treat a missing usage field as unknown, not successful disabling.

Use `openrouter_measurement` logs from batch 2: include read/write tokens, known-field coverage, total cost, first-token and completion timing, and resolved model/provider when reported. Cache-read fraction is sum of reads divided by sum of input on the same known-input/read subset. Include initial writes and failed/interrupted attempts in task costs when available. Isolated input cost requires separately verified rates and categories; otherwise report total measured cost and mark input estimates as estimates.

At a 1.25x cache-write rate, avoiding a write can reduce the cost of one-off eligible input; forfeiting later reads can make repeated requests more expensive. Added conversation breakpoints can also alter write/read distribution. No savings percentage is established, and a cache-read increase alone is not the acceptance criterion. Require preserved task quality plus favorable total cost or latency on representative reuse patterns.

No paid model requests or production measurements were run in this batch. To roll back, revert this batch: it restores prior plain-chat context placement, removes the new boundaries/summary mode, and keeps the main agent's original keys. The changes need no database migration.

Sources checked on 2026-12-04: [OpenRouter prompt caching and sticky routing](https://openrouter.ai/docs/guides/best-practices/prompt-caching) and the [official OpenAI prompt-caching guide](https://developers.openai.com/api/docs/guides/prompt-caching). Gateway support and provider-specific behavior matter because Mates uses Chat Completions through OpenRouter.
