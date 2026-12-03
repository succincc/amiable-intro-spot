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
| B3 | "Previous employers' addresses" step (other lane) runs out its 8 minutes every round, silently | 3 of 3 rounds: started 02:13:50/02:52:38/03:52:34, `timed out after 8 minutes` each, then `Terminate orphan process ... (python3)`. duckdb 1.4.1 has no wheel for Python 3.14 (ubuntu-26.04 image): pip compiles from source. The other lane (SmartRecruiters, Paylocity, iCIMS, ADP, UKG, Jobvite...) starts applying 8 min after every other lane, and no previous-employer address was ever looked up | engine | **T2 fixed** |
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
| T2 | duckdb from wheels only, 1.4.4 first (has cp314), 1.4.1 second; `python3 --version` printed | apply.yml (other lane step), resolve.yml (2 monitor steps, same defect, they had not run) | `pip download --only-binary=:all: --python-version 3.14 duckdb==1.4.1`: no distribution (that is what compiled); `==1.4.4`: wheel in 2.7 s | none: the address step asks the person once; postings parked on "previous employer's street address" return through the existing answer path when the person confirms |
| T3 | The claim's pass-over tally printed also when something was tried: `  - passed over by the claim's rules, left queued: N {...}` (the "In short" step already shows lines starting `  - `) | apply.mjs (one hunk after the verdict) | before: tally only when 0 tried | none: report only |

Safeguards untouched: begin_submit / submitgate / send_hold, STOP, the 300/day cap, per-employer limits,
never resending uncertain or confirmed submissions, human-check rests. Nothing here can lower sending.

## 3. Tests and CI

- Local: `node unit.mjs` all 1448 passed (new block "thru: the round's last lines reach the log...";
  the forusers wiring check now requires both round ends as `await exitFlushed(roundEnd(`);
  `npx tsc --noEmit -p .` clean; eslint (engine) clean; `node wfcheck.mjs` 55 files, 0 problems.
- checks 47034029131 on 606c0f7: gate-env (20,1), (20,40), (22,1) success; panel, applier-node22 success;
  remaining jobs: see hand-back.
- e2e 47034215309 on 606c0f7 (with_migrations, sizes 2 and 10, stop-at-submit, cap-at-submit,
  uncertain-after-submit, fair-share, outage): see hand-back.

## 4. Production slot requests (coordinator; main only, after merge)

- S1 (after T1-T3 are on main): the next timed round needs nothing dispatched; read its lane logs:
  every lane ends with "people's rounds done" and its `verdict:`; the other lane's address step ends
  in seconds with `Python 3.x` printed; the other lane's `  - passed over by the claim's rules` line
  names the rule holding the 102 SmartRecruiters postings.
- S2 (read-only, if a rehearsal is wanted sooner): `apply.yml` on main, inputs `ats=other`,
  `submit=false`, `max_jobs=10`, `quick=true`. About 10 minutes. Rehearsal: fills and stops, nothing
  sent; writes only the run's own claim/requeue marks. Expected: address step finishes, pass-over tally.
- The holds audit already queued (audit.yml only=holds): its per-employer human-check rest dates tell
  whether the eight resting employers rest on sightings older than three days (CHECKED reads
  `updated_at`, which any later write moves; the SmartRecruiters rule already moved to `job_events`).

## 5. Open, with continuation

- B4: once S1/S2 name the rule holding the 102 SmartRecruiters postings: if it is the employer rest on
  a refreshed `updated_at`, date sightings from `job_events` (as `walls.mjs sightingAt` does) in
  `apply.mjs` CHECKED and `peek.mjs restingEmployers` together.
- B2: read the run page's step summary of 47015143821 lanes `workday@0of3` / `workday@1of3`
  ("**Round degraded:** ...") in the browser; after T1 the reason is in the log.
- B7/B8/B9 belong to the person's answers and to REC3/EXE3.
