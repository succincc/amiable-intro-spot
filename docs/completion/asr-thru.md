# asr-thru: application throughput (ASSURANCE, 3 Dec 2026)

Branch `asr/thru` from main `070e15f`. Evidence: apply rounds 47015143821 (timed, 01:52 UTC dispatch),
47021696519 (timed, schedule), 47028313677 (fresh); 27 lane logs and 3 gate logs read with `gh api`.
Counts only; employers never named. No migration. No production workflow dispatched.

Note on the logs themselves: 15 of the 27 lane logs are cut at exactly 65,536 bytes of the owner's
held output (item T1), so every figure taken from a busy lane below is a **lower bound from a partial
log**. The queue figures come from the owner's start-of-round lines, which are before the cut.

## 1. Bottlenecks, quantified

| # | Bottleneck | Evidence (production, counts) | Whose move | This branch |
|---|---|---|---|---|
| B1 | Lane logs cut at 64 KiB: verdict, "applied N, need you M", what was spent, the round's database line and "round degraded: why" lost | 15 of 27 lanes end at 65,535-65,568 bytes after `==== person 1 of 2`; none of those 15 has "people's rounds done"; all 12 shorter lanes have it. Reproduced locally: 300,010 bytes written, 65,536 read | engine | **T1 fixed** |
| B2 | The two Workday lane failures of 47015143821 (`workday@0of3`, `workday@1of3`, exit 75) | Exit 75 is `forusers.mjs roundEnd`: `roundVerdict` not ok = writes that could not be persisted, or the database unreachable mid-round (`budget.mjs`). The line saying which was printed after the cut (B1) and is in the run page's step summary only (not readable through REST). The applier itself was mid-posting at the cut; no claim of a send is affected (every press is written before it is made) | engine (visibility) / database | T1 makes the reason visible next time; cause itself **too few to tell** (2 lanes, 1 round) |
| B3 | "Previous employers' addresses" step (other lane) runs out its 8 minutes every round, silently | Step timings (jobs API) of 14 rounds from 2 Dec 08:22 to 3 Dec 04:06: 492-493 s every time (the 8-minute limit), and no line of its own ever printed. In the three logs read: started 02:13:50/02:52:38/03:52:34, `timed out after 8 minutes` each, then `Terminate orphan process ... (python3)`. duckdb 1.4.1 has no wheel for the image's Python 3.14.4 (shown in CI): pip compiles from source. The other lane (SmartRecruiters, Paylocity, iCIMS, ADP, UKG, Jobvite...) starts applying 8 min after every other lane, and no previous-employer address was ever looked up | engine | **T2 fixed** |
| B4 | Queue starvation: lanes report "No queued X jobs left" while postings are queued | Round 47021696519: 32 of 36 worker claim loops across 9 lanes ended "No queued ... left"; queued 166 of which ready (in reach, fresh, attempts < 3) smartrecruiters 102, greenhouse 19, none 8, workday 2. The other lane said "No queued other jobs left" 4 times beside 102 ready SmartRecruiters postings. The claim's pass-over tally was printed only when nothing was tried | engine (diagnosis) | **T3**: tally printed always; the rule holding the 102 is read in the next round (slot request S2) |
| B5 | Needs_help 841 by system | workday 353, ashby 166, greenhouse 146, smartrecruiters 37, eightfold 24, jazzhr 18, adp 17, oracle 16, lever 11, bamboohr 10, pinpoint 10, ukg 10, none 10, successfactors 8, icims 3, paylocity 2 (47028313677 owner's line) | see B6-B8 | analysis |
| B6 | Ashby 166 (+ JazzHR 18, BambooHR 10 = 194) | `HOLD_SYSTEMS`/`HANDOFF_SYSTEMS: ashby,bamboohr,jazzhr` (apply.yml, 30 Nov: Ashby answers Submit with a picture challenge; BambooHR 7 of 9 captcha; JazzHR 3 of 3). Handed to the person unopened: 26 in the ashby lane of 47028313677, 1 in 47015143821. Not a defect; owner decision already listed ("Ashby and JazzHR hand-over") | owner | none (never bypass a human check) |
| B7 | Workday 353 | Of 71 Workday outcomes visible in the partial logs: 57 stopped on a required question with no answer on file, mostly prior employment at this employer, also over 18 and citizenship (person / recognition layer; 7 of them also waiting on the free model allowance); 9 never reached a form; 2 no Submit button; 2 skipped; 1 other; 0 sent | person, REC3, EXE3 | none here |
| B8 | Greenhouse 146 | Of 43 visible outcomes: 40 required question unanswered; 2 sent (`applied`); 1 other | person, REC3 | none here |
| B9 | Free model allowance spent before 04:00 UTC | owner's line: 186 used of 450 at 02:14, 408 at 02:52, 455 at 03:52; 163 fall-back lines ("at its free limit for now") in 47015143821; 7 Workday postings parked `[waiting on the free model allowance]` (requeued after 6 h by apply.mjs) | REC3 (answers) | none here |
| B10 | Idle lane cost | ashby/none/oracle lanes with nothing claimable: 1.5-2 min each (checkout, cache, install, `node unit.mjs` 45-65 s with Playwright present, peek); 2-3 such lanes a round | engine | none: the in-lane unit run is not redundant (it runs the Playwright-guarded checks the gate cannot) |
| B11 | Submission confirmation | 3 lever outcomes "Submit was pressed, and what followed was not a confirmation" (held `uncertain`, never resent); 24/14 parked postings not offered again because Submit was or may have been pressed (correct) | safeguard | none (never resend) |
| B12 | Cadence vs work | timed every 3 h (`26 */3 * * *`) plus fresh rounds; per lane per round 0-14 postings started against `MAX_JOBS` 60: work, not lane capacity, is the limit (B4, B7) | - | none |

Sent today (owner's line): 4 of 300 at 02:14 UTC, 10 of 300 at 03:52 UTC (greenhouse 10 in the last 24 h).
The owner's round printed "Autopilot is on" in all 28 owner runs of these three rounds; the second
person's round printed "Autopilot is off".

## 2. Fixes

| # | Fix | Files | Baseline -> after (isolated) | REFIXED |
|---|---|---|---|---|
| T1 | `flushexit.mjs exitFlushed(code)`: waits (bounded 60 s) until stdout/stderr are drained, exits with the same code. `forusers.mjs` ends both round paths through it; `apply.mjs`'s final exit too (one line) | flushexit.mjs (new), forusers.mjs, apply.mjs (2 one-line hunks: import, final exit) | child printing 300,010 bytes then exiting, read slowly: before 65,536 bytes and no last line; after 300,010 bytes, last line present, exit code 3 kept (unit check) | none: logging only, no posting parked by it |
| T2 | The other lane's address step gets Python 3.12 (`actions/setup-python@v5`, as natcat.yml/natcold.yml since 30 Nov) and installs duckdb from wheels only (1.4.4, then 1.4.1); `python3 --version` printed | apply.yml (one step added before the address step, its install line changed) | CI on the runner image (checks 47036503765, applier job): Python 3.14.4; duckdb 1.4.1 "no wheel for this Python (pip would compile it)"; 1.4.4 has one, but pip on the runner's Python installs for the user only and `python3 -I` (how employerplaces.py runs) then says "No module named 'duckdb'": so a pin change alone would not have worked. The path now in apply.yml, on the same image (checks 47039652996, applier job 144024584612): setup-python 0 s, Python 3.12.16, duckdb 1.4.4 installed from a wheel and imported under -I in 2 s (before: 492-493 s timeout, nothing imported) | none: the address step asks the person once; postings parked on "previous employer's street address" return through the existing answer path when the person confirms |
| T3 | The claim's pass-over tally printed also when something was tried: `  - passed over by the claim's rules, left queued: N {...}` (the "In short" step already shows lines starting `  - `) | apply.mjs (one hunk after the verdict) | before: tally only when 0 tried | none: report only |
| T4 | An employer's rest after three human checks in three days dates each check by the event log (`job_events` kind waiting, written by the database when the posting was set out), not by `updated_at`, which any later write moves; an unreadable log reads as before. The claim (apply.mjs CHECKED) and the peek (peek.mjs, from 45 minutes later, so it stays a superset of the claim) | sightings.mjs (new), apply.mjs (one hunk in the CHECKED block + import), peek.mjs (one hunk + import) | fixture: 3 checks with no event in the window and `updated_at` yesterday: before counted (rest), after not; 3 with events inside: counted as before; log read fails: all 6 counted as before | none: the postings it frees are still queued (never parked); it never opens past a check (an opened posting meeting a check is held as before) |

Safeguards untouched (T4 only narrows a rest whose checks are older than three days by the log): begin_submit / submitgate / send_hold, STOP, the 300/day cap, per-employer limits,
never resending uncertain or confirmed submissions, human-check rests. Nothing here can lower sending.

## 2b. Isolated proof of T4 (local Postgres 16, database thru4_x from cmp_tpl2, PostgREST on 3450)

The production structure has `trg_touch_jobs` (BEFORE UPDATE, every column): any write to a posting sets
`updated_at = now()`. Seeded 6 captcha postings at two made-up employers (3 each), set one employer's
set-out events 6 days back, then wrote `score` on its postings (a bookkeeping write). The claim's own
query and counting, through PostgREST:

| | employers resting |
|---|---|
| before (updated_at) | 2 |
| after (event log) | 1 (the other's 3 checks are older than three days by the log: `olderByLog` 3) |
| peek, before / after | 2 / 1 |
| event log unreadable (table renamed in the request) | 2 (as before) |

## 3. Tests and CI

- checks.yml gains one report step (applier job, continue-on-error): the runner's Python, whether duckdb 1.4.1 and 1.4.4 have a wheel for it, and whether the address step's install works.

- Local: `node unit.mjs` all 1448 passed (new block "thru: the round's last lines reach the log...";
  the forusers wiring check now requires both round ends as `await exitFlushed(roundEnd(`);
  `npx tsc --noEmit -p .` clean; eslint (engine) clean; `node wfcheck.mjs` 55 files, 0 problems.
- Final head 83077aa: checks 47039652996 (gate-env (20,1), (20,40), (22,1), applier, applier-node22, window, panel, fixtures): all success; e2e 47039189404 on 8c58190 (with migrations, sizes 2 and 10, stop-at-submit, cap-at-submit, uncertain-after-submit, fair-share, outage): success (the final head differs only in blockclass.mjs's write conditions and docs).
- Earlier: checks 47036503765 on d2b8e39: all 8 jobs success. - checks 47034029131 on 606c0f7: gate-env (20,1), (20,40), (22,1) success; panel, applier-node22 success;
  remaining jobs: see hand-back.
- e2e 47034215309 on 606c0f7 (with_migrations, sizes 2 and 10, stop-at-submit, cap-at-submit,
  uncertain-after-submit, fair-share, outage): see hand-back.

## 4. Production slot requests (coordinator; main only, after merge)

- S1 (after T1-T3 are on main): the next timed round needs nothing dispatched; read its lane logs:
  every lane ends with "people's rounds done" and its `verdict:`; the other lane's address step ends
  in seconds with `Python 3.x` printed; the other lane's `  - passed over by the claim's rules` line
  names the rule holding the 102 SmartRecruiters postings; with T4, a line "human checks met more than three days ago by the event log ... not counted for an employer's rest: N" where N > 0 means rests were outliving their three days.
- S2 (read-only, if a rehearsal is wanted sooner): `apply.yml` on main, inputs `ats=other`,
  `submit=false`, `max_jobs=10`, `quick=true`. About 10 minutes. Rehearsal: fills and stops, nothing
  sent; writes only the run's own claim/requeue marks. Expected: address step finishes, pass-over tally.
- The holds audit already queued (audit.yml only=holds): its per-employer human-check rest dates tell
  whether the eight resting employers rest on sightings older than three days (CHECKED reads
  `updated_at`, which any later write moves; the SmartRecruiters rule already moved to `job_events`).

## 5. Open, with continuation

- B4 evidence so far: "employers whose portal asked for a human check three times in three days, resting" reads 8 in every round from 2 Dec 08:16 to 3 Dec 03:52 (20 hours), and the 101-102 ready SmartRecruiters postings were never opened in any log read. A rest of three days that never moves in 20 hours suggests sightings dated by a refreshed `updated_at`; not shown (the holds audit or S1 shows it).
- B4: T4 dates the rest by the event log (built, tested in isolation). Whether it frees the 102 is not shown: S1 reads the other lane's "human checks met more than three days ago by the event log" count and its pass-over line. If the rule holding them is another one, that line names it.
  a refreshed `updated_at`, date sightings from `job_events` (as `walls.mjs sightingAt` does) in
  `apply.mjs` CHECKED and `peek.mjs restingEmployers` together.
- B2: read the run page's step summary of 47015143821 lanes `workday@0of3` / `workday@1of3`
  ("**Round degraded:** ...") in the browser; after T1 the reason is in the log.
- B7/B8/B9 belong to the person's answers and to REC3/EXE3.

## 6. Added scope (owner, 3 Dec): blocked applications by what really blocked them

Built: `blockclass.mjs` (pure classifier, bounded re-offer, same-vacancy routing, read-only report);
one call in `apply.mjs` after `requeueStaleParked` (leading lane, never in a rehearsal); `audit.yml`
holds mode also runs `node forusers.mjs blockclass.mjs`. It reads the notes the existing classifiers
write (`humangate.mjs holdClass` for captcha rows, which already separates rendered / false / rule /
setting / rate limit; `ruleheld.mjs`; `signinrest.mjs`), so nothing is re-judged twice.

| Class | What | Production evidence available now | Automatic action |
|---|---|---|---|
| (a) genuine | a challenge rendered on the posting; a system the owner hands over (HANDOFF_SYSTEMS: ashby 166, jazzhr 18, bamboohr 10 = 194 of 841 needs_help, 47028313677); a sign-in/account only the person holds (ADP "account already exists": 17 adp parked, 7 set out in 47015143821's other lane); a job board's own-site application | per-system totals only; 3 "a human check, seen on the page" (one lane's verdict: lever, 47021696519; met after Submit was pressed, so held unconfirmed and never re-offered) | none (never bypassed). The same vacancy open under another address of the person's record is reported (`alternativesFor`); otherwise the parked posting is the hand-off (link and note on the review page) |
| (b) form failure filed as verification | captcha with nothing rendered (invisible field, refusal with nothing shown, words only), a rule's own set-out, an email step refused "and showed no human check" | 1 of 34 recap rows readable in the 13 untruncated lane logs | offered again, bounded |
| (c) session | the portal signed out / session expired; "never tried: an earlier posting's sign-in refused this run"; a saved sign-in the portal refused (counted, **never** re-offered from here: lock-out risk) | 1 of 34 (a saved sign-in refused) | expired/never-tried: offered again, bounded; refused credential: person/portal reset |
| (d) technical | timeouts, closed/detached frames, blank or redrawn pages, failed navigation ("Never reached an application form", "No submit button found after filling 0 fields"), busy servers, rate limits | 5 of 34 (4 no form, 1 no submit after 0 fields) | offered again, bounded |

Bounds of the automatic offer (`recoverableOffers`): status needs_help; class b, c (not a refused
credential) or d; `attempts` below 3 and **kept** (the claim's own `attempts=lt.3` stops it at three
opens in all); parked 12 h or more; never `applied_at`, `confirm_state`, `confirmed_at`,
`submitted_at`, `send_hold` (feature-detected), help_reason unconfirmed/interrupted/submitting, a
note saying Submit was pressed, or anything `submitgate.mjs sentPerhaps`/`mayOfferAgain` refuses;
the PATCH repeats those conditions. A check met again is held again; an employer resting after three
checks stays resting at the claim (T4 dates that rest). Nothing can lower sending.

Measured (isolated, unit fixture of 19 notes production writes): classes a 4, b 3, c 2, d 7, person 1,
pressed 2; offered now b 3, c 1, d 5 (the rest: under 12 h, at 3 attempts, or a refused sign-in);
dry run writes 0; every write carries status, attempts<3 and submitted_at guards and never resets
attempts. Production stock per class and per system: **not measured** (no production read is
allowed to agents): slot S3 below. From the evidence readable today (34 recap rows of untruncated
lanes, 3 rounds): person 25, d 5, b 1, c 1, pressed 2, a 0: too few to tell for the stock.

Alternatives for (a), structurally: discovery merges the same vacancy from several sources into one
row kept under the employer's own address (`samejob.mjs mergeSame`), so a second row of the same
vacancy is rare; the employer-direct route is held in timed rounds by `OWN_SITE_HOLD=1` (until the
engine's own pages have outbound protection, apply.yml); no supported integration submits for
Ashby/BambooHR/JazzHR without the employer's own key. Expected recovery through routing: small;
S3 gives the count (`genuine (a) N: the same vacancy open under another address M`).

Production slot S3 (after merge; read-only): `audit.yml` on main, `only=holds`. About 20 minutes;
reads each person's needs_help postings and the open/sent postings (titles, employers, places for
the same-vacancy key, never printed); writes nothing. Expected lines: `blocked applications: N
parked; by class {...}; offered again now {...}; ...; genuine (a) N: the same vacancy open under
another address M, already sent there K, the person's hand-off H` and the per-system breakdown.
After: the next timed round's leading lane (workday@0of3) prints `offered again automatically, a
block that was not the employer's requirement ...: N {"d/workday": ...}`.
