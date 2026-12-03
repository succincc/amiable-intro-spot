# asr/life tracker (Operation Assurance, 2 Dec 2026, 22:35 UTC on)

Agent LIFE: the lifecycle end to end. Branch `asr/life` from main `3332970`. Continues `ren-sys.md` and
`docs/SYSTEM-MAP.md`. Status words: built / tested (isolated) / on main / published / proven in production.
**Nothing here is on main.** No production workflow was started; GitHub's record was read (REST, read-only).

| # | Requirement | Acceptance | Status | Evidence |
|---|---|---|---|---|
| 1a | The 11 breaks of SYSTEM-MAP, each fixed or given its exact request | every break has a state and evidence | done | SYSTEM-MAP section 10; audit 13.3 rows L1 to L11 |
| 1b | N2, W12, FA1, FA2 | classed with the run or the step | done | audit 13.2: N2 deployed unproven (natcat 46947960724 ran; allocation not read), W12 deployed unproven (no run; one line puts it on the clock), FA1 and FA2 await Lovable |
| 1c | B10 `calendar.server.ts` line 200 | the zone from `scheduling_prefs`; a test | tested (isolated) | `timesToOffer` and `redraft.server.ts` use `personZone`; `calendar-standin.test.ts` (Pacific / Eastern / a bad row) |
| 2a | Held jobs running; supply by rule | each with its newest run; supply never overriding a rule | done | clock 46981395354: 28 jobs, none held; audit 13.4 (334 queued and tried; the rest by rule) |
| 2b | **B12 (new)** slower jobs restarted when their run leaves the record | a job of a day or more waits out its own period | tested (isolated: unit 4 checks; the clock's own look script with stand-in `gh`, `node`, `curl`) | `clocknote.mjs`, `watch.yml` (3 small hunks); before: "indexes.yml: never run -> never run; started" (clock 46972368176); after: "no run on record; the clock's note: 25.4 h ago -> not due" |
| 2c | **B13 (new)** resume tailoring reaches the application | the read-back works on the applier's Node | tested (isolated, Node 20.20.2 and 22) | `resumeverify.mjs`; before on Node 20: reader error, 6 problems on a 5-line file (production: 50 of 50 failed, 38 "own", four rounds); after: 5 lines read. Unit: 5 checks. `src/lib/resume-readback.test.ts` reads a real file with pdfjs in checks.yml's panel job (Node 20, pdfjs installed) with `Promise.withResolvers` taken away first. Every lane now prints `readerCheck()` after installing the reader (`apply.yml`, one line added to the step): "resume reader: pdfjs reads a file on v20…" is the production proof |
| 2d | Mail ingestion and classification | fix what the code shows; request the audit | tested (isolated) | D1: a cancelled job alert was read as a withdrawn position (3 of 5 wordings): fixed, `classify-alert-cancel.test.ts` 11 of 11 (a position cancelled in the same sentence, or after a comma, still reads), 205 classifier tests pass. "N h behind" for a quiet mailbox: reworded, unit. Production figure: request 2 |
| 2e | Follow-ups require a confirmed send | rule and test | tested (isolated) | `outreachgate.ts sendConfirmed`, route, `outreach.mjs`, `secaudit.mjs`; vitest 6, unit 2. Sending stays off |
| 2f | Booking guard; assessments permission per test | verified | verified, unchanged | vitest: `assess-permitted.e2e`, `assessagent`, `assessment`, `scheduling-flow`, `schedprefs`, `correspondence-gates`: 43 pass |
| 2g | Recruiter intelligence, offers, outcome feedback | what exists, who consumes it | traced | audit 13.5 |
| 3 | Owner-only branches equal where a capability | `capability-equality.test.sql` extended | **built, not in effect** | `reviewband.mjs`, migration `20261211100000_send_review_band.sql`; test 7 of 7 manual, 7 of 7 engine (loadtest 46990754116). The applier's hunk is below; audit 13.6 for the others |
| 4a | The alarm's first production issues | read | proven in production | run 46981440858: "SIGNS low-sending", issue #1 (22:07 UTC), history kept 11 and 2 days |
| 4b | Missed-run detection | exists | on main | `late-job` (28 of 28 clock jobs read); plus B12 |
| 4c | The run deletion: what GitHub's API shows | audited | narrowed, the owner's | audit row L1; `prodalarm.mjs recordLine` prints the record's size each hour |
| 4d | Token expiry reporting | - | **unfinished** | audit row L21: two lines in `tick.ts` (the coordinator's file) and a new step in `watch.yml` |
| 5 | #23/#24/#25 in order twice; one Lovable handover; concerns listed | done | tested (isolated) | audit 13.8, 13.7; `docs/LOVABLE-DEPLOY-ASSURANCE.md`; loadtest 46990754116 |
| 6 | Audit section 13 | every row in exactly one class, with counts | written | 167 + 23 rows |

## The applier's hunk for the held band (agent EXE's file; not applied here)

`apply.mjs`, the one condition under "The owner's standing order" (line 17309 on `3332970`), and one import:

```diff
+import { sendsReviewBand, storedReviewChoice } from "./reviewband.mjs";
 ...
-  if (process.env.SEND_REVIEW !== "false" && !DRY_RUN && LEADS_THE_ROUND && ownerRound()) {
+  if (!DRY_RUN && LEADS_THE_ROUND && sendsReviewBand({ stored: await storedReviewChoice(db), owner: ownerRound() }).send) {
```

Before it: the owner decides that members are offered the switch (recorded as the owner's decision in the final
report). With the hunk and nobody having chosen, behaviour is exactly as today (unit check "review band"). Baseline:
7 postings in the owner's review band (round 46983934974). REFIXED: none applies (it parks and unparks nothing).

## Baselines and regression notes (each material change)

| Change | Before | Tested on | REFIXED | Can it lower sending? |
|---|---|---|---|---|
| Resume read-back on Node 20 | 0 of 50 read-backs passed; 38 of 50 sent the person's own page | the real module on Node 20.20.2 with pdfjs 6.5.438 and a printed file | none: the check never holds an application | no: it changes which page is attached (the tailored one, when it passes) |
| Clock note | indexes and nearby started at every loss of their record | the clock's own script, stand-ins | none | no: applying, measuring and the hourly readers are untouched (periods under a day never ask the note) |
| Confirmed send for a note | 6 notes on record for applications never sent | vitest, unit | none | notes only, and sending is off: a note for an application with no press, no receipt and no "by hand" is refused; the receipt or the person's "I applied" restores it |
| Calendar zone | every person's offered times named in Eastern | vitest with the calendar stand-in | none | no |
| Cancelled job alert | 3 of 5 wordings closed an application | vitest; 205 classifier tests; the held-out floor (unit, 71 of 75) unchanged | none | no: fewer false rejections |
| phones.yml limit | ended at 12, 14, 14 of 15 minutes | wfcheck | none | no |

## CI on this branch

| Run | Commit | Result |
|---|---|---|
| checks 46988261291 | `fe7f43f` | success (panel, fixtures, applier Node 20 and 22, window) |
| loadtest 46988293709 | `fe7f43f` | failure, rightly: migration #26 was not in the documented rollout; added to `docs/LOVABLE-ACTIVATION.md` |
| loadtest 46990754116 | `5f04abf` | success (rollout order twice, trusted-evidence, capability-equality 7 of 7) |
| checks 46994376986, e2e 46994380808 | `1042082` | checks cancelled by the next dispatch after panel (Node 20, `resume-readback.test.ts`), applier, applier-node22 and window had passed; e2e success (sizes 2, 5; fresh-person, refixed-offer, start-stop) |
| checks 46996923063 | `a9e84c4` (main `cd998b2` merged; the scan closure) | success: applier, applier-node22, fixtures, window, panel, gate-env (20, 1), gate-env (20, 40), gate-env (22, 1) |
| loadtest 46997572615 | `434c0aa` | success: the rollout order twice with #26 and #27; scan-closure fails without #27 and passes with it (21 of 21, 8 of 8, 12 of 12); capability-equality 7 of 7 |
| e2e 46999168134 | `434c0aa` (every migration; size 2; start-stop, held-fact, resolve-all, fresh-person) | failure in one step of 13: `journey.e2e.test.ts` "the day's cap", expected 0 received 1 at 00:17 UTC. Not the scan closure: the test counted the UTC day while `applications_today()` counts the person's own day since #25, so it failed every night between midnight UTC and midnight Eastern. Sizes, the four scenarios, the assessment lane and `assessments.e2e` (3 of 3) passed |
| e2e 47002444566 | `6ea347b` (the test counts the day the function counts; every migration; size 2; start-stop, held-fact) | success, every step |

Local on the final commit: unit 1,380 of 1,380 (Node 22) and 1,360 of 1,360 (Node 20.20.2; 11 TypeScript blocks run
on Node 22 only), tsc, eslint, wfcheck clean. Baseline on `3332970`: 1,365.

## Not done, and how to continue

- Token expiry (row L21): the two lines in `tick.ts`, then the new step in `watch.yml`.
- The look's script in `watch.yml` is at 19,980 of 20,000 characters: the next change to it must move text out first.
- `begin_submit` and `claim_next_job` still count the UTC day (ren-sys, unchanged).
- `verify.yml` on the clock, and its branch sign-in (rows O10, O12): after Lovable publishes.
- The code review skill was not run (it reviews the session's primary directory, not this worktree): the diff was
  read by hand, file by file.

## Top priority from the coordinator (23:27 UTC): the deep scan of `0949b97`, six findings

Effective state tested: the production structure with every migration to #25, as a real member session (session
user `authenticator`, role `authenticated`, the member's id in the token); and through PostgREST itself on port
3831 for five of the tries (the person's "done" 200; `resumed_at`, a score and a mail insert each 42501; a manual
set-aside 204). Full table: `docs/MASTER-REQUIREMENTS-AUDIT.md` 13.10.

| # | Finding | Verdict | Fix | Test |
|---|---|---|---|---|
| 1 | member-controlled `jobs.score` queues | partly genuine (6 of 6 tries accepted before) | migration #27 `jobs_score_trusted_guard`, `route_scored_job` for a trusted writer only; the panel's scorer on the server for an active person | `loadtest/scan-closure.test.sql`; vitest `activeperson` |
| 2 | self-reported assessment completion resumes | genuine, and wider (11 of 12 tries on the assessment's record accepted before; with the permissions written first, the executor could then be set to the agent) | `markAssessment` moves nothing; `resumeReported` on the engine's own evidence; #27 `assessments_trusted_guard` | scan-closure; vitest `assess-deadlines` (13 tests), `assessments.e2e` (database API, in e2e.yml) |
| 3 | fabricated confirmations through `emails` (retained) | stale: #24 refuses each, in its own words | #27 says it as restrictive policies too | scan-closure "evidence" 3 of 3 |
| 4 | routing through `jobs` (retained) | stale for sent state (#24); the rest is finding 1 | finding 1's fix; no column REVOKE (the engine shares the API role) | scan-closure "evidence" 5 of 5 |
| 5 | `callingStatus` and revoked members | genuine, narrow (a token not yet expired) | `activeperson.server.ts serverClientFor` | vitest `activeperson` (5 tests) |
| 6 | `saveCallingKeys` and revoked members | genuine, narrow | the same (and `clearCallingKeys`) | the same |

- Migration: `supabase/migrations/20261211110000_scan_closure.sql` (#27; after #25; needs #24). Applied twice on the
  effective structure: clean. Before it the adversarial test fails with 17 fabrications accepted; after it 21 of 21
  refused, 8 of 8 retained tries refused, 12 of 12 legitimate steps kept. `sec-isolation`, `trusted-evidence`
  (made to hold in both states: a member's own score is now refused, not routed), `capability-equality`,
  `person-day`, `booking-steps`, `fastlane`, `fitrank`, `sentby`, `adaptive` pass with it. `comms` fails the same
  with and without it (it wants `20261201150000`, never applied here).
- `loadtest.yml`: a new last step builds the structure without #27, requires the test to FAIL there, then requires
  it to pass with #27.
- Lovable: `docs/LOVABLE-DEPLOY-ASSURANCE.md`, "Scan closure": publish first, then #27, the verification query
  (expect `2, 3, true, 4`; `0, 0` today), rollback, and the re-scan request. A re-scan is needed.
- Residuals, said plainly: the owner's own panel session is a trusted writer until the engine login is provisioned;
  a person can still send their own unsent application back to the queue by hand, including one that waited on an
  assessment (their decision about the application; the Submit guards are in front); mail that really arrives in
  the person's Gmail is read as mail.
- Main was merged into the branch (`cd998b2`: gate-env, Lovable's commits); `unit.mjs` kept both sets of blocks.

