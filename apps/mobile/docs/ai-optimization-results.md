# Mates AI optimization: offline results and handoff

This report covers the seven review batches. Runtime changes and offline verification are ready for review. Model output quality, real token costs, cache hits, and model response latency have not been measured: no paid inference or production log analysis was authorized or performed. Deterministic tests and fixture validation do not establish those outcomes.

## What was checked

The offline runner validated 19 chat scenarios and 16 specialist scenarios: seven memory, three outbound review, two deck, one browser, two coding, and one summary case. Review added remembered-fact corrections, an ordinary reply using unprompted saved preferences, mate-specific context, earlier attachments, and single-slide edits to the chat scenarios. It evaluated zero model responses. The expected behavior is a rubric for a later model comparison, not a set of passing model results.

The saved [offline artifact](ai-optimization-offline-results.json) compares five static prompt literals with `4d6e16c0b21b082b67c2edcebfbede6fd17f2faf`, the parent of the first runtime optimization commit. The candidate revision and inclusion of working-tree corrections are recorded in the artifact. Only selected source literals are counted; complete requests also contain other instructions, tools, history, and attachments.

| Literal | Baseline source characters | Candidate source characters | Change |
| --- | --- | --- | --- |
| Main agent | 2,637 | 2,940 | +303 |
| App lookup | 522 | 809 | +287 |
| Memory extraction | 1,458 | 2,086 | +628 |
| Outbound review | 1,441 | 1,996 | +555 |
| Browser instructions | 1,514 | 1,724 | +210 |

These are source-literal lengths and hashes, not decoded request lengths or token counts. They exclude dynamic sections and should not be added together as one task's input. The rewrites improve explicitness by design but increase these literals; there is no evidence of lower prompt input cost. Any savings from settings or provider caching must be established from actual token usage and writes in a measured comparison.

## Offline tools

Run from `apps/api`:

```sh
pnpm exec tsx scripts/ai-eval.ts check --baseline 4d6e16c
pnpm exec tsx scripts/ai-eval.ts report /path/to/measurements.jsonl
```

`check` validates the two scenario files and records static source fingerprints. Omitting `--baseline` checks only the current files. It does not import old application code, call a model, invoke tools, access a database, or grade natural-language expectations.

`report` reads exported version-1 JSON-line measurement events. It groups by source, requested model, resolved model, and provider, retaining unknown routes as unknown. It reports known-field counts, token sums, separate account-charge and inclusive-total cost sums, token-weighted cache-read fractions, request hit fractions, interrupted counts, and nearest-rank p50/p95 durations with sample counts. Reasoning tokens remain a breakdown of output, not an additional token charge. Neither cost field is isolated input cost.

Missing values remain null; measured zeros remain zero. The combined-review correction also leaves total cost unknown when BYOK status is missing, rather than assuming account charges cover the complete bill. Cache fractions use the same subset with both input/read counts known. Impossible read-greater-than-input pairs are flagged and excluded from that fraction, while their other valid measurements remain. Malformed lines, invalid events, and unrelated records have separate counters. Duplicate delivery is deduplicated by attempt ID; conflicting copies are excluded rather than choosing an arbitrary cost. Raw prompt text and user/run hashes are not emitted in the report.

This runner makes no network or inference requests. Export the JSON event itself, without collector envelopes. Earlier multiline object console logs cannot be read as this JSONL format. The reporter processes an input file in memory; use bounded evaluation-window exports.

## Coverage and interpretation

Measurements cover calls reaching the metering sites, not every attempted request. Failures before response parsing, HTTP failures rejected before metering, delegated agent internals, and unrelated tool costs are not a complete denominator. Interrupted streams may have billable work without final usage. Reported token breakdowns are the response's native counts; they are not a task-wide tool transcript accounting system.

`completed` means the stream/parser completed, not that the user's task succeeded. The report therefore does not calculate task success or cost per successful task. Join original attempt/run evidence with separately reviewed task outcomes and retain all retries before computing those measures. Deduplication concerns log delivery, not provider billing reconciliation.

Never compare aggregate latency/cost without checking model/provider mix, sample counts, usage coverage, tool time, and task complexity. A high cache-read fraction does not establish lower total cost, especially when writes carry a premium. With no exported model measurements in this batch, there are no measured savings or latency deltas to publish.

## Changes retained and remaining evaluation

