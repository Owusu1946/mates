# Reading Mates model measurements

Batch 2 emits one structured `openrouter_measurement` server log for each call that reaches `meterOpenRouter` with a user context. This includes calls whose parsed response lacks usage. The event is separate from the billing ledger; it requires no database migration. Export these events from the server log collector for comparisons, retaining the deployed code version alongside the export. Log retention and delivery determine historical availability; this is not a durable analytics table.

Batch 7 serializes each event as one JSON line with `event: "openrouter_measurement"`. The offline reporter in `apps/api/scripts/ai-eval.ts` reads that format. Export the JSON event itself, unwrapping any collector envelope first; earlier object-formatted console output is not compatible JSONL. See [the final evaluation report](ai-optimization-results.md) for commands and limits.

## Fields

| Field | Meaning |
| --- | --- |
| `version`, `attemptId` | Event format version and locally generated observation ID. Not an upstream request ID or deduplication key. |
| `userHash`, `refHash` | SHA-256 linkage for user and run/resource. Hashes remain linkable identifiers; restrict exports accordingly. |
| `source`, `requestedModel` | Existing usage category and requested model. |
| `resolvedModel`, `upstreamProvider` | Allowlisted metadata from the response, or null when not reported. Never infer the provider from the requested model name. |
| `outcome` | Transport/parser completion or interruption. Completed does not mean the task succeeded or the model output passed validation. |
| `durationMs` | Monotonic time from immediately before fetch through response parsing/stream termination. Includes network and consumer backpressure; excludes earlier setup and later tools. |
| `firstTokenMs` | First nonempty text/tool-call delta in streamed chat. Excludes reasoning-only deltas and metadata. This is not necessarily the first text visible in the UI. Null for nonstreamed requests or missing observations. |
| `usageReported` | Whether a usage object was present. An empty usage object still has unknown fields. |
| `inputTokens`, `outputTokens` | Reported native token counts, or null. |
| `cacheReadTokens`, `cacheWriteTokens`, `reasoningTokens` | Reported breakdowns, or null. Reasoning tokens overlap output; do not add them to output totals. Writes are never inferred from input minus reads. |
| `byok`, `routerCostUsd`, `upstreamCostUsd` | Separately reported billing fields; absent values remain null. |
| `totalCostUsd` | OpenRouter cost plus upstream cost only for BYOK. Null when BYOK status or any required cost component is unknown. Reported account/upstream components remain available separately. This is total reported cost, not isolated input cost. |

Finite nonnegative measurements are accepted; token counts must also be integers. Reported zero remains zero. The billing adapter continues its existing zero defaults for compatibility; use these measurement events rather than ledger defaults to assess usage coverage.

The pre-existing billing gap is tracked in the [billing reconciliation follow-up](billing-reconciliation-follow-up.md), including incomplete attempts, stable generation linkage, idempotent corrections and pending-cost enforcement decisions. That design is not implemented by this PR; analytical null handling does not repair ledger totals or usage limits.

Raw prompts, tool arguments, messages, API keys, and response bodies are not included. Model/provider labels are length and character constrained. Metadata is observed from the existing response without any additional provider requests.

The offline report exposes separate `totals.routerCostUsd` and `totals.totalCostUsd` entries, each with its own known-field count. For `{cost: 0.002, prompt_tokens: 10, completion_tokens: 2}` without a BYOK flag, the account charge remains a known $0.002 while the inclusive total stays unknown. Older exported events without `routerCostUsd` are accepted with that field unknown. Absence of an upstream component alone does not establish non-BYOK billing.

## Coverage and limits

Request durations are wired into the existing direct Chat Completions metering sites: main and plain chat, outbound review, memory extraction/import/about, attachments, browser, calls, coding summaries, computer agent, decks, pages and page sharing, groups, workboard, watches, friend answers, and habit structured calls.

Main agent and plain chat also record first text/tool delta timing and interrupted stream observations. Plain chat preserves response bytes and cancels the upstream reader when its consumer cancels. Partial usage is retained if it was already reported before interruption.

These logs are not a complete attempted-request denominator: failures before a response is parsed, HTTP errors rejected before metering, and callers without a user/meter context are outside this coverage. Interrupted streams may lack final usage even when billable work occurred. Do not count missing usage as a free request. Delegated coding agent internals, voice service model calls, embeddings, and third-party tool costs are outside this Chat Completions measurement event. Existing run timings and billing records remain separate sources.

## Comparing a baseline and candidate

1. Export events for a fixed code version and time window. Separate baseline and candidate exports and retain fixture IDs/repeats externally. Deduplicate repeated log delivery by `attemptId`.
2. Group by source, requested model, and resolved provider/model where available. Keep interrupted events and retries; do not combine different provider routes as though they were identical configurations.
3. Report event count, usage-object coverage, and each field's non-null count. For a cache-read fraction, use only events where both input and read tokens are known: sum reads / sum input on that same subset. A zero denominator is undefined. Also report the share of eligible events with positive reads.
4. Sum cache writes only on known-write events, and include their coverage. Sum measured total cost only on known-cost events and label the subset. Compare cost per successful task only when all its attempts have known cost; otherwise report incomplete cost coverage.
5. Report p50/p95 duration and first-token latency with their separate sample counts. Use run timings and client first-text measurements to assess time until a useful result; a faster first token can still lead to a slower completed task.
6. Calculate isolated input-cost estimates only after checking provider/model prices and reported token categories. Include write charges when applicable. Keep estimates separate from reported total cost.

Field semantics were checked against [OpenRouter usage accounting](https://github.com/OpenRouterTeam/docs/blob/main/cookbook/administration/usage-accounting.mdx) and its [API reference](https://openrouter.ai/docs/api_reference/overview). No paid model evaluation or savings measurement was performed in this batch.
