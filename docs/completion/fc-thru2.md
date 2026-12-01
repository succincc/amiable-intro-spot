# fc-thru2: throughput investigation (agent T), 1 Dec 2026

Branch fc/thru2 from main 9cce804. Scope (coordinator re-scope, 1 Dec): items 1 and 2, the exhaustive classification of the owner's unsent postings and why claimable postings do not send, and fixes to recoverable defects in the apply flow. Answer resolution and the availability profile went to A1.

## Handed over to A1 (committed in 597bae8; not extended after the re-scope)

| File | What it does | State |
|------|--------------|-------|
| `availprofile.mjs` | The person's work availability, confirmed once, as the applier reads it: `workAvailability(profile)` (null until `work_availability_at` is set), `asksAvailability`, `availabilityPicks(question, options, a)` (days, times, shifts; "Any Day/Any Time" only where the person said every day/time), `availabilityAnswer(question, a)` (weekends, nights, overtime, travel, full/part time, hours a week; never a start date), `boxDecision(own, group, a)` (Workday day rows and lists) | unit: 6 checks |
| `apply.mjs` (delimited "fc-thru2") | `workdayAvailability` no longer ticks "Any Time" or every box by assumption: it ticks from the confirmed profile, otherwise nothing (the posting waits). The "(select all that apply) availability" group rule ticks from the profile, otherwise falls to the person's own saved answer. `answerQuestion` answers availability questions from the profile. `AVAIL.now` is set at the start of `applyToJobOnce` | unit; selftest sign-in fixtures 5/5 |
| `answerpath.mjs` (planAnswer) | Availability questions answered from the confirmed profile, so `answerableBack` frees postings held only by them once the person confirms | unit |
| `supabase/migrations/20261203100000_work_availability.sql` | `profile.work_availability jsonb` (checked to be an object) and `work_availability_at timestamptz`: additive, idempotent, no function, no grant change | applied twice on a local copy of the production structure |
| `src/lib/workavailability.ts`, `.server.ts`, `.functions.ts`, `.test.ts` | `getWorkAvailability()` / `setWorkAvailability({days, shifts, hours, full_time, part_time, overtime, rotating, travel})`, own session; feature-detects the migration; counts parked postings whose stop asks when the person can work | vitest 3/3; tsc clean; schemacheck 0 errors |
| `src/lib/review.ts` (`plan`), `src/lib/reviewplan.ts`, `reviewcount.mjs` | The review carries its blocking keys and what each item settles (keys only); `greedyConfirmations` gives the smallest set of one-time confirmations, most freeing first; reviewcount prints it (kinds and counts) | vitest 2/2; review tests 25/25 |

No Lovable prompt was written for the availability card (A1's now). The engine works without the migration (the columns are read with `select=*`; absent, nothing is assumed and the posting waits).

## My scope

| # | Task | Acceptance | Status | Evidence / tests |
|---|------|------------|--------|------------------|
| 1 | Exhaustive classification of the owner's unsent postings (unsent.mjs: the whole breakdown, each level adding up) | every level sums to its parent | production-verified (report) | verify 46554776792: 554 = person's answer 201 + rule set-out 157 + this program 71 + next round 39 + nobody here 35 + never resent 26 + measuring 25 |
| 2 | Why claimable postings do not send (claimtrace.mjs; 11 timed rounds 20:22-00:56 UTC parsed posting by posting) | each claim rule named; hashed employers | production-verified (report) | 267 owner attempts, 0 sent: 51 wall requeues at 12 employers (one 13 times in 8 rounds); 95 of 192 named stops on prior employment alone; eightfold 11 passed over by the claim's employer rest (all offered once for a fix); every other round fast-lane only (by design); 1 time-budget stop |
| 2a | A pass that signed in at a wall goes on to the application in the same window, once (signinagain.mjs, apply.mjs applyToJobFree) | once; never after a press or a hold; only inside half the time budget | tested-synthetic | unit 3 checks; selftest sign-in 5/5; new fixture "workday sign-in step, then the application in the same window" passes (a portal keeping its session is applied to in the same run) |
| 2b | Postings whose three attempts went on a sign-in wall get one more, once (wallSpentBack) | never pressed/receipted; once (reoffered_for "wall-second-pass") | tested-synthetic | unit 2 checks |
| 2c | The claim's employer rest never passes over a posting offered once for a fix (as the set-out rule) | eightfold 11 claimable again | tested-synthetic | unit; claimtrace shows all 11 resting with reoffered_for set |
| 3 | The 157 rule-held postings (owner's audit): rules count challenges seen on opened postings only (ruleheld.mjs isSeen) in the 3-day claim rest and the 14-day employer-wide set-out; set-outs on fewer than two seen challenges offered again once (ruleEvidenceOffers, reoffered_for "rule-evidence") | genuine checks honoured; nothing bypassed; never a pressed posting | tested-synthetic; production audit blocked by the 522 hold | unit 6 checks; verify 46556805700 and rehearsals 46557150607, 46558304352 failed at sign-in (Supabase 522) |
| 3a | SmartRecruiters rehearsal sample: a hand-started rehearsal on smartrecruiters (submit off) opens up to 3 fresh set-out postings, the rule not applied in that run | nothing sent | built; production run blocked (522) | dispatch below |

## The 157 (verify 46554776792)

- 122 SmartRecruiters, system-wide rule (walls.mjs systemWall): set out while an opened posting met the check within 7 days, dated from the event log; then one posting is opened as a probe; offered again once one goes through. Evidence on record (owner, 30 days): 2 SmartRecruiters postings ever opened, both met the check; 27 Nov note "four employers out of four". Class (b) while the evidence is inside the week; the rehearsal below re-tests it per posting.
- 21 handed over unopened at Submit (HANDOFF_SYSTEMS: ashby 15, jazzhr 6): the owner's setting. Class (b).
- 14 employer-wide (eightfold 9, oracle 5): the rule counted its own set-outs and unproven checks as evidence. Class (c) unless the employer has two challenges seen on opened postings in two weeks; the fixed rule offers those set-outs again once.

## Tests (this branch, local)

- unit.mjs: 862 passed (main 843 at 9cce804; 19 added).
- selftest SELFTEST_ONLY="workday": 8 of 8 (one new: the second pass on a portal that keeps its session); SELFTEST_ONLY="sign-in": 5 of 5.
- vitest, full suite once: 928 passed, 40 skipped (one brief-sync failure fixed by naming the new server functions in docs/UI-OVERHAUL.md).
- optioneval: 395 of 395 (before the availability change; A1 owns it now). tsc clean; eslint (engine) clean; schemacheck 0 errors; uiwiring 0 dangling.
- code-review skill (low): three nits, all fixed (aacf8bd).

## Production trials for the coordinator (after "production hold lifted")

1. SmartRecruiters sample, read-only: `gh api -X POST repos/succincc/amiable-intro-spot/actions/workflows/apply.yml/dispatches -f ref=fc/thru2 -f 'inputs[ats]=smartrecruiters' -f 'inputs[submit]=false' -f 'inputs[max_jobs]=3' -f 'inputs[quick]=true'`
2. Workday rehearsal of the second pass: `... -f ref=fc/thru2 -f 'inputs[ats]=workday' -f 'inputs[submit]=false' -f 'inputs[max_jobs]=6' -f 'inputs[quick]=true'` (log line "going on to the application now (once)").
3. One verify on fc/thru2 for the rule audit (claimtrace.mjs "set out unopened by a rule").