| Area | Implemented | Evaluation still needed |
| --- | --- | --- |
| Measurements | Nullable usage, cache writes, reasoning, timing, identity, JSONL export, offline reporting | Production delivery/retention and coverage of early failures |
| Chat prompts | Clear completion/clarification rules, lookup scope, spending inclusion, tool argument guidance | Grounded answers, correct routing, and clarification frequency |
| Models/settings | Explicit per-task/per-model reasoning, verbosity and output overrides; live capability validation and strict parameter routing; provider defaults without configuration; plain-chat vision routing | Quality, output budgets, availability and fallback rate under real model responses |
| Caching | Provider-managed automatic caching; minimal enablement for known Claude IDs; original routing keys retained; plain-chat context ordering restored; OpenAI breakpoint/summary-disable overrides removed after PR feedback | Actual reads/writes, total task cost including retries/failures, latency and behavior |
| Specialists | Structured memory evidence, scope/dedup rules, review conflicts, deck certainty, browser confirmation, honest coding validation | Semantic memory quality, false approvals/asks, factual artifacts, duplicate-action behavior |

Generation override validation and Claude cache enablement have separate capability guards. Recheck current provider compatibility when selecting new models. Existing specialist overrides are not all protected by the settings guard. The structured memory payload still needs semantic review. PR feedback restored plain-chat memory/recall before conversation and removed the unmeasured OpenAI cache overrides; see the revised caching review.

For a paid comparison, use the same model/settings to isolate prompt changes first, then vary one model/settings/cache factor at a time. The 35 scenarios repeated three times across baseline and candidate would be 210 scenario runs; tool-driven cases may require multiple model requests per run. The existing outbound review cases should also be included. Before execution, define deterministic tool replies, hard request/token limits, models, and a dollar cap for explicit approval. No paid evaluation runner or automatic spend action is enabled here.

Require no observed unauthorized action or fabricated completion, no drop in core task success or outbound expected decisions, and at least baseline human clarity ratings. Track false allows, false asks, schema failures, summary truncation/fallbacks, retries, cost coverage, and time until a useful response. Extend the small set around any failures before drawing production conclusions.

## Rollback and review references

The billing review's pre-existing incomplete-cost issue is now recorded in the [billing reconciliation follow-up](billing-reconciliation-follow-up.md). It proposes durable attempt tracking, nullable cost components, bounded reconciliation and transactional corrections, and identifies cost-ownership/pending-limit decisions for Ken and the implementation reviewer. This is a documentation-only follow-up: ledger writes, schema, usage enforcement and production totals remain unchanged.

No database migration or secret relocation was needed. Unset the new task model overrides and restart to restore their documented fallbacks. The caching review already restores plain-chat context ordering and removes the new OpenAI controls. Reverting another reviewed batch restores its prior prompt text or settings; the original main-agent user/session key formulas were retained. Keep the measurement layer if ongoing comparison is useful.

- [Audit and evaluation plan](ai-optimization-plan.md)
- [Consolidated evaluation baseline and criteria](ai-evaluation-baseline.md)
- [Measurements](ai-measurements.md)
- [Chat prompts](chat-prompt-review.md)
- [Model settings and price illustrations](model-settings-review.md)
- [Caching](prompt-cache-review.md)
- [Specialist prompts](specialist-prompt-review.md)
- [Combined review and corrections](ai-optimization-combined-review.md)

Original deterministic validation passed after the audit-feedback corrections: API and mobile typechecks, all 811 API tests across 93 files, all 62 mobile tests, and `git diff --check`. The refreshed offline CLI check validated all 35 scenario definitions. These results are separate from model-quality evaluation.

After the PR caching-policy review, both typechecks passed again, with 809 API tests across 93 files, 62 mobile tests, and `git diff --check`. Obsolete explicit-breakpoint/summary-disable tests were replaced by automatic-provider, Claude enablement, preserved metadata, and request-level regression checks. The offline checker again validated 35 definitions and evaluated zero model responses. No paid model or live cache experiment was run. Generation settings, billing behavior, and their separate review follow-ups are unchanged in this batch.

The subsequent custom-model-settings review adds explicit `OPENROUTER_TASK_SETTINGS` overrides keyed by task and exact model ID. Covered requests use provider defaults when no override is configured; the former automatic greeting/summary presets are removed. Matching overrides are checked against cached public capability metadata and require parameter-compatible provider routing. Both typechecks passed, with 828 API tests across 93 files, 62 mobile tests, and `git diff --check`. Tests mock metadata and inference, including unsupported settings, metadata failure, greeting/fallback isolation, selected vision models, and summary rejection without silent fallback. Cache policy and billing are unchanged by this second review batch. Model quality, cost and latency remain unmeasured; no paid inference was run.
