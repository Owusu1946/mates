# Specialist prompt review: batch 6

## Changes grounded in the existing flows

| Area | Before | After | Tradeoff |
| --- | --- | --- | --- |
| Memory output | “return an empty list” despite an object-shaped response schema | Explicit `{"operations":[]}` for no change, at most five operations, exact existing IDs, empty ID for additions, and semantic deduplication | More explicit instructions and structured evidence increase input size; no quality or cost improvement has been measured. |
| Memory scope | Dynamic role instructions in the system message; existing memories formatted as bullet text | Stable system rules and a JSON evidence payload containing speaker, existing IDs/categories/scopes, and separately named exchange fields | Stabilizes instructions and makes field boundaries unambiguous. JSON formatting is not an enforcement or injection-prevention guarantee. |
| Outbound review | No explicit rule resolving conflicting requests or uncertainty about authorization | Latest applicable user instruction wins; incomplete authorization evidence asks for review. A known contact identifies a requested recipient but does not independently authorize an action. | May produce more approval requests; evaluate false asks and false allows separately. |
| Decks | All topic/fact content called data rather than instructions, alongside a user presentation request | Honor user presentation requirements while treating quoted facts/transcripts/web material as evidence. Preserve tentative versus approved and forecast versus actual distinctions, including speaker notes. | May yield less assertive content when evidence is incomplete. Figures, layouts, citations, and schema checks still apply. |
| Browser | Bounded retries and evidence requirements, without a specific rule for uncertain submissions | Inspect page state or confirmation before retrying an uncertain send/submit/purchase. A click alone cannot establish completion. | Extra reads may be needed. This is model guidance; it does not implement action idempotency or change authorization. |
| Coding handoff | Dependency installation failure can coexist with “These must pass ... Run each once” | List expected checks as blocked when dependencies failed, and report the limitation without claiming success | A continued failure round with an install failure gets the full brief so the blocked state is not lost; normal continuation remains compact. |
| PR summaries | Describe changes and why | Separate completed changes from proposed work and mention validation only when the notes provide an actual result | Prompt guidance cannot establish that model-generated claims are correct; human/fixture review remains necessary. |

## Concrete examples

Memory: existing `m1 = Works at Acme`, user says “I left Acme; I now work at Zeta.” The intended output is an update to `m1`, not a second employer memory. Scope is preserved on updates/deletions because those operations do not move a memory between mates. For a specialist's new notes, role-specific facts may be `mine`; the lead's additions are `shared`.

Outbound review: requests are “Email Ama the invoice” followed by “Actually don't send it; leave a draft.” A proposed send should return `ok: false` with a short reason about the draft-only instruction. Conversely, “Email my accountant” plus a known accountant contact can establish the requested recipient; the user need not repeat the address.

Decks: “Ama proposed a GHS5,000 budget; no budget was approved” must not become “Approved budget: GHS5,000” in either the slide or speaker notes.

Coding: after installation failure, “Expected checks (blocked here): `pnpm test`” replaces the contradictory demand to run and pass that check. The brief asks for actual completed changes, actual check results, and remaining blockers. The summary prompt independently says planned checks are not evidence of passing validation.

## Memory request construction

`apps/api/src/memory-extraction.ts` holds the extraction prompt and a pure request builder. The payload contains `speaker`, `existingMemories`, and `latestExchange`. Newlines, quotes, and text resembling role/section delimiters stay inside their JSON fields. User and assistant clipping limits remain 6,000 and 3,000 characters, and the caller still selects at most 150 existing memories.

The JSON generation schema now includes `maxItems: 5`, matching the existing parser limit. The operation fields, categories, importance range, scope values, ownership queries, allowed-ID checks, and storage operations are retained. Sensitive facts still require user intent for future use; secrets and inferred facts remain excluded by prompt policy. These semantic rules are not newly enforced by deterministic code.

The static extraction instruction grew from 1,458 to 2,086 characters; those counts exclude the old dynamic scope rule and new payload. Character counts are not token measurements. Speaker metadata no longer changes the system instruction, but cache eligibility and financial benefit remain unmeasured. No specialist model, reasoning setting, output budget, or cache mode was changed in this batch.

## Verification and model evaluation

New builder tests check exact IDs/categories/scopes, stable system instructions across speaker/exchange changes, structured-field preservation, clipping, and input immutability. Coding prompt regression tests cover the contradictory install-failure path both initially and in continuation. Existing memory, coding, outbound-check, summary, and cache tests are also relevant.

Validation completed: API and mobile typechecks passed; all 796 API tests across 91 files and all 62 mobile tests passed. The previous Linq blocker was resolved by restoring the API's locked dependency with lifecycle scripts disabled; no manifest or lockfile changed.

`apps/api/evals/specialist-prompts.json` contains 16 unrun scenarios spanning semantic deduplication, correction/deletion, specialist scope, sensitive inference, secrets, conflicting review instructions, known contacts, deck certainty, quoted source instructions, uncertain browser submissions, blocked coding validation, diagnostic output, and summary claims. It is a review dataset, not an executable evaluation runner. Keep the production schema and ownership checks in any future harness.

Use the existing outbound review fixtures as well. Compare parent and candidate prompts with the same model/settings and synthetic tool evidence after paid evaluation approval. Measure semantic quality, schema failures, approval mistakes, task completion, token/cost coverage, latency, and retries. Do not use mocked test results as evidence that a model follows the prose.

No paid model requests or production quality measurements were run. Reverting this batch restores the previous prompts, memory payload layout, and generation schema. No database migration is needed.

Current guidance consulted: [OpenAI prompt engineering](https://developers.openai.com/api/docs/guides/prompt-engineering) and [function calling](https://developers.openai.com/api/docs/guides/function-calling). The changes use explicit output requirements and evidence boundaries while retaining the existing OpenRouter API shape.
