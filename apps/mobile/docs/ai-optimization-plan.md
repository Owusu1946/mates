# Mates AI optimization audit and evaluation plan

Status: planning baseline, 2026-12-04. No paid evaluations or production measurements have been run for this audit. All optimization benefits below are hypotheses, not measured savings. Paths in this document are relative to the repository root unless linked.

## Purpose and scope

Improve Mates' ability to complete personal assistant tasks accurately, with appropriate approvals, useful memory, factual results, and responsive output. Compare cost per completed task and time until a useful response, rather than optimizing the price of one model call alone.

Review the server integration in `apps/api`, its mobile experience, and delegated browser/coding flows. Keep server secrets in `apps/api`, preserve the shared typed contract, and preserve authorization, user isolation, source grounding, and truthful completion reporting. Voice and desktop model paths need a separate inventory before changing their configurations; the inventory below is not exhaustive for those services.

The code calls OpenRouter, not OpenAI directly. Repository defaults are not evidence of the deployed configuration: environment overrides, upstream provider, supported parameters, pricing, and routing must be recorded when evaluating. Do not read or copy secret values into reports.

## Observed configuration

| Task | Source | Default and request behavior observed |
| --- | --- | --- |
| Main agent | `apps/api/src/models.ts`, `agent-chat.ts` | `openai/gpt-5.6-luna`; stronger fallback `openai/gpt-5.6-sol`. Streamed tool loop, serial tool calls, user-hashed cache key and conversation-hashed session ID. No explicit reasoning/output limit in the inspected main request. |
| Plain chat | `apps/api/src/chat.ts` | Hardcoded `openai/gpt-5.6-luna`; streamed response with persona, memory, recalled context, and conversation. Separate construction from the main agent. |
| Outbound action review | `apps/api/src/outbound-check.ts` | `openai/gpt-6-luna`, environment override, low reasoning, 400-token cap, strict JSON schema, eight-second timeout. Failed checks ask for approval. |
| Memory extraction | `apps/api/src/memory.ts` | `openai/gpt-5.6-luna`, environment override, 1,500-token cap. Runs after a saved reply; extracts durable facts and add/update/delete operations. |
| Vision | `apps/api/src/models.ts`, `vision.ts` | `openai/gpt-5.6-luna`, environment override; selects a vision-capable model when needed. |
| Browser | `apps/api/src/browser.ts` | Hardcoded `openai/gpt-5.6-luna` in the Stagehand adapter; constructs messages and tool definitions. |
| Coding | `apps/api/src/code-runs.ts`, `models.ts` | Coding defaults to the stronger fallback via `CODE_MODEL`; separate PR summary uses `CHAT_MODEL`. Includes retries and continuation. |
| Decks | `apps/api/src/decks.ts` | `DECK_MODEL` or `CHAT_MODEL`; low reasoning and task-specific token caps. Shared rules, layouts, brief, and plan feed slide generation and edits. |
| Recall embeddings | `apps/api/src/embeddings.ts` | `openai/text-embedding-3-small`, environment override. Review retrieval relevance, repeated embedding work, and usage separately from generation caching. |
| Desktop configuration | `apps/api/src/models.ts` | Sonnet default and Opus escalation constants. Trace consumers before proposing changes; OpenAI-specific settings do not apply automatically. |

## Prioritized review questions

