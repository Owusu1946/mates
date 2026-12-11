# Chat response UX — Ken handoff

This branch makes mobile chat easier to follow: named loading lines, compact results after the answer starts, and following the latest content through layout changes. It also avoids the empty-chat flash when opening saved history and simplifies routine cards.

## Behaviour

| Area | Before | Now |
| --- | --- | --- |
| Loading | Anonymous fallback or raw provider queries | Mate name plus reported activity; opaque queries use safe generic copy |
| Results | Long lists, audit copy and early suggestions | Two-item preview, Show all, ordinary summaries retained; suggestions only after completion |
| Incomplete lookups | Scope details could dominate results or disappear with returned items | Full scope data retained; short warning beside partial results, details when empty |
| Embedded pages | A full catalog could duplicate native result rows | Instructions discourage duplication; existing pages use a short embed or title teaser |
| Scrolling | Layout drift could lose following; notification recovery and slow drags had gaps | Follow until a drag, preserve notification targets, re-pin after drag-end or momentum-end near bottom |
| Inbox navigation | Empty-chat screen could flash before history | Await thread selection and show a loader for existing chat previews |

## Validation recorded on 10 December 2026

- Mobile: `pnpm test` passed, 124 tests; `pnpm typecheck` passed.
- API: `pnpm typecheck` passed. Full API suite: 1,045 passed, one failed in `src/account.test.ts` because `code_run_activities` is missing from account-deletion coverage. The affected account/schema files are identical to `origin/main`.
- Workspace: `pnpm typecheck` fails in `@expojet/api-contract` with TS5097 errors for code-core timeline `.ts` imports; these package files are unchanged from `origin/main`. Workspace `pnpm test` reaches the same account-deletion failure.
- `git diff --check origin/main...HEAD` passed.
- Scroll callback tests exercise notification suspension, cancelled recovery, slow drag without momentum, upward and downward flings, and a new reply from history. They are callback replays, not native gesture tests.
- The screenshot uses production ThinkingStatus and AppResponseCard components with invented sample data on the iPhone 16 Pro simulator. The temporary preview route was removed. It demonstrates appearance only; it does not establish live API or scrolling behaviour.

![Sample-data chat preview](after.png)

## Device verification still needed

- [ ] Gmail, Outlook and Drive: named human loading copy, no raw provider filters; live web research retains search/read steps and source counts.
- [ ] Results: answer before cards, two initial rows, Show all/Show fewer, email preview and external links, no more than two follow-up chips after completion.
- [ ] Partial and empty lookups: short warning for incomplete returned records; distinct empty, unavailable and unconfirmed states; ordinary explanations remain visible.
- [ ] Long reply, expanding results and keyboard open/close: remain at latest unless deliberately reading history; down button returns to latest.
- [ ] Slow drag back to bottom without a fling re-enables following; upward fling preserves the reading position.
- [ ] Notification/feed target: recent and paginated older messages remain visible rather than being pulled to latest; an unresolved target falls back to latest.
- [ ] Switch existing chats and open a genuinely new chat: no empty-state flash for history, correct empty state for a new conversation.
- [ ] Routine draft/active/paused states: confirm, pause, resume and cancel, including older cache shapes; no routine mutation was performed for the screenshot.
- [ ] Light/dark themes, large text, VoiceOver, reduced motion, physical iPhone and Android.

## Rollout

Deploy the API for new step labels, result guidance, the two-follow-up schema limit and removal of automatic Refine search. Prompt guidance discourages duplicate HTML catalogs; it is not a hard execution ban. Existing saved cards keep their recorded content.

Ship a compatible mobile release/update for UI, background-run visibility, inbox and scrolling changes. No migrations, new environment variables or dependency changes are included. The workspace check failures above need separate follow-up before treating the repository as green.
