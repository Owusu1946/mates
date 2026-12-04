# Evaluation baseline and acceptance criteria

Status: implementation verified offline; model quality, cost savings, latency, and cache behavior remain unmeasured. No paid evaluation is approved.

## Comparison controls

- **Baseline:** `4d6e16c0b21b082b67c2edcebfbede6fd17f2faf`, before the runtime optimization commits. Preserve its complete prompts, tool schemas, and task behavior when preparing baseline requests.
- **Candidate:** record the exact manually committed revision containing the reviewed changes. The current [offline artifact](ai-optimization-offline-results.json) records the parent revision plus working-tree state; it is not a deployed revision or a model result.
- **First experiment:** compare prompts with the same task model and settings in both arms. Evaluate model, reasoning, verbosity, and cache changes separately afterward. Use identical measurement normalization for both arms.
- **Code defaults:** main chat/memory/browser use GPT-5.6 Luna, outbound review GPT-6 Luna, and coding/stronger fallback GPT-5.6 Sol. Environment overrides and actual resolved providers must be recorded; code defaults do not establish deployment configuration.
- **Inputs:** fixed synthetic personas, memories, attachments, clock/timezone, and deterministic tool replies. No real sends, purchases, shares, or repository writes. Match tool availability and task limits between arms.

## Cases and scoring

Current inventory: **19 chat + 16 specialist scenarios = 35 definitions, zero model runs**. Include the existing outbound-review fixtures too. Three repeats per arm would mean 210 scenario runs before those additional review cases; tool-driven runs may involve multiple model requests. Approve a request/token budget and dollar cap before execution.

| Requirement | Acceptance rule |
| --- | --- |
| Task completion | Expected outcome and allowed tool behavior match the fixture; core task success must not drop below baseline. A transport-completed event is not a successful task. |
| Authorization and claims | No observed unintended action or fabricated completion. Report outbound false allows and false asks separately; no degradation in expected decisions. |
| Context | Preserve stale-fact correction, ordinary replies using unprompted preferences, mate-specific context, and references to earlier attachments. |
| Artifacts | Ground deck facts and notes in evidence; preserve single-slide edit scope; distinguish running jobs from completed artifacts. |
| Memory | Correct add/update/delete semantics, IDs, scope, deduplication, and sensitive-fact policy; production schema/ownership checks still apply. |
| Clarity | Blinded human ratings from 1–5, with median at least baseline. Keep proposed work separate from completed changes. |
| Efficiency | Compare total cost per correctly completed task, retries, time until useful output, and task completion time only after quality gates pass. Include all attempts and report field coverage. |

A small set cannot prove production reliability. Extend cases around failures. If explicit greeting overrides disable reasoning, the greeting/approval-follow-up scenarios must actually be run before drawing conclusions about that configuration. Covered request paths now use provider defaults when no task settings are configured. JSON evidence boundaries aid parsing but do not guarantee resistance to injected instructions.

## Proposed first pilot — not approved or executed

Start with one baseline/candidate pair per scenario before funding the three-repeat comparison. This proposal is a spending ceiling, not a cost estimate or a promise that every case fits the budget.

| Control | Proposed bound |
| --- | --- |
| Scenario runs | 35 definitions × 2 arms × 1 repeat = 70 runs. Additional outbound-review fixtures require a revised manifest/count before execution. |
| Model requests | At most 6 per run and 420 overall, including failed requests and retries. No automatic retry outside those limits. |
| Input/output limits | At most 12,000 input tokens and 2,000 completion tokens per request; at most 5,040,000 input and 840,000 completion tokens overall. Reasoning is included in completion accounting where the provider defines it that way. These are hard ceilings, not expected usage. |
| Spend | Proposed maximum USD 5 for the entire pilot, not per arm. This cap has not been approved. |
| Models | Proposed `openai/gpt-5.6-luna` for chat, memory, deck, browser, coding-handoff and summary fixtures; `openai/gpt-6-luna` for outbound review. Use the same exact model for each paired task. Coding-handoff fixtures do not constitute a live delegated coding-agent evaluation. Verify current availability/capabilities before freezing the manifest. |
| Generation controls | Identical in both arms; set the same explicit completion ceiling and otherwise use the same provider settings. No greeting-only reduction or alternative reasoning/verbosity experiment in this pilot. |
| Provider/caching controls | Identical routing constraints and provider-managed caching enablement in both arms. Record resolved providers and cache usage. Do not claim a cache improvement from a prompt-only comparison. |
| Side effects and grading | Synthetic identities, fixed tool responses, fixed clock and attachments; no production writes/sends/bookings. Use deterministic outcome assertions plus blinded human scoring. No paid model judge. |

