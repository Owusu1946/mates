# Provider failure recovery

MAT-04 follow-up on `fix/provider-failure-recovery`, based on `main`.

Email, calendar and other Composio lookups previously lost their recovery path when a provider threw an exception. A failure in one batch entry could also hide confirmed successes elsewhere in that batch. The rides recovery work remains separate.

## Behaviour and decisions

- Provider envelopes are classified as timeout, rate limit, unavailable, authentication, permission, invalid request, malformed response or unknown. An empty successful lookup stays successful. App content such as an email body is not scanned for errors.
- Each batch entry must have a matching result before it becomes evidence or a receipt. Writes additionally need an explicit success confirmation. Missing or mismatched results stay unconfirmed.
- Failed reads can be saved with their exact arguments in the existing agent-run history. A retry uses the saved integration session and executes that read directly before asking the model to continue. Successful siblings are excluded.
- The client sends a checkpoint choice, never replacement tool arguments. The server checks ownership, expiry, read-only eligibility, account connection and the current checkpoint. The atomic claim also matches the checkpoint ID, preventing an older request from claiming a newer failure after the status returns to waiting.
- A recovery expires after 30 minutes. The initial attempt plus two retries is the limit for that saved recovery. Rate limits use a 30-second minimum wait and honour a top-level `Retry-After` header when supplied, up to the recovery lifetime. Invalid requests require a changed request rather than an identical retry.
- Confirmed results and action receipts survive a resume. Approved mixed batches also keep successful receipts when another entry fails.
- Write replay keys include the integration session, tool and canonical arguments. Exact repeats and duplicate writes in one batch are blocked. A failed or unconfirmed provider write blocks further Composio writes in that task. The existing durable checkpoint still guards an interrupted external call. Approved plans keep their existing no-retry execution policy.
- This is protection within a saved task, not provider-wide idempotency or semantic deduplication across new user requests. A user deliberately starting a new request must first check any uncertain external outcome.
- Updated mobile shows Retry failed lookup, Use available results / Continue without this step, and Manage connection when appropriate. Recovery cards bypass quiet activity filtering. Existing clients receive ordinary choice options; the server still enforces the wait and retry rules.
- Continuing without the failed step produces a response from confirmed history and disables further tools for that continuation. No alternate provider is silently selected and no estimate is substituted for missing data.

## Automated validation

On 5 December 2026:

- API `pnpm typecheck && pnpm test`: 940 tests passed across 100 files.
- The new provider test file contains 20 cases, including status classification, empty results, malformed JSON, partial success, exact failed-read arguments, exclusion of successful sends, expiry, stale choices, read-only validation, attempt limits, backoff and session-scoped write fingerprints.
- Mocked executions exercise the same single-attempt helper used by ordinary and approved calls. One fixture confirms a send, fails a calendar read, then executes only the saved calendar read with its original calendar and time range.
- Mobile `pnpm typecheck && pnpm test`: 73 tests passed.
- iOS bundle export and `git diff --check` passed.

These checks do not exercise the complete agent/database/worker resume path against live services. No paid model or connected-provider request was made.

## Simulator observations

Argent on iPhone 16 Pro, iOS 26.5, with temporary debugger fixtures using the production recovery component:

- Partial-result card displayed the retained-results explanation and both recovery choices.
- A Retry tap produced `retry_provider:local-qa-checkpoint`; a Continue tap produced `skip_provider:local-qa-checkpoint`. The fixture captured choices locally and sent no request.
- The rate-limit card displayed a disabled countdown control; a tap during the wait captured no choice.
- An uncertain-send card displayed the verification warning and no retry control for the write.
- The expired-access card displayed Manage connection. OAuth reconnection was not exercised.
- Light-theme screenshots were inspected. Fixtures were removed and the app restarted; no QA route or fixture is included in the product.

The simulator also produced native crashes while opening a chat. Reports at 13:21 and 13:29 include `RNSVGTSpan.mm` / `-[RNSVGTSpan getLinePath:context:]`. The cause was not established. Card fixtures subsequently rendered, but this does not establish clean app-wide native behaviour. Track the SVG crash separately and verify the matching native build before release.

## Notes for Ken and release checks

Deploy the API and background worker together, then release the matching mobile UI. No schema migration, environment variable or native dependency is added. This change itself needs no native rebuild. Existing clients have basic choice fallbacks; their presentation and early-rate-limit error recovery were not device-tested here.

Use test accounts and an approved usage budget for live checks. Verify actual provider envelopes before rollout, especially partial multi-tool responses and explicit write confirmations. Conservative handling can show an unconfirmed result when a provider omits its success flag.

1. “Show my unread emails from today and my calendar for tomorrow.” Make only Calendar time out. Confirm Gmail results remain, Retry retains the original account/date range, and Gmail is not fetched again.
2. “Find Ama’s latest email about the budget.” Revoke access. Confirm the access explanation, reconnect through Connections, return to the saved card and retry without retyping the request.
3. “List my meetings for Friday.” Inject HTTP 429 with `Retry-After: 120`. Confirm the client and server both block early retries and allow continuing with existing information.
4. “Send Ama the meeting notes, then check my calendar for tomorrow.” Confirm the send, fail the calendar read, and retry. Count one send. Separately simulate an uncertain send and verify no write retry is offered or automatically executed.
5. “Summarise today’s unread emails and upcoming meetings.” Return an empty Gmail result and a Calendar permission error. Confirm the empty result is distinguished from failure and the partial answer clearly identifies missing Calendar data.

Also verify concurrent resumes with a real database, worker interruption/restart, expired and stale cards, leave/reopen history, large text, VoiceOver/TalkBack, dark theme, Android and physical iOS. Confirm receipts are not lost when a later read completes. Older clients should retain usable basic recovery choices.

This branch is ready for review and controlled live validation. It does not establish better output quality, lower cost or faster responses, and it does not resolve the separate chat SVG crash.
