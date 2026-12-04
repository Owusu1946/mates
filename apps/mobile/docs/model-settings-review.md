# Task model and settings review: revised after PR feedback

## Explicit configuration

The former three-model greeting/summary presets are removed. With no configured override, main chat, greetings, plain chat, browser, computer use and PR summaries send no additional reasoning, verbosity or output-limit settings. This also means the old automatic 1,200-token summary cap is no longer imposed. Summary instructions still ask for 2–5 bullets; truncation detection and ordinary inference-failure fallback remain.

Model selection stays separate: existing chat/fallback/vision/computer overrides remain, plain chat follows `OPENROUTER_PLAIN_CHAT_MODEL` or `CHAT_MODEL`, browser follows `OPENROUTER_BROWSER_MODEL` or its previous default, and summaries follow `OPENROUTER_SUMMARY_MODEL` or `CHAT_MODEL`. Empty/whitespace task-model values use those fallbacks. Restart API/workers after changing model IDs or settings.

`OPENROUTER_TASK_SETTINGS` is optional server-side JSON, keyed by task and **exact requested model ID**:

```json
{
  "chat": {
    "openai/gpt-5.6-luna": { "verbosity": "medium" }
  },
  "greeting": {
    "openai/gpt-5.6-luna": { "reasoning_effort": "none", "verbosity": "low" }
  },
  "summary": {
    "openai/gpt-5.6-luna": { "reasoning_effort": "low", "verbosity": "low", "max_tokens": 1200 }
  }
}
```

This is an example configuration, not an evaluated recommendation. Replace model keys with the actual OpenRouter IDs you select and use only supported settings. Valid task keys are `chat`, `greeting`, `plain_chat`, `browser`, `computer`, and `summary`. Allowed fields are `reasoning_effort`, `verbosity`, and positive integer `max_tokens`; unknown fields/tasks and malformed JSON fail clearly. Reasoning accepts gateway values `none`, `minimal`, `low`, `medium`, `high`, `xhigh`, and `max`; verbosity accepts `low`, `medium`, `high`, `xhigh`, and `max`, subject to upstream support.

Greeting overrides inherit configured `chat` fields for that model, then replace explicitly supplied fields. They apply only when the existing router classifies a genuine greeting/thanks. An actionable follow-up such as “ok” after an approval question uses ordinary `chat` settings.

Other tasks do not inherit chat overrides. A primary-model override is never copied onto another fallback or vision model. Plain chat and main-agent requests validate settings for the actual vision-selected model. Configure each exact model separately when wanted. Unlisted aliases/variants can still be selected without settings; an explicit override requires an advertised catalog ID and verifiable capabilities.

## Capability validation and failure behavior

Only requests with a nonempty matching override read the public OpenRouter model catalog. It requires no API key or inference request. Concurrent lookups share one request, successful metadata is cached per process for 30 minutes, and the fetch has a five-second timeout. Metadata time is excluded from model-call timing.

Validation checks advertised parameter support, reasoning effort values, mandatory reasoning, and the advertised output limit where available. An explicit null effort list follows OpenRouter's documented “all gateway effort values” meaning; omitted effort metadata is not treated as verified support. Per-model verbosity value lists are not exposed by the metadata used here, so model/provider-specific value restrictions remain subject to the upstream API.

Validated overrides add `provider.require_parameters: true`, preventing routing to providers that silently ignore requested parameters. This can reduce the eligible provider pool and affect availability, price or latency. No provider is forced by this feature.

Malformed configuration, unavailable metadata, unlisted models and known unsupported settings produce `ModelSettingsError` before inference. They do not silently fall back to provider defaults. Summary configuration errors and explicit-settings HTTP 400/404/422 rejections are surfaced rather than hidden behind generic task-text summaries. Ordinary network failures and truncated summaries retain the existing fallback and usage metering.

Reasoning and visible output share `max_tokens` on most providers. A small cap may produce an empty/truncated answer and still incur reasoning cost. The catalog limit is an upper bound, not proof the requested output fits the remaining context. Actual task quality, fallback frequency and total cost need evaluation.

Cache capabilities remain in `prompt-cache.ts`; this JSON accepts no caching settings. Coding-agent internals and existing memory/deck/page/outbound specialist presets are outside this task-settings feature and retain their existing configuration.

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

Tests use mocked catalog and inference responses. They cover provider defaults without metadata requests, custom IDs, task isolation, greeting inheritance, mandatory reasoning, effort metadata, parameter support, output caps, malformed configuration, unlisted models, metadata failure, concurrent lookup reuse, vision selection, summary error propagation and normal fallback behavior. These are request/configuration checks, not model-quality results.

Unset `OPENROUTER_TASK_SETTINGS` and restart to return the covered request paths to provider defaults. Existing model-ID variables still control model selection. A custom override that cannot be verified must be removed or corrected; do not bypass validation by guessing support.

References: [OpenRouter model catalog](https://openrouter.ai/api/v1/models), [request parameters](https://openrouter.ai/docs/api_reference/parameters), [reasoning capability metadata](https://openrouter.ai/docs/guides/best-practices/reasoning-tokens#discovering-per-model-reasoning-options), and [strict parameter routing](https://openrouter.ai/docs/guides/routing/provider-selection#requiring-providers-to-support-all-parameters). No paid inference was run; quality, cost savings and latency improvements remain unmeasured.
