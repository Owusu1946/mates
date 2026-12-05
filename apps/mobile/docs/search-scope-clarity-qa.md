# Lookup scope and evidence

MAT-07 on `fix/search-scope-clarity`, based on `main` at `4893ed8`.

Results previously carried model-written titles and summaries without a structured record of the lookup behind them. A limited email sample could look exhaustive, Cal.com could be mistaken for every calendar, and a missing provider response could reach the same empty-state UI as a successful search with no matches.

## Behaviour and decisions

- Scope comes from the final normalised arguments actually sent to a Composio read, together with its returned envelope or failure. The presentation tool cannot supply or overwrite it.
- Captured fields include app, selected account alias when available, requested mailbox/calendar, query, recognised label/status filters, requested place area, date range, timezone, record limit and request start time. Unsupported fields stay unverified. Queries are bounded at 4,000 characters and other text at 240, with a visible truncation marker.
- Account aliases come from the owned account checked during selection. Automatically selected account identities remain unidentified. Opaque account, calendar, label, location and pagination IDs are not displayed. A specific calendar without a verified name is labelled honestly.
- A record limit or continuation signal means a limited lookup. Other searches have unverified completeness. This implementation never infers an exhaustive search merely because a pagination field is missing. It does not implement an exhaustive-search crawler.
- Recognised result arrays distinguish returned records from verified empty results. Empty attendee/attachment arrays are not treated as an empty lookup. Unknown, malformed, remote or mismatched envelopes stay unconfirmed; failures stay unavailable.
- Scope is retained in tool history and restored on resume. A session-scoped hash of canonical tool arguments groups retries: a later attempt replaces the same request in the current card, while different accounts, queries and pages remain separate. Raw identifiers are not displayed and no new diagnostic log is added.
- Result cards use deterministic app-specific headings and scope-qualified summaries. Missing sources can be shown even if another source already produced a card. Mobile adds an expandable scope panel, with different empty/unavailable/unconfirmed/partial notices. Existing cards without metadata retain their current layout.
- Older clients receive an error step for a failed or unconfirmed lookup with no displayable records, avoiding their generic “Nothing found” card. Updated mobile routes those scoped error steps to the detailed scope view.
- Existing source-grounding rules remain in force. Calendar fallback results now keep an event's returned `summary` and HTTPS `htmlLink`. Unsupported links are omitted; no new calendar URL is manufactured.

## Checks on 5 December 2026

- API `pnpm typecheck && pnpm test`: 935 tests across 100 files.
- Mobile `pnpm typecheck && pnpm test`: 78 tests.
- iOS bundle export and `git diff --check`.
- API regression cases cover limited mail queries, calendar/Cal.com separation, empty versus inaccessible sources, remote and mismatched data, mixed batches, invalid dates, known/custom mailbox filters, requested place areas, history serialisation, resolved retries, session/page separation, older-client presentation and verified calendar links.
- Mobile tests cover sample wording, distinct failure states, unknown account identity, date formatting with an invalid timezone, filters/areas and legacy cards.
- Argent, iPhone 16 Pro / iOS 26.5: inspected local fixtures using the production `LookupScopeDetails` component and empty-state formatter. A touch expanded the panel and the accessibility tree reported its expanded state. Inspected account/query/label/limit rows, a primary calendar's 09:00–17:00 GMT range, and a partial Work/Personal account notice. Light-theme screenshots were inspected. Fixtures were cleared by restarting the app; no QA route is shipped.

No paid model or connected-provider requests were made. These checks do not prove a complete live agent/database/worker flow, all provider schemas, OAuth/account selection, deep-link navigation, dark theme, large-text layout, physical-device accessibility or Android behaviour. Those remain release checks. No output-quality, cost or speed improvement is measured here.

## Notes for Ken: integration with open work

PR #241 (`fix/provider-failure-recovery`) and PR #233 (`feat/chat-activity-timeline`) were still open during implementation. This branch does not cherry-pick or stack their commits.

When integrating #241, resolve `agent-chat.ts` deliberately:

1. Capture scope around its single-attempt `runProviderCall`, including the failed read subset on a saved retry. Use the same saved integration session. Failed/malformed responses must remain unavailable or unconfirmed, never empty.
2. Preserve **all** recovery checkpoint, approved-key, receipt and write-replay fields when adding `cooperLookupScopes`. Do not replace its saved-recovery JSON with this branch's narrower history serializer.
3. Retain its `cooperOutcomes` evidence reconstruction together with scope reconstruction. This branch reports mixed-batch scope; successful-sibling evidence/receipt retention is supplied by #241.
4. Keep both recovery and scope card routing in `chat-thread.tsx`, with interactive recovery taking precedence if a card contains both. Preserve #233's truthful activity and terminal-state handling.
5. Re-run both suites and a controlled combined recovery test: one provider succeeds, another fails, retry only the failed read, and verify both retained evidence and the latest scope. A resolved retry must no longer appear as an outstanding partial failure.

The existing prompt guidance on `main` is extended only to reference executed scope facts. This does not replace the earlier model/cache optimisation work or run its paid evaluation.

Deploy matching API and background worker builds, then release the compatible mobile UI. There is no schema migration, new secret/environment variable or native dependency. This change itself requires no native rebuild. Desktop/web retain basic labels and failure presentation; they do not receive the new mobile scope panel here.

## Manual release prompts

Use test accounts and an explicitly approved usage budget for live runs.

1. “Check a recent sample of unread emails in my work Gmail.” Confirm the actual filter and per-request limit, the selected alias or unidentified-account label, and limited-search wording. Do not infer an exhaustive ranking.
2. “What is on my primary Google Calendar tomorrow, in Africa/Accra?” Confirm the requested calendar, concrete range and timezone; ensure the response does not claim every calendar was searched.
3. “Show my upcoming Cal.com bookings.” Confirm Cal.com remains a separate source and does not become an all-calendar availability claim.
4. “Find coffee shops around Osu, Accra.” Confirm captured place query/area and only returned source links; do not imply all nearby places were checked or add unverified location details.
5. “Check unread email and tomorrow's calendar.” Make one source unavailable and the other empty or successful. Verify their distinct notices. After integrating #241, retry successfully and confirm the resolved failure is replaced in the current scope summary.

Also verify leave/reopen history, account switching, pagination, unknown provider envelopes, large/long filters, older saved cards, source links, dark theme, Dynamic Type, VoiceOver/TalkBack, physical iOS and Android. Confirm query/account metadata stays in the user's task history and is not added to telemetry logs.