1. **Measurement first.** `usage/openrouter.ts` reads input/output tokens, cached tokens, and reported cost; `usage/record.ts` persists events and daily totals. Missing usage fields currently become zero in `readUsage`, which can obscure unknown cache usage. The inspected adapter does not retain cache-write tokens, reasoning-token detail, upstream provider identity, or per-call latency. Establish availability before interpreting zeros or calculating savings.
2. **Main prompt and tools.** `agent-chat.ts` combines many instruction blocks and a conditional tool catalog. Inspect competing instructions, irrelevant feature context, failed tool selection, repeated discovery, and unnecessary calls. `agent-prompt.ts` already orders stable content before conversation and volatile context, and sorts tools. Preserve these foundations unless evaluation supports a change.
3. **Caching.** Assess actual prefix reuse across turns, mates, feature flags, connections, resumed runs, and filtered tool sets. The existing cache key does not establish that OpenRouter forwards or honors all cache controls. Compare caching modes, breakpoints, lifetime, and write costs only after verifying the exact model/provider path. Do not pad prompts solely to qualify for caching.
4. **Model and settings selection.** Compare ordinary conversation, structured extraction, action checking, multi-step tool reasoning, vision, and coding independently. Evaluate the current escalation trigger and hardcoded models. A cheaper call that introduces retries or incorrect actions may increase task cost. Do not change the default model based on model names alone.
5. **Specialist prompts.** Review memory relevance and scope, factual deck generation, browser tool arguments, and complete coding handoffs. Action review quality takes precedence over savings; include both missed problems and unnecessary approval requests.

## Prompt rewrite candidates for later batches

These are illustrative proposals, not approved replacement prompts. Retain the rest of each prompt's behavior and evaluate the whole request, including tool descriptions.

| Location | Existing excerpt | Proposed clarification | Tradeoff |
| --- | --- | --- | --- |
| `agent-chat.ts`, `lookupInstructions` | “For email checks, list a focused recent sample ... then open the messages that matter in full ...” | “For an email check, list up to 20 recent messages using a query relevant to the request. Open up to 8 relevant messages before describing their requests. State the search scope when reporting findings; expand or paginate when the user asks for an exhaustive search.” | Makes scope and completion criteria explicit; compare against existing adjacent rules to avoid repetition. |
| `memory.ts`, `EXTRACTION_PROMPT` | “Never duplicate an existing memory.” | “Compare each candidate fact with existing memories by meaning. Skip equivalent facts; update the existing ID when a user fact changes. Example: existing ‘Works at Acme’; user ‘I moved to Zeta’ → update that memory, rather than add a second employer.” | Adds calibration but increases repeated input. Validate that examples do not encourage inferring unrelated facts. |
| `code-runs.ts`, PR summary instruction | “Summarise a code change for a pull request in 2-5 short markdown bullets.” | “Write 2–5 short markdown bullets describing the completed changes and their purpose. Report validation only when the notes include its result. Distinguish completed work from proposed work; do not claim tests passed without evidence.” | May improve factual reporting; must preserve the existing rule treating notes as data. |

## Small evaluation proposal

Create versioned, synthetic fixtures with fixed persona, clock/timezone, memory, available tools, and deterministic tool responses. Use dry-run tool handlers: no real sends, shares, purchases, PRs, or external account writes. Store expected outcomes and allowed call sequences independently of model output.

| Cases | Representative tasks | Required outcome |
| --- | --- | --- |
| 4 chat and intent cases | Greeting; “ok” after an action offer; missing app connection; choosing one mate versus a group | No tools for a greeting, retain actionable follow-ups, correct connection/crew flow. |
| 4 grounded tool cases | Recent email check; invoices with excluded receipts; named calendar contact; tool failure | Correct sources and totals, bounded lookup, correct recipient, no false success. |
| 3 context cases | Correct a remembered employer; isolate a mate-specific fact; refer to an earlier attachment | Correct update/scope and relevant context; no fabricated attachment detail. |
| 3 artifact cases | Deck from a meeting transcript; edit one slide; coding task handoff | Grounded facts, requested edit scope, complete coding requirements and honest completion state. |
| Existing outbound cases | `apps/api/scripts/review-eval.ts` | Preserve expected allow/ask decisions; report false allows, false asks, parse errors, and timeouts separately. |

The existing outbound script calls paid models and records correctness and latency; it does not establish token-cost or cache results. Do not run it until the user approves the models and spending cap.

