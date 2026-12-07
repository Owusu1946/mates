# MAT-09: performance measurements and baseline

The app already records model request duration, first-token latency, token/cache/cost coverage and durable-run timestamps. This change adds opt-in provider and client observations, plus an offline stage report. It does not establish a production baseline or claim faster responses.

## Capture status — 5 December 2026

| Evidence | Observed result | Limit |
| --- | --- | --- |
| API validation | Typecheck; 931 tests across 102 files | No live provider/model calls |
| Mobile validation | Typecheck; 77 tests; iOS Metro export | Development build, no native rebuild |
| Timer/report smoke | 90 valid events; 18 stage/outcome groups; no malformed or invalid events | Five artificial 5 ms delays per stage/outcome; not app latency |
| Read-only simulator profile | 27.98 s; 34 React commits; 9 at least 16 ms; 14,202 captured fibre renders | One exploratory development capture, not a repeatable production percentile |
| Largest React mount batch | 1,080.99 ms; composer reported 1,016.15 ms self time | Lazy loading, JS compilation and profiler work may inflate it |
| History mount batch | 346.48 ms, including 30 chat messages | Data-dependent; not a controlled long-chat benchmark |
| Native profile | Three microhangs: 386, 328 and 349 ms | Combined report found no React commit-window match; causality unproven |
| First device attempt | App exited; crash in `RNSVGTSpan getLinePath:context:` | An earlier crash before profiling has the same stack; regression origin unproven |
| Live model/provider, cold/warm, slow network, physical devices | Unmeasured | Needs a controlled run and an explicitly approved paid-request budget |

The initial navigation attempt lost its Hermes session, so its native hangs are excluded from the baseline. The second capture opened an existing chat without sending a prompt. Its report is useful for choosing an investigation, not asserting a root cause. The profiler's global React Compiler flag and per-component compiler labels disagree; verify component compilation before proposing memoisation.

Raw profiles, screenshots, account-specific flows and crash reports stay outside the repository because they can contain message text and personal information. Only these numerical observations and the anonymous timer report are committed. The saved flow needs selector recovery: the accessibility tree was stale, native discovery included hidden drawer content, and the recorder kept coordinate taps. A `chat-screen` wait explicitly failed; an app-scoped composer check passed. Treat the attempted replay as a diagnostic, not a portable passing regression test.

## Metric boundaries

| Measurement | Starts / ends | Meaning |
| --- | --- | --- |
| Existing OpenRouter `durationMs` / `firstTokenMs` | Model request / response or stream completion; first content delta | One model attempt, not whole-task latency |
| Existing `run_timings` | Submit, claim, setup, first token, first saved text, first stop, reported client text | Reuse existing rows; first observation wins across retries/resumes |
| `provider_call` | Immediately around Composio execution | Includes SDK/network overhead, excludes permission review; not provider-internal time |
| `rides_lookup` | Ride argument handling through lookup result | Includes place resolution; clarification is `waiting`, returned errors are `error`; never a booking |
| `reminder_write` | Reminder tool/write operation | A persisted reminder or returned tool error |
| `document_build` | After eligible build row is loaded / persisted ready state | Initial page/deck build, excluding queue wait, subsequent edits and notification delivery |
| `client_first_text` | Send tap / first text layout plus next animation frame | Existing authenticated client acknowledgement, emitted only when first saved |
| `send_first_useful` | Send tap / text layout or next frame after useful card commit | Ignores progress, speaker, consult, handoff and running-build cards; includes interactive waiting cards |
| `send_terminal` | Send tap / terminal SSE or polling snapshot consumption | `waiting`, `error`, `cancelled` and `ok` separate; not final document readiness |
| `navigation_layout` | Shared inbox row tap / next frame after chat shell layout | Shell appearance, not history hydration, interactivity or native cold startup |

