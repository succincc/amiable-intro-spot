# Breakthrough agent SEC

Branch `brk/sec` from main 8be7ddd. Statuses: built / tested-isolated / on main / published / proven in production. Nothing here is on main or in production.

| # | Requirement | Acceptance | Status | Evidence |
|---|---|---|---|---|
| 1 | Classify the advisor's 64 findings; fix the real ones in one additive migration | every finding enumerated on the full structure, verdict + evidence; behaviour unchanged | built, tested-isolated | `docs/SECURITY-ADVISORIES.md`; `20261207100000_advisor_search_paths.sql` (12 of 15 pinned, 3 kept so the planner still folds them in); `loadtest/advisories.test.sql`; archive, adaptive (SQL and engine), compact, sec-isolation, removal, evidence pass locally |
| 2 | QA-D3 residual: an SSN or card number inside a longer kept answer | replaced by "[not kept]" in the engine and in the panel's shaping, same rule; ordinary numbers stay | built, unit + vitest | `formstate.mjs` `redactInside`; `src/lib/appevidence.ts`; 3 unit checks; `appevidence.test.ts` (6) |
| 3 | Scoped engine credentials | design; first step only if fully tested and safe | design written; first database step drafted and tested locally, **not included as a migration**; engine side not built | `docs/ENGINE-CREDENTIALS.md`; `docs/drafts/engine_identity.draft.sql` + test (40/40 answers identical with an empty list) |

Not done, honestly: the engine-side switch to `ENGINE_EMAIL` (needs the owner's-round marker and an allowlist for owner-only work first: section 3 of the design); the owner's login losing act-as (draft in the design, after cut-over).
