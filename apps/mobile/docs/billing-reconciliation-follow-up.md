# Follow-up: preserve incomplete OpenRouter costs and reconcile usage

**Status:** planned, documentation only. No billing code, schema, enforcement policy, migration or live reconciliation has changed.

**Origin:** [PR #196 billing review](https://github.com/Owusu1946/mates/pull/196#issuecomment-7410639451). Suggested implementation branch: `fix/usage-cost-reconciliation`. This document is the local follow-up record; no external issue has been created.

## Confirmed problem

The nullable analytics path correctly preserves unknown costs. The older billing path does not:

- [`readUsage`](../../api/src/usage/openrouter.ts) defaults missing costs/tokens to zero and treats missing `is_byok` as false in its cost formula.
- `meterOpenRouter` skips the ledger when usage is absent, but an empty usage object reaches `recordUsage` as zero cost.
- [`usdToMicros` and `recordUsage`](../../api/src/usage/record.ts) also normalize missing/invalid amounts to zero. Passing an analytical null into those functions is not a fix.
- [`usage_events`](../../api/src/db/schema.ts) requires a numeric cost. The same write updates session/week windows and daily totals. `ON CONFLICT (idempotency_key) DO NOTHING` prevents duplicates, but also prevents a later complete record from correcting an earlier incomplete one.
- Measurement `attemptId` is generated at observation time and is not an upstream generation ID. Existing logs alone cannot reliably reconcile all attempts, early failures or missing final stream usage.

These behaviors predate the PR's nullable measurement additions. They can understate complete costs; the amount of production undercount has not been measured.

| Response evidence | Current ledger behavior | Required distinction |
| --- | --- | --- |
| No usage object | No ledger event | Attempt may still need cost reconciliation. |
| `{}` | Zero-cost event | Cost and billing scope unknown. |
| `{cost: 0, is_byok: false}` | Zero-cost event | Reported zero account charge, unlike missing cost. |
| `{cost: 0.001, is_byok: true}` | 1,000 micro-dollars | Known account component; upstream cost and inclusive total unknown. |
| `{cost: 0.002}` | 2,000 micro-dollars | Account charge known; BYOK scope/inclusive total unknown. Preserve the known component. |
| `{cost: 0, cost_details: {upstream_inference_cost: 0.02}}` | Zero | Upstream component known; ownership/billing scope unresolved. |
| `{cost: 0.001, is_byok: true, cost_details: {upstream_inference_cost: 0.02}}` | 21,000 micro-dollars | Both components known; whether both affect plan limits is a separate policy decision. |

## Decisions Ken and the implementation reviewer must settle

1. **Allowance cost basis.** The [existing usage plan](../../../docs/plans/usage.md) defines budgets as cost to Mates, not customer payments. Distinguish OpenRouter account charges, externally paid upstream costs, and the amount eligible for plan-limit accounting. Establish who owns a BYOK credential before counting its upstream cost. Do not automatically debit a user's allowance for a cost paid directly by that user, or exclude an upstream cost paid by Mates. Keep inclusive analytical totals separate from this entitlement policy.
2. **Pending-cost policy.** Decide the bounded provisional reservation, maximum pending exposure per user, unresolved timeout/escalation, and behavior when no safe estimate exists. An unresolved request cannot silently become free, but changing today's fail-open enforcement requires an explicit product/release decision.
3. **Window attribution.** Decide how the first pending attempt opens a session/week window. Subsequent reconciliation must use the original attempt's plan, UTC accounting day and window instances, not whichever windows happen to be active later.
4. **Reconciliation access and bounds.** Confirm backend credentials, generation metadata availability/retention, retry limits, rate limits and operational ownership. No provider read is assumed to recover every missing cost.

These decisions are prerequisites to enforcing a new billing policy. The design below is a proposal, not an enabled policy or a change to plan prices.

## Proposed implementation

### Preserve attempts and separate facts from postings

Introduce a durable attempt record for each authenticated direct Chat Completions request, created before dispatch. Start with this metering path; delegated coding internals, embeddings, voice and third-party tool charges need their own adapters later.

Store a stable attempt ID, task/run linkage, requested/resolved model/provider, occurrence time, original plan/window attribution, credential-owner reference where available, and upstream generation ID when received. Keep nullable account/upstream amounts, nullable BYOK scope, evidence source, cost-basis version, and reconciliation status. Preserve original reported decimal amounts or equivalent precise normalized evidence; define deterministic micro-dollar rounding.

Use explicit states:

- `pending`: no sufficient cost evidence yet.
- `partial`: one or more components are known; required evidence remains missing.
- `settled`: all components required by the selected cost basis are verified, including a legitimate reported zero.
- `unresolved`: bounded reconciliation attempts exhausted or no safe correlation exists; missing costs remain unknown.

Estimates and reservations remain separately labelled, versioned values. They must not overwrite measured components or be reported as confirmed charges. A known account charge remains available even when an inclusive total is unknown.

### Correlate safely and reconcile only existing attempts

Capture the generation ID from response/chunk metadata as early as possible. Duplicate observation delivery reuses the same attempt. A new upstream request, including a real retry, receives its own attempt ID because it can incur a separate charge.

A bounded worker can retrieve generation metadata using the captured ID and the appropriate backend credentials. Merge only verified cost/identity fields, with documented precedence for later authoritative corrections and an audit trail for conflicting evidence. Reject cross-account or mismatched generation associations. Do not fetch stored prompts/completions to reconcile costs.

Handle delayed metadata, 404, rate limits, auth failures, cancelled streams and provider outages explicitly. Retry with bounded backoff; persist retry state and an unresolved reason. If there is no generation ID or another authoritative correlation, keep the attempt unresolved. Never replay inference merely to recover its bill, or guess matches from timestamps/token counts.

### Apply corrections exactly once

Keep immutable, uniquely identified cost postings associated with an attempt and reconciliation version. Whether implemented as a new posting table or an extension of the existing journal, the writer must support audited signed corrections and transactional aggregate updates.

Compute each adjustment against the amount already posted for that cost basis. Replaying the same reconciliation version must do nothing. A newly known component adds only the missing delta; an authoritative downward correction must be representable. Do not reuse the current positive-only normalizer for signed adjustments, reinsert a complete amount under a fresh key, or expect the current duplicate-key no-op to update a prior row.

Update the posting, original UTC daily bucket, relevant original window instance and pending reservation atomically. Release/replace reservations in the same transaction as settlement. An expired window's correction belongs to history and must not unexpectedly debit a new window. Preserve the original plan when the user changes plans before settlement. Count request events once; adjustments are not new inference attempts. Token corrections must also avoid duplicate increments.

Retain the existing writer for unaffected providers until equivalent behavior is verified. Do not change all billing sources in one rollout.

During shadow comparison, proposed postings must not also debit production aggregates. At cutover, select one writer per enabled cohort/attempt. Where an attempt already has a verified legacy contribution, link that contribution and apply only the difference; never post the full amount through both writers. Rollback/replay must preserve this ownership boundary.

### Usage limits and incomplete reporting

Under the approved pending policy, admission can consider settled eligible usage plus outstanding provisional reservations. Reservations need a verified bound or an explicitly selected risk policy; missing telemetry is not a zero-cost estimate. Concurrent admission must not reserve the same remaining allowance independently.

Keep reported confirmed amounts distinct from reserved/estimated exposure in diagnostics and any API/UI changes. Preserve the current usage contract unless a compatible extension is deliberately introduced. Reports should show pending/unresolved counts, age, known-cost coverage and reconciliation failures. Do not label incomplete totals as complete billing reconciliation.

An outage must not silently switch to a new fail-open or fail-closed behavior. Preserve current production behavior during shadow validation, and enable the approved policy only through a staged release.

## Acceptance criteria and regression matrix

| Case | Required result |
| --- | --- |
| Missing usage, empty object, null/invalid/negative/nonfinite cost | Durable incomplete attempt; unknown is not a confirmed zero. Invalid evidence is rejected/flagged. |
| Explicit zero with known required scope | Settled zero for that cost basis; distinguish it from missing evidence. |
| BYOK missing account/upstream amount or missing BYOK scope | Preserve each known component and keep the relevant total incomplete. |
| Known account charge with unknown inclusive total | Account reporting remains available; entitlement follows the selected ownership/cost policy. |
| Interrupted stream before/after usage or generation ID | Retain received evidence; reconcile by verified identity when possible; otherwise remain unresolved. |
| HTTP failure or transport loss after possible upstream work | Record attempted work without claiming either a free request or a confirmed charge. |
| Duplicate final event, replayed worker job, concurrent workers | One attempt/posting per identity/version; no duplicate window/daily/event/token increments. |
| Actual inference retry | Separate attempt; aggregate all billable attempts for task cost. |
| Partial → settled, repeated settled evidence, downward correction | Apply only the change once; reservation replacement and signed corrections are atomic. |
| Day rollover, expired windows, plan change | Correct original buckets/attribution; do not charge a new allowance window for an old attempt. |
| Metadata unavailable, 404/429/auth error, missing ID, conflicting evidence | Bounded retries and observable unresolved state; no guessed correlation or inferred zero. |
| Concurrent pending requests and reconciliation | Admission/reservation/settlement obey the approved exposure limit without races or leaked reservations. |
| Crash or database failure between stages | Transactional posting/aggregate consistency; durable retry or observable failure, never silent loss. |
| Historical zero-valued records | Do not assume they were free or incomplete. Reconcile only where retained evidence supports identity and cost. |
| Existing providers, enforcement modes and user-facing usage API | No accidental change to their accounting, limits or response contract. |
| Shadow/active cutover, old/new writer overlap, rollback | One effective contribution per attempt; no duplicate debit when moving between writers. |

Required invariants: journal totals equal confirmed aggregate contributions; settled eligible usage and pending reservations are not double-counted; unknown components remain recoverable as unknown; replay changes neither totals nor event counts. Integration tests must exercise the database transaction and concurrent reconciliation, not only mocked arithmetic.

## Implementation and rollout sequence

1. Agree on cost ownership, pending exposure and window-attribution policies above. Inventory caller idempotency keys and generation-ID availability.
2. Add an additive schema migration, nullable normalization and durable attempt capture in shadow mode. Leave current enforcement unchanged.
3. Implement the bounded reconciliation worker, versioned adjustment writer, original-bucket attribution and invariant checks. Test with synthetic provider responses and a staging database.
4. Compare old and proposed totals, missing-field coverage, pending exposure, unresolved age and aggregate consistency. Investigate discrepancies before enforcing limits.
5. Obtain release approval for the selected allowance/pending policy; stage enablement and monitor it. Disabling reconciliation/enforcement must preserve evidence and stop new adjustments safely, not delete history or reapply postings.

No migration, authenticated provider lookup, backfill or production enforcement change is authorized by this documentation batch. Existing historical records may lack evidence and cannot all be reconstructed. Success is correctness and visible coverage, not an assumed recovered-dollar amount.

## References

- [PR review request](https://github.com/Owusu1946/mates/pull/196#issuecomment-7410639451)
- [Current nullable measurements and coverage](ai-measurements.md)
- [Current usage budgets and enforcement](../../../docs/plans/usage.md)
- [OpenRouter usage accounting](https://openrouter.ai/docs/cookbook/administration/usage-accounting): distinguishes account charges and upstream cost evidence.
- [Generation metadata API](https://openrouter.ai/docs/api/api-reference/generations/get-generation): authenticated lookup by generation ID, with usage/cost metadata. Verify completeness, access and availability for the actual request path before implementing reconciliation.
- [OpenRouter BYOK](https://openrouter.ai/docs/guides/overview/auth/byok): upstream billing and account charges are separate concerns; deployment-specific credential ownership still needs confirmation.
