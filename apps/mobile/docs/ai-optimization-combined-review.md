# Combined optimization review

Compared `git diff 4d6e16c...HEAD` at `5d764aa`, using the local optimization plan and the user's review/approval constraints as the spec. The code-review skill's Standards and Spec axes were reviewed independently. This follow-up contains two corrections; no paid evaluation, commit, or push was performed.

## Standards

No actionable findings. Server credentials remain in `apps/api`; the shared API contract is retained. The explicit internal attachment-message role strengthens the existing type. No substantive baseline code smell warranted a change. Required typecheck/test validation is recorded below.

## Spec

1. **P2 — unknown billing scope became a known total cost.** The plan requires unknown measurements to stay unknown. `readMeasurements` correctly exposed `byok: null` when the flag was missing, but still treated account cost as the complete bill. With `{cost: 0, cost_details: {upstream_inference_cost: 0.02}}`, the offline report could count a known zero total. Corrected `totalCostUsd` to remain null unless billing scope and required components are known. Account and upstream costs remain separately reported; legacy ledger calculation is unchanged. A regression test feeds the actual event into the reporter and verifies that it is not counted as measured free usage. Explicit non-BYOK zero remains a known zero.
2. **P2 — missing planned context scenarios.** The plan called for remembered-fact corrections, mate-specific context, earlier attachment references, and a single-slide edit. The original 14 chat scenarios omitted those paths, and memory extraction scenarios cannot replace chat-context checks. Added the four missing definitions. At this review the inventory was 18 chat plus 16 specialist scenarios; subsequent audit feedback added one ordinary memory-dependent reply. The [current results](ai-optimization-results.md) track the latest inventory. Offline validation checks definitions, not model behavior.

The first finding could distort cost comparisons; the second left relevant behavioral regressions outside the proposed comparison. Both are corrected for review. Actual semantic quality and savings remain unmeasured pending an approved model comparison.

## Verification

The offline CLI check was refreshed against the same baseline and validated all 34 scenario definitions. API and mobile typechecks passed, along with all 809 API tests across 93 files and all 62 mobile tests. `git diff --check` passed. No new model, settings, or cache-policy changes were introduced by this follow-up.

Standards: 0 findings. Spec: 2 findings, both corrected; the more consequential was the unknown-total-cost calculation.
