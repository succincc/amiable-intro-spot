# Renaissance: agent EXE (execution and recovery) tracker

Branch `ren/exe` (from `ren/night` 97bd0fb). Status words: built / tested (isolated) / on main / proven in production.
Nothing here is on main or proven in production unless a row says so.

## Stage 1 (handed in 2 Dec, see commit log)

| # | Requirement | Acceptance | Status | Evidence |
|---|---|---|---|---|
| 1a | Every certified fix since 1 Dec 08:00 UTC has a retry-registry entry (pre-flight P1-A) | each offered once per fix to postings marked at its stop; never one pressed, held, sent or uncertain | built, tested (unit) | `refixed.mjs REFIXED`: +8 entries (`pinpoint-pick-lists`, `paylocity-how-heard`, `icims-frame-detached`, `workday-empty-screen`, `workday-bare-step`, `signin-time-limit`, `greenhouse-phone-country`, `readback-required`); note shapes from the holds report (audit 46776117059); unit "refixed: each fix of 1 and 2 Dec is offered once..." and "...never offered to a posting pressed, held, sent or uncertain" |
| 1b | Permanent guard: a fix cannot ship without accounting for its backlog | unit fails when a selftest fixture, a fixture group or an applying module is added without a registry key or a stated reason | built, tested (unit) | `refixed.mjs FIXTURE_BACKLOG` (36 groups, 91 cases, with counts), `MODULE_BACKLOG` (apply.mjs APPLYING_CODE, 38 files), `unaccounted()`; unit "refixed: a fix cannot be added without accounting for its backlog" (7 mutation cases) |
| 1c | e2e `priorNeverReleasedOnAWordingTheApplierDoesNotRead` flipped | family wording released for those who confirmed the statement and sent "No" exactly once; `prioralias` never released, never sent, never pressed | built; e2e pending on the branch | `loadtest/e2e/scenarios.mjs` resolve-all: `familyPriorReleasedAndSentNoOnce`, `aliasPriorNeverReleasedNeverSent`; released count 5 -> 6 per authorizing person |

### What the registry does and does not reach (measured from the holds report, not production writes)

- Unmarked parked postings (most of the 39: "[Submit not pressed]" only) are put back by `requeueStaleParked` when
  the applying code's commit is newer than their last word (200 a round, by score). The registry reaches the ones
  marked "the same again after a retry": of the 39, at least the Eightfold empty screen (1), iCIMS frame (1), Oracle
  no-submit (2) and SuccessFactors registration (2); the Oracle and SuccessFactors ones have no fix yet (item 4).
- `readback-required`: the Greenhouse "Required field" (7), Oracle "(N out of N issues)" (1) and "Please enter all
  required fields" (1) notes are refusals after a press unless the note says "[Submit not pressed]"; the existing
  guard (`mayOfferAgain`) never offers a pressed one. Registered so that the unpressed ones are offered once.
- Legal guard (`legalguard.mjs`): no entry, with the reason in `MODULE_BACKLOG`: it only withholds a guessed
  answer; what it stops is released by the person's answer (answerback), never by a retry.
- `markedOfferable` now also refuses a row carrying `send_hold` (the database already refuses that requeue).

## Later items

| # | Item | Status | Evidence / continuation |
|---|---|---|---|
| 1 | Realistic certification form, three candidates, `fresh-person` baseline | not started | |
| 2 | Profile information reaching forms (state/country, degree, dates, names, residence) | not started | |
| 3 | Fill-path observability; the 667 discards classified | not started | |
| 4 | Remaining holds-report classes | not started | |
| 5 | Question capture end to end | not started | |
