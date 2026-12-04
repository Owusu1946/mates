# Task model and settings review: batch 4

## Implemented configuration

| Path | Model selection | Settings change |
| --- | --- | --- |
| Main agent | Existing `OPENROUTER_CHAT_MODEL` and stronger fallback | Only turns already classified as trivial greetings/thanks use reasoning `none` and verbosity `low`, for the three verified OpenAI model IDs below. Other turns retain provider defaults. |
| Plain chat | New `OPENROUTER_PLAIN_CHAT_MODEL`, falling back to `CHAT_MODEL` | Replaces a hardcoded model that ignored the chat override. Uses existing vision selection for image-bearing requests. No new reasoning/output setting. |
| Browser | New `OPENROUTER_BROWSER_MODEL`, falling back to its previous `openai/gpt-5.6-luna` default | Separately configurable so a stronger chat override need not increase browser costs. No new reasoning/output setting. |
| PR summary | New `OPENROUTER_SUMMARY_MODEL`, falling back to `CHAT_MODEL` | For verified OpenAI IDs: low reasoning, low verbosity, and 1,200 total output tokens. Budget includes reasoning. Truncated summaries use the existing task-text fallback while retaining cost metering. |
| Coding agent | Existing `OPENROUTER_CODE_MODEL` or stronger fallback | Continues using its existing model configuration; the summary budget does not apply to coding. |

Model environment variables are read at module initialization, like the existing chat model: restart the server/workers after changing them. Leave the new variables unset to retain the described fallbacks. Use literal OpenRouter model IDs. Browser overrides must support the messages, tools, structured outputs, and any image inputs the browser flow sends.

PR summary generation moved from `code-runs.ts` to `code-summary.ts` to allow request-level testing without loading worker and integration dependencies. Its prompt, evidence clipping, timeout, and task-text fallback are preserved. HTTP errors and output-budget exhaustion now explicitly select that fallback.

## Supported settings and limits

`model-settings.ts` applies new presets only to the exact IDs `openai/gpt-5.6-luna`, `openai/gpt-5.6-sol`, and `openai/gpt-6-luna`. The public OpenRouter catalog on 2026-12-04 reports reasoning efforts including `none` and `low`, optional reasoning, verbosity, and a maximum output above the summary budget for each. The relevant fields are captured in `apps/api/evals/model-capabilities-2026-12-04.json` and checked by tests.

Unknown model overrides and variants receive none of these new presets. This avoids inferring capabilities from a provider prefix or sending `none` to models with mandatory reasoning. The snapshot is evidence for this change, not a live capability guarantee; recheck it when adding models or when a provider changes behavior. Existing specialist `reasoning: low` requests elsewhere in the repository are not covered by this new guard and require validation if their models are overridden.

The 1,200-token summary budget is an engineering starting point for the existing 2–5-bullet task, not a measured optimum. Reasoning and visible output share it. A small budget can yield no usable answer; the length check prevents treating a partial summary as complete, and evaluation should count fallback frequency. Low verbosity controls response detail, not reasoning strength. Main chat receives no blanket output cap because its tools, code arguments, and rich artifacts vary substantially.

Image selection in plain chat reuses `seeingModel`. Text-only requests do not need a catalog read; image-bearing requests may incur the existing cached catalog lookup (five-second fetch timeout). If the selected model is not known to accept images, the configured vision model is used. The vision model must itself be compatible.

## Prioritized next comparisons

| Task | Candidate comparison | Quality threshold and tradeoff |
| --- | --- | --- |
| PR summaries | Current Luna versus `openai/gpt-6-luna`, same prompt and new settings | Grounded completed changes, validation accuracy, readable bullets, and low fallback frequency. Lower catalog rates do not establish equivalent quality or faster responses. |
| Outbound review | Existing GPT-6 Luna at low reasoning versus alternatives using the existing review fixtures | Track false allows and false asks separately. Preserve fail-to-approval behavior; reducing unnecessary approval requests must not increase missed unintended actions. |
| Main agent | Current model/default reasoning versus lower reasoning for well-scoped tool tasks | Use multi-step email/calendar cases, ambiguous follow-ups, and source grounding. A saved token is not beneficial if retries or wrong tool calls increase. |
| Memory | Existing model versus cheaper structured extraction candidate | Require correct scope, updates, deletions, deduplication, and rejection of inferred sensitive facts. Compare after the memory prompt review. |
| Browser | Current default versus a separately configured candidate | Include DOM extraction, tool arguments, structured output, and images. Browser and tool duration can dominate inference time. |
| Coding | Existing stronger model versus a cheaper candidate only on representative repository tasks | Assess working changes, validation, retries, and complete PR outcomes. Retain stronger reasoning where failed changes cost an entire run. |
| Decks/pages | Existing low reasoning and task-specific output limits | Measure schema validity, source fidelity, truncation, and edit scope before reducing budgets. Rich content should not inherit the PR summary cap. |

## Price illustration, not measured savings

The public catalog lists the following base input/output rates on 2026-12-04. The illustration assumes 1,000 ordinary input tokens and 200 billed output tokens, no caching, tools, long-context tier, retries, or other fees. Output includes any reasoning tokens; actual model token counts can differ.

| Model | Input USD / million | Output USD / million | Illustrative call USD |
| --- | --- | --- | --- |
| GPT-5.6 Luna | 0.20 | 1.20 | 0.00044 |
| GPT-6 Luna | 0.10 | 0.50 | 0.00020 |
| GPT-5.6 Sol | 5.00 | 30.00 | 0.01100 |

These are arithmetic estimates from listed rates, not observed Mates costs or latency. No model was replaced based on this illustration. Compare batch 2 measurements by complete task and include errors, retries, missing-cost coverage, and cache writes.

## Validation and rollback

Tests check the presets against the saved capabilities, retain provider defaults for unknown models and actionable follow-ups, verify task-specific overrides, and check summary requests, truncation, metering, inference failure, and plain-chat vision selection. They use mocked inference and do not measure model behavior.

Unset a new override and restart to restore its fallback. Reverting this batch restores the previous greeting/summary settings and hardcoded plain/browser configuration. Use the parent revision as the baseline for the paid evaluation, retaining the same fixtures and prompt version.

Sources consulted: [OpenRouter model catalog](https://openrouter.ai/api/v1/models), [request parameters](https://openrouter.ai/docs/api_reference/parameters), [reasoning controls and output budgets](https://openrouter.ai/docs/guides/best-practices/reasoning-tokens), and [OpenAI reasoning best practices](https://developers.openai.com/api/docs/guides/reasoning-best-practices). Catalog inspection is a public read, not a paid inference request. Quality, cost savings, and latency improvements remain unmeasured.
