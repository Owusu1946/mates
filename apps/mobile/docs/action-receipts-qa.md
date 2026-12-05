# Verified action receipts

MAT-08 on `feat/action-receipts`, based on `main` at `4893ed8`.

The existing plan/Done card already provides the receipt pattern. Its gaps were request-derived completed details, missing receipts after held approvals, hidden recipients/access details, and success-by-absence checks that could treat an unconfirmed action or Undo as successful.

## Behaviour and decisions

- Reuse the existing workflow action model and PlanCard. Optional verification, confirmation time and Undo expiry fields preserve the contract for older cards/clients.
- External actions require an explicit positive provider confirmation without a nested failure. Each batch entry must be present and match the expected tool before it can confirm its receipt. Missing, malformed or ambiguous output becomes unconfirmed. No new provider/model request is used to build a receipt.
- Receipts use returned resource facts. Calendar receipts prefer returned title, start/end, timezone and attendees; all-day end dates are converted from the exclusive boundary to included dates. Gmail uses returned recipients/subject when available. Sharing uses returned recipient/access level. Task receipts use returned title/due fields. Missing facts stay omitted or explicitly labelled Requested; a requested Meet link is never treated as a returned link.
- Local reminders use the saved database row, including title, time and supported notification link. Dependent reminders are skipped if their source action is missing, failed or skipped.
- Direct Composio batches, held approvals and stored plans use the shared builders. Partial batches retain their confirmed receipts. Direct/approved/reminder receipts are saved in `providerReceipts` and reloaded with the task; plan results retain their receipt on the saved result.
- Failed/unconfirmed actions never receive success links or Undo. History carries an explicit no-replay warning for uncertain writes. This branch is receipt work, not a replacement for #241's structural write-replay guards.
- Calendar creation, Gmail draft creation and pending reminders retain the existing supported inverses. Resource IDs must be on the returned resource, not a wrapper or nested attendee/message. App Undo exposes its saved expiry; reminder Undo is offered conservatively until the reminder time. No generic Edit endpoint or speculative inverse is added.
- Undo preserves the existing owner-scoped, expiring, atomic single-use claim and executes once. Its provider response must now confirm success; nested failures and empty acknowledgements return failure. There is no automatic retry.
- Mobile exposes all receipt details through Show/Hide details and all returned HTTPS links, with 44-point controls. Requested fields retain their qualifier in the compact row. Grouped receipts expand to individual rows/controls. Failed, skipped and unconfirmed work is not counted as completed.
- Link failures remain inline without losing the receipt. Pending Undo disables another tap; an unconfirmed Undo removes its retry control and asks the user to check the app. Reduced Motion suppresses receipt entrance/disclosure animations.
- Existing specialised page/deck artifact cards already use saved resource status and their own supported controls; their workflows are retained. This does not create a universal renderer or a provider-wide idempotency service.

## Validation on 5 December 2026

- API `pnpm typecheck && pnpm test`: 945 tests passed across 102 files.
- Mobile `pnpm typecheck && pnpm test`: 76 tests passed.
- iOS bundle export and `git diff --check` passed.
- Pure receipt tests cover returned versus requested fields, differing event time/attendees, all-day dates, sharing access, task due dates, absent confirmations, nested failures, mismatched batch results, safe links, reminder expiry, resource-ID boundaries and history retention.
- Mocked stored-plan execution checks the production execution function: a returned event and saved reminder replace proposed details, a returned Meet link is passed to the reminder, failed events skip dependent reminders, a timed-out write executes once, and unknown dependencies do not create reminders.
- Mocked Undo tests exercise `runUndo`: confirmed inverse, nested failure, missing confirmation and an unavailable/consumed claim. These are not real-database concurrency tests.
- Mobile helper tests cover completion counts, failed/unconfirmed capability gating, expired inverses, unsafe links, requested-field qualifiers, grouping and skipped work.

No paid model or connected-provider request was made. No quality, cost or speed improvement is measured.

## Simulator observations