Client frame/layout events approximate rendering; they do not prove pixel presentation or viewport visibility. Recovered runs without a local send start have unknown client duration and emit no fabricated sample. Samples are memory-only, capped at 20 runs and expire after ten minutes. A terminal event can arrive before the useful card frame, so the two observations remain independent.

Provider dimensions are fixed categories: email, calendar, places, document, task, discovery or other. Mixed batches and approved meta-tool calls without a classified slug remain `other`. Plan-action spans currently have no run reference. Child-agent IDs, durable delegation IDs and artifact IDs can differ: only join hashes known to share the same source ID.

`ok` on provider observations follows the existing application's failure classifier. This branch does not change that classifier or add retries. Merge the provider-recovery work carefully to keep both the improved failure handling and these timer boundaries.

## Opt-in capture and offline report

No new endpoint, telemetry service, dependency or database migration is added. There are no extra mobile HTTP requests. The existing first-text acknowledgement remains in place.

For an API/worker capture, set these variables in the intended environment, then restart that process:

```sh
PERFORMANCE_LOGS=1
PERFORMANCE_COHORT=development
```

Use `PERFORMANCE_COHORT=release` only for the release environment being measured. Unknown values become `unknown`; setting the cohort does not turn logging on. Existing OpenRouter measurements keep their current logging behaviour.

For an intentional mobile capture, launch Metro/build with `EXPO_PUBLIC_PERFORMANCE_LOGS=1`. Expo inlines that flag; re-export/rebuild when changing it. Client JSONL goes to the local console, with cohort selected from `__DEV__`. This flag is public configuration, never a secret. Remove it after capture. Opt-in client emission was checked by unit tests and bundling; the recorded simulator profile used the existing Metro session with additional logging disabled.

Export only structured `app_performance` / `openrouter_measurement` JSON objects into a private JSONL file. Metro or platform log prefixes must be removed before reporting. Do not commit raw logs. The new event whitelist contains a random sample UUID, SHA256 reference or null, fixed dimensions, outcome and elapsed milliseconds. It excludes requests, prompts, messages, provider outputs, raw user/run IDs, addresses and error text. Hashes are pseudonymous correlation data, so restrict retention/access to the export.

From `apps/api`:

```sh
pnpm exec tsx scripts/performance-report.ts /private/tmp/capture.jsonl

# Optional network-free check: these delays are deliberately artificial.
pnpm exec tsx scripts/performance-smoke.ts > /private/tmp/timer-smoke.jsonl
pnpm exec tsx scripts/performance-report.ts /private/tmp/timer-smoke.jsonl
```

The report separates cohort, layer, stage, flow and outcome; reports sample coverage and nearest-rank p50/p95; rejects extra fields; deduplicates sample UUIDs; and excludes conflicting duplicates. It reuses the existing model usage report with nullable token/cost/cache semantics. Model logs have no cohort field, so capture one environment and experiment per input file. Provider/client/model durations overlap and must not be added. Errors and cancellations have their own duration distributions; they are not successful-task latency.

[The committed smoke report](performance-smoke-2026-12-05.json) records the actual observed timer durations. Its model sample count is zero; unknown cost and cache values remain null. No inference about cache savings or provider speed follows from it.

## Reuse the durable timing table

Ken can run the following read-only summary in the authorised environment after agreeing a capture window. It has not been run against production. No request bodies or identities are exported. Replace the fixed window before use.

