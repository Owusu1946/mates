# Chat activity timeline: implementation and QA

This implements MAT-03 for mobile chat. It extends the existing workflow card and durable run stream. The iOS call Live Activity changes are a separate feature/PR.

## Behaviour

- A compact line shows the server-reported stage and elapsed time. It expands while running or after an outcome to show the recorded stages in order.
- Queued, running, waiting, completed, failed and cancelled come from the durable run. A generic “Working on your request” row does not invent provider stages.
- Earlier announced stages say “Reported”: starting another stage is not proof that an earlier provider operation succeeded. Explicitly completed stages retain their completion state.
- Waiting pauses the displayed clock at its recorded timestamp. Resumed segments retain their earlier stages and elapsed-time origin; replayed snapshots do not duplicate them. Elapsed time is wall time, including a waiting interval once a run resumes, not measured model execution time.
- Local cancellation initially says “Stopping…” until the server confirms it. A transport error says “Status unavailable”; the server may still be working. Stop failures propagate after bounded retries instead of claiming success.
- Dates are validated. Missing/invalid dates suppress the duration rather than showing NaN or inventing a time.
- The clock updates once per second only for active rows while the app is foregrounded. Dots run on the UI thread and become still with Reduced Motion.
- Tracked activity stays visible in quiet mode. Legacy generic filler remains suppressed; approval, connection and specialist cards retain their existing controls.
- Accessibility exposes an expanded/collapsed button, stage outcomes and elapsed time in the focus hint. The ticking duration is not a live announcement.

## Automated verification

Run from each workspace:

```sh
cd apps/api
pnpm typecheck && pnpm test

cd ../mobile
pnpm typecheck && pnpm test
```

Validated on 2026-12-05:

- API: 892 tests across 97 files; typecheck passed.
- Mobile: 89 tests; typecheck passed.
- iOS production bundle export passed.
- These totals were rechecked after the collaborator’s `main` merge (`a624b12`). The feature-only checkout had previously passed 778 API tests and 78 mobile tests. Dependencies were synced with the frozen lockfile; no lockfile change was needed.
- Regression coverage includes waiting/failure/cancellation, replay idempotence, resumed segments, elapsed-time continuity, quiet mode, and malformed/missing timestamps.
- The real background-chat generator is tested against local SSE and polling fixtures: stream closure, waiting recovery and cancellation at an unchanged cursor. Stop is tested with repeated 503 responses and must report failure after three attempts.

These checks use local transports and fixtures. They do not run paid model calls or demonstrate production-provider success.

## Argent simulator observations

Used the production `ActivityLine` in a temporary preview inside the running iPhone 16 Pro app. The preview was labelled “Local QA fixture · no provider request”; existing chat data was not changed or uploaded.

Observed:

- Running timer advanced from its timestamp origin; the row expanded via touch and exposed the stage list in accessibility inspection.
- Queued, waiting, completed, failed, cancelled, stopping and status-unavailable labels were visible through accessibility checks.
- Waiting showed its connection guidance and retained stage details; terminal clocks displayed their recorded durations.
- Light and dark examples fit the simulator screen without horizontal overflow.
- Preview and debugger overrides were removed; the app was restarted normally afterward.

Screenshots are attached to the PR. They show component states using fixtures, not a live provider execution. A native shared-object warning was captured during the temporary preview session; there was no corresponding activity-render failure in the screenshots. Its source was not established, so this session is not evidence of a clean device-wide console.

## Release notes for Ken

Deploy both the API and the background worker with this branch. They must emit and persist the same enriched activity state for live updates and restored history. The contract fields are additive; no database migration or new native dependency is introduced.

Mobile does not require a native rebuild specifically for this feature; use the normal compatible-runtime release pipeline. This does not change the native-build requirement of the separate call Live Activity PR.

Desktop/web presentation is outside this mobile UI change. Older clients can receive the additive cards; this QA does not establish their full rendering behaviour for the richer step outcomes.

Before release, verify on physical iOS and Android with the matching API/worker deployment:

1. “Check my calendar for tomorrow.” Expand the line while working. Confirm that reported stages match actual provider events and the clock advances.
2. Ask for a task requiring a disconnected integration. Verify waiting and the real connection/approval controls, then resume and check that previous stages remain and the clock origin does not reset.
3. “Compare these sources and summarise the differences.” Leave the chat, reopen it, background the app and return. Interrupt connectivity; verify recovery without duplicate history or an invented failure.
4. Stop a long-running task. Confirm the request reaches the server, “Stopping…” becomes “Stopped,” and later history remains cancelled. Simulate cancellation endpoint failure and confirm the error is visible.
5. Induce a provider failure and a worker timeout. Check the failed outcome and retained partial findings. Repeat with large text, VoiceOver/TalkBack, Reduced Motion, light/dark mode and a release build on a slower device.

Live provider execution, physical-device accessibility/motion, and release-build performance remain unverified. No latency or speed improvement is claimed.
