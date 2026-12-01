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
| 1 | Exhaustive classification of the owner's unsent postings (unsent.mjs nested breakdown, every level adding up) | every level sums to its parent | in progress | verify on fc/thru2 |
| 2 | Why claimable postings do not send (claimtrace.mjs; 12 round logs) | posting by posting, hashed | in progress | |
| 2a | A pass that signed in at a wall goes on to the application in the same window, once (signinagain.mjs, apply.mjs applyToJobFree) | once; never after a press or a hold; only inside half the time budget | tested-synthetic | unit 3 checks; selftest sign-in 5/5 |