```sql
WITH observations AS (
  SELECT d.status, v.metric, v.ms
  FROM run_timings t
  JOIN delegations d ON d.id = t.delegation_id
  CROSS JOIN LATERAL (VALUES
    ('queue_ms', extract(epoch FROM t.started_at - t.submitted_at) * 1000),
    ('setup_ms', extract(epoch FROM t.setup_done_at - t.started_at) * 1000),
    ('first_token_ms', extract(epoch FROM t.first_token_at - t.submitted_at) * 1000),
    ('first_saved_text_ms', extract(epoch FROM t.first_text_at - t.submitted_at) * 1000),
    ('first_stop_ms', extract(epoch FROM t.done_at - t.submitted_at) * 1000),
    ('client_first_text_ms', t.client_first_text_ms::numeric)
  ) v(metric, ms)
  WHERE t.submitted_at >= timestamptz '2026-12-05 00:00:00+00'
    AND t.submitted_at < timestamptz '2026-12-06 00:00:00+00'
)
SELECT status, metric, count(*) AS samples,
       count(*) FILTER (WHERE ms BETWEEN 0 AND 86400000) AS known,
       percentile_disc(0.50) WITHIN GROUP (ORDER BY ms)
         FILTER (WHERE ms BETWEEN 0 AND 86400000) AS p50_ms,
       percentile_disc(0.95) WITHIN GROUP (ORDER BY ms)
         FILTER (WHERE ms BETWEEN 0 AND 86400000) AS p95_ms
FROM observations GROUP BY status, metric ORDER BY status, metric;
```

Server timestamps can cross worker clocks. Negative or implausible durations remain unknown. `done_at` is the first stop and can be a pause; current delegation status may reflect a later resume. This query cannot establish final action completion after an approval or handoff. Do not join model `refHash` to a delegation just because both are UUID-based.

## Controlled baseline still required

Record build SHA, API/worker/mobile versions, platform/device, environment, transport, connection state, history size, model and settings in a separate private capture manifest. Keep those fields out of free-form telemetry. Choose a test account and reversible actions with no real recipients.

Use at least 30 samples per comparable flow/condition for an initial distribution; report the actual sample count and treat small p95 samples as exploratory. Separate first launch from later launches, empty from long history, SSE from polling recovery, normal from throttled network, connected from expired accounts, and completed from waiting/failure/cancellation. Capture a release simulator and a representative physical device before setting product targets. Run the same recorded path each time; repair and replay selectors before comparing profiles. Do not infer a percentage improvement from one capture.

Representative tasks once a budget and test resources are approved:

1. Chat: “Explain how a leap year works in two sentences.” Measure text and useful-content timing separately from model first token.
2. Email/calendar: “Find the latest test invoice in my test mailbox and list tomorrow's test events. Do not change anything.” Separate discovery, provider reads and final answer.
3. Places/rides: “Show ride options from Osu to Accra Mall in Ghana.” Measure place resolution/lookup and useful card; no booking.
4. Document: “Create a three-section page explaining our test project's release checklist.” Measure saved artifact readiness separately from chat completion; this creates a test artifact.
5. Failure/recovery: repeat a read with a deliberately expired test connection, then interrupt a test lookup. Preserve error, waiting and cancelled outcomes; never repeat a write to generate a timing sample.

Keep model/settings fixed for the first comparison. Then vary one factor at a time. Use existing OpenRouter cache read/write coverage and nullable cost totals; do not assume missing usage means free. Define a dollar cap and stop conditions before any paid run.

## Notes for Ken and MAT-10

- Merge/rebase the shared chat files alongside #233 (activity timeline), #241 (provider recovery), #242 (lookup scope) and #243 (action receipts). Preserve their checkpoints, cancellation behaviour, card metadata and richer classifications. Re-run both suites after integration.
- Existing model/cache telemetry is already present on this main baseline; the relevant usage/report files match the model-cache branch. No cherry-pick of the whole old branch is needed for these measurements. Billing semantics are unchanged.
- Deploy API and worker together, opt into a short capture window, and collect mobile console data separately. Roll back additional measurements by removing the flags; rebuild the mobile bundle to change its inlined flag.
- Investigate chat mount/hydration and the SVG crash before treating them as optimisation targets. The combined profiler could not attribute the native microhangs to React commit windows. Raw leak data was unavailable; “0 leaks” in a generated report is not proof of no leak.
- Before MAT-10 changes, obtain a repeatable release baseline. No model/settings/cache policy changes or runtime speedups are part of this PR. MAT-09 remains **in progress** until representative live/device baselines are captured.
