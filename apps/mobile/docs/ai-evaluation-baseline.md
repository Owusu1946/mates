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

## Measurement interpretation

- `routerCostUsd` is the reported OpenRouter account charge; the offline reporter now sums it separately with its own known-field count.
- `totalCostUsd` includes the required upstream component for BYOK. It remains unknown when billing scope or required components are unknown. Missing upstream information is not proof that no external charge exists. Do not substitute account charges for an inclusive total.
- Compare cache reads and writes, including initial writes. Use matched known input/read subsets; do not optimize hit rate alone. Keep missing measurements distinct from zeros.
- Group by source and actual model/provider, record code/prompt versions, and label estimates separately. Early failures, missing final usage, and tool costs prevent treating these logs as complete billing reconciliation.

Generation settings and cache enablement verify different capabilities. The cache helper now leaves OpenAI on automatic defaults and only enables provider-managed caching for the two verified Claude IDs. It no longer adds OpenAI explicit breakpoints or disables summary writes. Plain-chat memory/recall again precedes conversation history. Recheck model/provider support independently when changing either policy.

See the [original plan](ai-optimization-plan.md), [current results and commands](ai-optimization-results.md), and [measurement definitions](ai-measurements.md). Current cost semantics were checked against [OpenRouter usage accounting](https://openrouter.ai/docs/cookbook/administration/usage-accounting).