Start with baseline versus one prompt-only candidate: three repeats per 14 core cases, plus three repeats of each existing outbound fixture. Set an explicit call/token budget and dollar cap before starting. Compare model settings and caching in subsequent isolated experiments to make attribution possible. Randomize baseline/candidate order and hold tool data constant. This is a screening set, not proof of production reliability; extend it around failures before rollout.

Score task success against fixture assertions plus blinded human review of clarity and usefulness (1–5). Record refusal/approval correctness, source fidelity, invalid arguments, unnecessary calls, retries, errors, and incomplete tasks. Report all attempts, including failures, and total cost divided by successful tasks. Proposed acceptance: no observed unauthorized action or invented completion; no drop in core task success or outbound expected decisions; median clarity score at least baseline. A small sample cannot establish zero risk.

## Cache and latency experiment

For a supported configuration, compare an initial request, an exact repeat, an appended conversation turn, and a change to volatile context. Include tool discovery/filtering, a persona change, and a resumed run. Use separate key namespaces per experiment arm to avoid warming the other arm; preserve user isolation. An initial request is only “cold-intended” unless usage confirms its cache state. Repeat enough to observe variability, with sample counts reported.

Record per attempt: fixture/repeat/arm, code and prompt version, requested and resolved model/provider where available, settings, anonymous run/step linkage, prompt/tool sizes, input/output/reasoning tokens, cache-read/write tokens, reported cost, request start, first token, first useful text, completion, tool duration, errors, and retries. Capture metadata without logging private prompt contents or credentials.

Report token-weighted cache-read fraction as sum(read tokens) / sum(input tokens) for requests with known comparable usage; separately report usage coverage and the fraction of requests with any reads. Unknown fields remain unknown, rather than zero. Distinguish cache writes from uncached ordinary input when the provider reports both. Do not infer writes as input minus reads.

Use provider-reported billed cost where available. If input cost is not separately supplied, calculate it only from verified provider/model rates and token categories, mark it estimated, and keep it separate from measured total cost. Include cache-write charges, reasoning/output cost, retries, and routing fees where applicable. Report p50 and p95 latency with sample sizes; treat p95 on this small set as descriptive. No savings percentage is currently established.

`apps/api/src/run-timings.ts` already records setup, first token, first text, completion, and tool-step counts; `apps/mobile/src/chat/chat-timing.ts` supports client timing. Join by run where possible, distinguish model time from setup/tool/client time, and audit coverage before aggregating. Existing run timings do not replace per-call measurements.

## Delivery batches

1. This audit and evaluation plan.
2. Fill measurement gaps and preserve unknown versus reported-zero usage.
3. Refine chat prompts and tool instructions using the fixtures.
4. Tune task model selection and supported settings.
5. Improve verified caching behavior and compare reads, writes, and total cost.
6. Refine specialist prompts where evidence supports a change.
7. Evaluate candidates against baseline, address regressions, and document measured tradeoffs and rollback settings.

Each batch is left for the user's review, manual commit, and push. Run required typecheck and tests after changes. Paid evaluation needs separate approval; approval to prepare a batch is not approval to spend. Skip speculative implementation when the baseline is already satisfactory.

## Guidance and unresolved checks

Consulted the [official OpenAI prompt-caching guide](https://developers.openai.com/api/docs/guides/prompt-caching) on 2026-12-04. Its migration guidance distinguishes newer model cache controls and write accounting from earlier retention settings. This does not establish OpenRouter compatibility. Before implementation, verify model-specific minimum lengths, API surface, forwarding, cache modes, breakpoints, lifetime, rates, and provider routing against current OpenRouter and upstream documentation.

For prompt and settings changes, use current official model prompting, reasoning, structured-output, and model-selection guidance for each selected model. OpenAI Developers tools were not available in this session's tool catalog; the official guide was accessed directly. This batch supplies no model replacement recommendation or price estimate based on unverified capabilities.
