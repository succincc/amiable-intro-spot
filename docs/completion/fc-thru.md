# fc-thru: production throughput (agent T), 30 Nov 2026

Branch fc/thru from main 93d72b5. Evidence (counts only): apply round 46511981184 (20:59 UTC), verify 46516554501, measure 46536025752 (23:22 UTC), verify on this branch 46538821939.

## Where the unsent ones stand (production, before)

- Apply round 20:59 UTC, 0 sent of about 25 tried. Workday: 10 stops on a screen refused over a prior-employment question (Workday's candidateIsPreviousWorker; the person's statement resume_complete, unanswered: "statements answered: 0 of 4"), 8 "signed in at a wall, requeued" (accounts made; the next posting at the same employer reached the form), the rest on sponsorship (a held default fact), availability groups, "employed by the federal government", a start date. Greenhouse: sponsorship (held), veteran self-identification, a GitHub URL (none on file), "full legal birth name" (a birth name is not everybody's legal name: left the person's), "essential functions" (left the person's). ADP: account exists, sign-in only. Every stopped Workday screen also held at least one of the person's own questions.
- reviewcount (verify 46516554501): resume_complete holds 70 parked postings and alone frees 24; needs_sponsorship holds 20, frees 3. The panel already shows each item's blocks/frees (review-card.tsx).
- Queue (latency): 100 queued, 24 claimable (12 Workday, 11 Eightfold resting on employer-wide human checks, 1 UKG), 68 with no distance measured, 3 out of attempts.
- "N Locations": wdplaces read 66 of 73 at 23:22 with no 429; none inside the 25 mi radius; measure.mjs then placed 29 beyond and left 46 unknown (first place: a word alone x14, "a-ST" x12). geo.mjs already reads "Town-ST"; what is left is state-only, a common town name with no state, or a town the list does not hold (the geocoder's).
- "saved answer not used: not said by the person, to a question only they answer: 28" per round: answers on record as legacy/assumed (not the person's) to a statement, a person-only topic or a held fact. Withheld by design until the person verifies them in the review (146 unverified answers on file).

| # | Task | Acceptance | Status | Evidence / tests |
|---|------|------------|--------|------------------|
| 1 | unsent.mjs (verify step, with stuck.mjs): every unsent owner posting by who can move it on; question kinds that hold parked ones; why queued ones have no distance, by kind; withheld saved answers by provenance and why; availability answers on file | counts and kinds only; read only | tested-synthetic; production run 46538821939 | unit 4 checks |
| 2 | Stop note names the refused screen's own unanswered questions (stopnote.mjs, apply.mjs) | a screen refused over sponsorship + availability names both, so an availability answer alone never sends it back to stop again | tested-synthetic | unit 5 checks; selftest workday |
| 3 | platforms.mjs: a screen refused only over the person's own questions is "a person's answer", not "defect or portal fault" | unit | tested-synthetic | unit |
| 4 | "Do you reside within a commutable distance to one of the locations?" Yes only from a posting measured inside the person's radius (commutable.mjs; apply.mjs answerQuestion; answerpath planAnswer so a parked posting held only by it goes back; answerback reads the distance) | never No; never remote, unmeasured, beyond, or relocation | tested-synthetic | unit 4 checks; vitest answerpath + mx-answers 10/10; optioneval 395/395 |
| 5 | geo.mjs: "Town-ST-ZIP" reads as the town | radius and same-state rule unchanged | tested-synthetic | unit |
| 6 | Availability days/times/shifts | the person's stated availability only | not changed: no work availability on the profile; every observed availability stop also held a person-only question; a saved answer of the person's is already reused through the group path | round 46511981184 |
| 7 | Workday sign-in loops | | no loop found | round 46511981184 |
