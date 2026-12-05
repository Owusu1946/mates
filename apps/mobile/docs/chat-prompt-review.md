# Chat prompt review: batch 3

The main chat, app lookup, result presentation, and plain-chat instructions now live in `apps/api/src/chat-instructions.ts`. The existing request builders import them. The connection tool also describes its required slug and reason fields. This batch changes prompt text, not model selection, settings, tool argument schemas, action authorization, or cache configuration.

## Changes and tradeoffs

| Area | Before | After | Expected benefit and tradeoff |
| --- | --- | --- | --- |
| Answer versus clarification | “Your text is only the final answer to the user” alongside instructions to ask questions | “Use short, clear markdown for the final result or a necessary clarification.” | Resolves a conflicting output instruction. Does not change when authorization is required. |
| Email lookup scope | A 20-message list and 8-message read limit, with a separate exception for pagination | Ordinary checks retain those limits; explicitly exhaustive requests can expand and must disclose remaining limits. | Clarifies how to satisfy exhaustive requests. Those requests may use more calls; existing run limits still apply. |
| Spending exclusions | Global instruction to omit sandbox/test receipts and cancelled subscriptions | Apply those exclusions to spending/subscription summaries unless the user explicitly requests inclusion. | Avoids hiding the very records requested in an audit or follow-up. Status and active-spending claims still need correct source evidence. |
| Task completion | “Never claim success if a tool failed” | Distinguish discovery, connection, background-job start, confirmed completion, and incomplete work. | Makes intermediate success less likely to become a false completion claim. Actual model behavior remains unmeasured. |
| Empty lookups | Summarize results, including none | Distinguish verified empty results from failed/incomplete lookups. | Makes failure reporting explicit. Does not alter the existing result-card validation. |
| Tool connection | Toolkit/reason fields had no descriptions | Specify an exact discovered toolkit slug and one task-specific reason; a connection does not execute the task. | Clarifies argument format without changing the tool contract. |
| Plain chat | General instruction against unsupported action claims | Explicitly state that this request has no tools; retain evidence-based reporting of earlier results and explain missing content. | Clarifies fallback capabilities while preserving persona, attachment, memory, and recall context. |

Sections distinguish task execution, evidence, crew routing, coding/decks, and the user-facing answer. Existing routing examples are retained without adding a large set of examples to every production request.

Measured source-text lengths: main instructions increased from 2,637 to 2,940 characters; lookup instructions increased from 522 to 809 characters. These are character counts, not token measurements. Clarity is the purpose of this batch; no input-cost reduction, task-quality improvement, or latency improvement has been established. A prompt update also changes the reusable prefix and may initially reduce cache reuse.

## Checks and evaluation

`apps/api/src/chat-request.test.ts` uses mocked dependencies and fetch to check real fallback request construction: persona, expanded attachments, memory and recall are retained; a failed connection setup falls back once; an available agent response is returned directly; and a failed resumed action returns an error instead of starting fresh plain chat.

Existing prompt-routing, crew, result-grounding, and outbound-review tests remain relevant. These deterministic checks do not prove that a model follows the revised prose.

This batch initially introduced 14 synthetic scenarios in `apps/api/evals/chat-prompts.json`. Subsequent review expanded that file to 19 chat scenarios, including remembered-fact corrections, ordinary replies that depend on saved preferences, mate-specific context, earlier attachments, and single-slide edits. It is a review dataset, not a runnable model evaluation harness. After paid evaluation approval, supply deterministic tool responses and compare complete baseline/candidate requests using the [consolidated baseline and criteria](ai-evaluation-baseline.md). Keep the model and settings fixed to attribute differences to the prompts.

Baseline prompts can be recovered from the parent revision of this batch through `git show <parent>:apps/api/src/agent-chat.ts` and `git show <parent>:apps/api/src/chat.ts`. No paid requests were made while preparing these changes.

The structure and parameter descriptions follow the official [prompt engineering](https://developers.openai.com/api/docs/guides/prompt-engineering) and [function calling](https://developers.openai.com/api/docs/guides/function-calling) guidance consulted on 2026-12-04. The existing OpenRouter Chat Completions message format is retained; these prose changes do not depend on adopting a different API or model.
