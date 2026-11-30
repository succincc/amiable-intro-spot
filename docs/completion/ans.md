# Answer intelligence (ov/ans) — completion tracker

Owner's requirement: the questionnaire is a last resort. Every form question goes through one answer path
(verified → derived → deduced → written → validated against the list → filled → one consolidated ask).

| # | Task | Acceptance | Status | Evidence |
|---|------|-----------|--------|----------|
| 1 | Answer path module `answerpath.mjs` | one entry per question (`planAnswer`) in the owner's order; one canonical ask per question (`askOf`); applier hook in `answerQuestion` after the statements | implemented, tested-synthetic, production-measured (counts) | unit 615/615; vitest 781 (+8); verify run 46429949016 |
| 2 | Prior-employment deduction | Yes from the person's own work history (experience rows + dated resume jobs; aliases; owned companies only for "or any of its companies"); No only from `resume_complete` (larger company only in the widened wording, answered from 30 Nov 14:00 UTC); every Workday wording seen in the apply logs; Workday `candidateIsPreviousWorker` box | implemented, tested-synthetic, production-measured | `loadtest/answer-path.json`; optioneval 0 wrong; production: `statement:resume_complete` now holds 15 postings as ONE item (before: 3, the rest one item per employer) |
| 3 | Consolidated asks | relatives at the employer, citizenship of listed countries, professional licences/registrations: one statement each (`relatives`, `other_citizenship`, `licences_complete`), offered only while a posting waits on one; cut-short stops and Workday's box id grouped under the statement | implemented, tested-synthetic, production-measured | production: relatives holds 4, licences 2; review "distinct answers to free them" 74 → 68 |
| 4 | Counts-only reporter `answerreach.mjs` (last step of verify.yml) | now / after 4 statements + held facts / + 3 new statements; by source; distinct asks by kind; model calls; unverified answers settled | implemented, production-verified | runs 46426816407, 46428139636, 46429949016 (3 of 3 dispatches used) |
| 5 | optioneval accuracy | 0 wrong; new + adversarial cases | tested-synthetic | 358 cases (+28), 358 as expected, 0 wrong (an adversarial driving-licence case caught a real bug, fixed) |
| 6 | Written answers (step 4) | grounded, free model first, deterministic template when every free one is spent, validated | implemented, tested-synthetic | `writtenSound` on model and template answers before typing: length, no figure absent from resume/posting, no commitment, nothing only the person discloses, untrusted.mjs soundAnswer; template reads the latest job via resumeRoles |
| 7 | Recovery | answerable postings back through a guarded requeue, never one pressed/held | implemented, tested-synthetic | `answerback.mjs` once a round (leading lane, not a rehearsal): needs_help/incomplete, applied_at/confirm_state/confirmed_at/send_hold/submitted_at null, sentPerhaps/mayOfferAgain, re-checked in the PATCH filter; a marked posting at most once (`reoffered_for = answer-path`); new modules in APPLYING_CODE |
| 8 | CANDIDATE_INTEL recommendation | with regression evidence | done: ON, after the owner makes 2 standing self-ID choices | optioneval intel 96/96, 0 wrong; production intelcount: 0 postings wait on the three; selftest former-default fixtures pass |
| 9 | Database parity | engine works without a migration | by design, no migration | the database's `question_statement` still reads the narrower wordings; the engine's round releases the rest |

## Production numbers (run 46429949016, counts only, owner's record)
- Parked on questions: 75 postings, 150 stopped questions; distinct items left for the person now 73.
- Now (no statement answered, 5 default facts held): 0 postings fully answerable.
- After the 4 statements + 5 held facts (answered the settling way: upper bound): 8 postings (4 rest on a stop cut short, read whole live); 40 questions deduced; distinct items 64.
- Plus the 3 answer-path statements: 10 postings; 46 deduced; distinct items 62.
- Biggest remaining blocker: 48 stops kept only as their first characters with no whole writing on record (Workday's own error text cuts them); resolving a portal-cut stop from the one waiting writing that starts with it was added after the last dispatch (not measured).
- Unverified answers on file: 161; the record settles 8.
- Model calls for written answers on parked postings: 0.