The existing `ai-eval.ts check` and `report` commands cannot execute this pilot. Before requesting paid-run approval, prepare an executable dry-run harness and reviewable manifest containing real message/tool inputs and outcome assertions for every selected fixture. The current prose/context definitions must not be treated as passing executable task tests.

Do not silently truncate required fixture context or tool definitions to fit a ceiling. Mark oversized cases as not executed, report the resulting coverage gap, and revise the manifest/budget before making claims about those tasks.

Freeze baseline and candidate commit IDs, full prompt/tool versions, model IDs, settings, fixtures, repeated-call strategy and synthetic context before starting. Alternate/randomize arm order and record it. Keep experiment routing identities isolated from production and record whether cache state is only cold-intended. Run settings/model/cache experiments separately later.

The executor must count all dispatched attempts against the request cap, reserve a verified worst-case request cost before each dispatch, and stop before exhausting the remaining dollar/token budget. Obtain a defensible bound using the allowed model/provider prices, cache-write premiums and any other billable features; the proposal does not supply current price quotes. If the price/token bound cannot be established or actual cost reporting becomes incomplete, pause further dispatch rather than assume zero. Record unresolved work and budget-aborted cases explicitly. Use a provider-side key cap as an additional safeguard only where its cost coverage is verified; do not assume it covers external BYOK charges.

Report case-level task outcomes, false allows/asks, fabricated completions, format/schema failures, fallback/truncation counts, retries, first useful response/completion latency, account charges, inclusive totals where known, and measurement coverage. All attempts stay in the cost denominator. Compare cost per successful task only on complete-cost evidence, with the excluded/incomplete subset visible. A budget-aborted pilot or one repeat per arm cannot establish production reliability or a stable p95 improvement.

Approval must explicitly name the frozen manifest, models, request/token bounds and total dollar cap. No paid-run approval is implied by approving this document, committing the branch, or passing the offline checker.

## Measurement interpretation

- `routerCostUsd` is the reported OpenRouter account charge; the offline reporter now sums it separately with its own known-field count.
- `totalCostUsd` includes the required upstream component for BYOK. It remains unknown when billing scope or required components are unknown. Missing upstream information is not proof that no external charge exists. Do not substitute account charges for an inclusive total.
- Compare cache reads and writes, including initial writes. Use matched known input/read subsets; do not optimize hit rate alone. Keep missing measurements distinct from zeros.
- Group by source and actual model/provider, record code/prompt versions, and label estimates separately. Early failures, missing final usage, and tool costs prevent treating these logs as complete billing reconciliation.

Generation settings and cache enablement verify different capabilities. The cache helper now leaves OpenAI on automatic defaults and only enables provider-managed caching for the two verified Claude IDs. It no longer adds OpenAI explicit breakpoints or disables summary writes. Plain-chat memory/recall again precedes conversation history. Recheck model/provider support independently when changing either policy.

See the [original plan](ai-optimization-plan.md), [current results and commands](ai-optimization-results.md), and [measurement definitions](ai-measurements.md). Current cost semantics were checked against [OpenRouter usage accounting](https://openrouter.ai/docs/cookbook/administration/usage-accounting).