Argent on iPhone 16 Pro / iOS 26.5 used production ActionRow and the headline/row helpers. A temporary local QA screen made interactions stable after a debugger-props preview was replaced by normal chat rerenders. The screen and link overrides were removed, and the app restarted before final verification. No QA route is shipped.

Observed with local callbacks only:

- A touch expanded the event receipt; the accessibility tree exposed its expanded state, returned time, timezone, guests and confirmation time.
- Open captured the expected HTTPS URL without opening an external service. A simulated link rejection kept an inline error and the receipt.
- Undo captured one local callback, displayed Undoing and ignored another tap while pending. A simulated failure removed the Undo control and displayed the verification warning.
- Sharing displayed the returned recipient and Can view access, with no unsupported Open/Edit/Undo controls.
- Mixed success/unconfirmed output displayed one completed action and one unconfirmed action. The latter had no success controls.
- An expired inverse had no Undo button.

These checks do not exercise the full PlanCard authentication/runtime controller or perform an external Undo. Actual link navigation, database ownership/concurrency/expiry, provider envelopes, worker recovery, dark theme, large text, physical iOS, Android and VoiceOver/TalkBack remain release checks.

## Notes for Ken and integration

At implementation time, #241 (provider recovery), #242 (lookup scope) and #233 (chat timeline) were open. This branch is independent and does not cherry-pick their commits.

1. Integrate #241's replay guards before live uncertain-write scenarios. Keep its pending recovery checkpoints, `providerWriteKeys`, approved keys, `cooperOutcomes`, and partial read evidence. Reuse the result-derived receipt builder in its outcome recorder; do not keep two competing receipt producers for the same mutation.
2. Preserve `providerReceipts` on every result/checkpoint and the no-replay markers. `receiptHistory` accepts extra fields, but its call sites on this branch do not contain the unmerged recovery data. A merge must retain both sets of fields. `saveUndo` remains ID-only for compatibility; the new receipt path uses `saveUndoWithExpiry`.
3. Integrate #242's scope capture/history and #233's terminal/activity states without overwriting their fields or receipt failures. Run a combined mixed-batch test: one action confirmed, another unconfirmed, failed read retried, and no completed action replayed or dropped.
4. Deploy matching API and background worker builds, then the compatible mobile UI. There is no migration, new environment variable, secret or native dependency. This change itself needs no native rebuild.
5. Verify actual Composio confirmation/response shapes before rollout. Providers omitting explicit confirmation will conservatively show unconfirmed even if a change happened. Unsupported resource fields stay omitted or labelled Requested. This is not a universal provider adapter.

Older cards retain their stored details; they cannot be retrospectively reverified. Older clients ignore the new verification/expiry metadata, while server Undo checks remain authoritative. Undo display state is local to the current card mount; reopening an already consumed inverse may still require a server rejection before showing its unavailable notice. No new Undo-status query or persistent client receipt ledger is introduced.

## Manual release prompts

Use controlled test accounts/recipients and an explicitly approved usage budget for live runs.

1. “Remind me tomorrow at 9 AM to review the budget.” Compare the receipt with the saved row and timezone. Cancel once, then verify the reminder is not delivered and a second/expired cancellation cannot mutate it again.
2. “Create Budget review tomorrow from 10 to 11 AM in Africa/Accra, invite Ama, and add a Meet link.” Compare returned title/time/attendees/link with the saved event. Include an all-day variant and a missing-confirmation case.
3. “Share the test budget document with Ama as a viewer.” Compare the receipt against the saved permission. If the returned access differs from the request, the receipt must show the returned access. Unsupported controls stay absent.
4. “Create a task called Review forecast, due tomorrow at 5 PM.” Compare the returned task title/due data and source URL. Do not invent an Edit or Undo capability.
5. “Create the budget event and send Ama the notes.” Simulate one confirmed action and one failure/timeout. Keep the confirmed receipt and truthful counts. After integrating #241, resume/retry only where supported and verify one external mutation per intended action.

Also verify reopen/history, grouped actions, denied/expired/already-consumed Undo, network loss after a write, long recipient lists, link failure, Reduced Motion, screen readers, themes and representative physical devices. Do not treat fixture counts as live-provider results.
