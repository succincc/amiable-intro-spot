# fin/aud: agent 1, Operation Zero Blockers (automatic candidate-answer resolution)

This branch starts from main `ee6bd4f`. The brief changed at 22:2x UTC: the outreach audit (task 1) and the
requirements-audit upkeep (task 3) were dropped and handed to the coordinator. Nothing for them was committed.

Status words:

- **isolated**: proven by local unit and vitest, the targeted selftest, and checks.yml / e2e.yml on this branch;
- **production**: nothing here has run against production.

No migration.

| # | Requirement | Acceptance | Status | Evidence |
|---|---|---|---|---|
| 1 | Read-only backlog analyzer: every blocking question classified; unique questions and facts; per-class counts and postings; one-offs listed one by one | Counts and hashes only; it runs in `audit.yml only=answers` | **built, isolated**; awaiting its production run | `backlogclass.mjs` (commit `b9628c8` "REPORT READY", improved since). Unit check "backlogclass: …" |
| 2 | Universal resolution pipeline, with the pass applied to the whole backlog | Record → … → validation → the person; the release is that of the existing pass | **built, isolated**. Releases from `fieldanswer.mjs` and work-history addresses are withheld behind `ZB_FIELD_RELEASE=1` (off) until an e2e run proves the applier fills them | The order already exists in `resolveall.mjs resolveQuestion`. This branch adds: `priorfamily.mjs` (prior-employment wordings), `fieldanswer.mjs` (profile fields, residence, EU, eligibility), work-history addresses from `employer_addresses` (`readRecord` and `answerback.mjs`), and `legaltopic.mjs` (legal meaning never an acknowledgement, a preference or prose; work rights from confirmed facts only) |
| 2a | Prior employment: "No" only under the confirmed statement and with no plausible employerfamily match | 3 employers plus an alias, never "No" for them; acquisitions, predecessors and legacy organizations never | **isolated, partly**. The strict wordings are answered as before. The 14 new wordings are recognized and grouped only | e2e 46764767219: a posting released on a new wording was not filled by the applier. It was parked again, and one was pressed with the box empty (synthetic). Answering them is therefore withheld (`deducePrior` reads `priorEmploymentStrict`) until agent RUN finds the applier side. Unit "priorfamily: …"; the e2e `prior` and `prioralias` kinds now assert they stay held |
| 2b | Sponsorship / citizenship / work authorization: confirmed facts, correct polarity, U.S. only | ENG held-out 18/18 | **isolated** | `legaltopic.mjs workAuthFromFacts`; QA-D1 `askedPart` unchanged; `loadtest/heldout/heldout-aud.mjs` |
| 2c | The acknowledgement path never swallows a legally significant fact | Pass and applier alike | **isolated** | `formintel.mjs termsAuthorized` refuses `factAsked` labels; apply.mjs `termsOk` reads it. Selftest "account: … privacy statement to agree to" passes |
| 3 | Measure on held-out questions | Wrong = 0 on legally significant classes | **isolated** | `loadtest/heldout/zeroblockers.mjs`: 37 cases, 10 resolved, 10 correct, **0 wrong (0 legally significant)**, 9 left although the record holds it (prior-employment wordings and profile-field release withheld), 0 model calls. Agent ENG's set: 18/18 after the fix (17/18 before) |
| 4 | `docs/ONE-TIME-CHECKLIST.md` | Exact wording, why automatic methods are insufficient, postings freed (labelled estimates) | **done** | That file |
| 5 | Every adapter calls the same answer engine | List any older path | **checked** | No adapter module (icims, oracle, paylocity, smartrecruiters, successfactors, ukg, adp) answers a question itself. Every system's form is filled in apply.mjs through `answerQuestion` → `applierAnswer` (resolveall.mjs). One page-side default for agent RUN: `answerFromWidgetId` types "United States of America" into a country box when the profile has none |
| 8 | Confirming a fact or statement releases its postings, and they are claimed in the next round | — | **isolated** | e2e held-fact (pass: 4 back in the queue on confirming, all 10 sent once). For the statement: the database trigger covers only its own narrow wording; the new wordings are released by the pass in the next round (`answerback.mjs`, every round) or by the Resolve All button / `repository_dispatch resolve` |

## Production requests (coordinator, main only, one at a time)

1. **Analyzer, read-only.** After merging `fin/aud`:

   ```
   gh api -X POST repos/succincc/amiable-intro-spot/actions/workflows/audit.yml/dispatches -f ref=main -f "inputs[only]=answers"
   ```

   - Duration: up to 30 minutes.
   - Reads each person's profile, review_marks, the parked jobs, answers, experience and employer_addresses.
   - Writes nothing.

2. **Resolve the backlog (writes).** This runs answers.yml on main, as the panel's button does:

   ```
   gh api -X POST repos/succincc/amiable-intro-spot/dispatches -f event_type=resolve
   ```

   - Duration: about 10 minutes.
   - Writes `jobs` (needs_help to queued for releasable postings only) and one `resolve_passes` row per person.

3. Run (1) again after the next apply round to measure released, attempted and submitted.
