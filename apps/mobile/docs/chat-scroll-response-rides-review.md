# Chat scrolling, response presentation, and ride results

Reviewed on 2026-12-04 on `fix/chat-scroll-response-ui-rides`.

## Implemented behavior

- The scroll-to-latest button sits inside the full chat overlay's touch bounds, follows the composer height, has a 44-point target, and respects Reduce Motion. Delayed scroll corrections are cancelled on drag, thread change, and unmount.
- Rich text has clearer heading/list spacing, readable code and table text, selectable paragraphs, and horizontal scrolling for fenced code and wide tables.
- Passenger requests exclude delivery services. Explicit delivery requests show only returned delivery quotes, with no public transit or passenger handoff links. Refresh and location-sharing prompts retain the service intent.
- Provider categories take precedence over labels. Legacy joined labels such as `DeliveryBike` are recognized; unknown categories mark the response incomplete instead of declaring a complete empty result. Explicitly unavailable services are excluded; unknown availability remains labelled as unconfirmed.
- Cards show priced rows, preserve each row's original provider link, display the recorded check time, and distinguish empty, incomplete, and failed lookups. Full provider failures preserve the route and offer retry. Refresh preserves an existing draft and uses the current thread run state.

Filtering applies when results are fetched. Use **Check again** on an older saved card to get results through the updated backend filter.

## Automated verification

Executed separately from `apps/api` and `apps/mobile`:

```sh
pnpm typecheck && pnpm test
```

- API typecheck passed; 771 tests passed across 85 files.
- Mobile typecheck passed; 70 tests passed.
- `git diff --check` passed.

Regression coverage includes passenger/delivery classification, unavailable and unknown-category services, provider failures without raw error leakage, incomplete transit, provider-link alignment after hiding unpriced rows, zero and invalid fares, legacy saved cards, and recorded timestamps.

These are automated results, not a native UI or model-quality evaluation. No paid model requests or live trip quote requests were made. Earlier provider verification used only Sail's public `tools/list` metadata.

## Compatibility with the unmerged AI optimization work

Compared with `review/model-cache-optimization` at `9ee0cd3`. The shared changed file is `apps/api/src/agent-chat.ts`; a temporary three-way text merge using the common ancestor was clean. The ride instruction addition does not replace the optimization branch's prompt, cache, model-setting, or measurement changes.

No branches were merged. This text check does not establish combined runtime compatibility; rerun typechecks and tests after the actual integration.

## Device review still pending

No native visual/touch checks have been completed. The reference images in `Downloads/ai` could not be opened because macOS denied file access.

- On iOS and Android, scroll a long chat upward and tap the down arrow with the keyboard open and closed. Confirm it reaches the latest message, remains clear of attachments and multiline drafts, and stops following when the user drags.
- Repeat during streaming and after switching chats. Check Reduce Motion and screen-reader visibility of the hidden button.
- Review paragraphs, nested lists, headings, wide tables, long code lines, selection, code copying, and links in light/dark themes with large text.
- Review passenger, delivery, transit-only, and mixed results. Check long place/provider names and route expansion on a narrow screen.
- Exercise empty, partial, failed, unpriced, and unknown-availability results. Confirm failed requests retain the route, old timestamps remain honest, and stale results update after returning from the background.
- Retry with a nonempty draft, then with an empty draft. Confirm the former only adds a request for review, the latter sends once, and retry becomes usable again after completion or cancellation.

## Provider references

- [Sail integration guide](https://sailrides.co/about/integrate): read-only comparison and trip planning; booking is not part of this integration.
- [Sail MCP endpoint](https://sailrides.co/mcp): `tools/list` describes `category: ride` versus `category: courier` and the comparison request shape.
- [React Native press bounds](https://reactnative.dev/docs/pressable#how-it-works): touch areas are constrained by parent view bounds.
