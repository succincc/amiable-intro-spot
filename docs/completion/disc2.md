# Discovery, communication and final functionality (ef/disc2) — completion tracker

Branch `ef/disc2` from main 20a5b1f. Status: implemented / tested-synthetic /
production-verified / blocked. Production numbers from public Actions logs
(counts only): discover.yml 46456891757 (16:00 UTC, 20a5b1f) and verify.yml
46457244881 (16:02 UTC, ef/disc2 = main + tracker). No migration.

| # | Task | Acceptance | Status | Evidence |
|---|---|---|---|---|
| 1a | Where eligible supply comes from | per source, production | production-verified (reporters) | coverage.mjs, 30 days, owner: workday found 3475 / sent 168 / confirmed 124; greenhouse 349/49/32; oracle 40/12/6; eightfold 32/6/6; successfactors 17/3/1; own form 34/2/0; ashby 56/1/0. Discovery of employers' own sites, 14 days (6 rounds): owner additional and eligible 4 (12:30: 3; 16:00: 1, saved 1), person 2: 4 (16:00, report only). |
| 1b | Discovery: first saving round | gate passes, saves additional eligible only | production-verified | 16:00 run (20a5b1f): owner mode save, "gate passes over 4 round(s) (eligible 5, asked 623, failures 0%)", eligible 1, additional and eligible 1, saved 1, median age when met 7 h. Person 2 report only; verify 16:02: person 2's gate now passes ("eligible 4, asked 168, failures 2%"), next scheduled run saves for both. |
| 1c | Waste cut: empty sites | site with nothing on the page twice rests 2 weeks; its slot goes to the next sites; a read cut short by deadline/budget not counted; after a rest two in a row again; sites read ahead of their turn not read again within a day | tested-synthetic | Evidence: 14 days, owner 98 of 240 site reads "nothing listed", 13 "page not there", 7 read postings; person 2 109/18/3. `discofocus.mjs` `noteOutcome`/`resting` (empty twice -> rest 14 d; error/refusal/not-changed leave the count; a site with a wanted posting never rests); `discover.mjs` rotation over-asks up to 2x the slice and keeps the first non-resting rows. unit 672/672 (new check); discover e2e on the production structure 12/12. Production effect: from the next discover runs ("passed over this run N" in the log). |
| 1d | Geographically relevant sources | hospitals/universities/government/staffing; niche boards with official feeds | research | Near-home share already 75% of each run (`DISCOVER_NEAR_SHARE`). Catalogue: 2462 unplaced (1300 nothing recognised, 786 refused); on systems something here reads: adp 70, ukg 57, taleo 28, greenhouse 13, jobvite 10, paylocity 8 (read by adp.mjs/ukg.mjs/sysread/quick/boards by note, whatever their status). Not readable within the rules: dayforce 20, cornerstone 7, paycom 5 (token per visit), brassring 10 (session), neogov 3 (terms forbid programs). Official free feed for public-sector postings near the person: USAJOBS (row 2), waits on the owner's key. |
| 2 | USAJOBS one step | keyed path works (fixture); 3-line instruction | tested-synthetic | `unit.mjs` "usajobs: with a key, ...": usajobs.mjs run as the workflow runs it against stand-ins (loopback only, `searchBase`); 14 checks incl. headers, place+radius, saved row shape, report-only, no key, refused key, nothing secret printed. Saved fields all columns of `public.jobs` on the production structure. `docs/USAJOBS.md`. |
| 3 | Urgent-message accuracy | live marker; noticecheck | blocked (awaits Lovable publish) | panelcheck (verify 46457244881): "release marker: live 2026-11-30-4b545509b72c; main 2026-11-30-a100090ca371; behind". Live = d677e18's marker (04:45 UTC); the recording fix (urgent.server.ts, bd8cebe and earlier) is not live. noticecheck now: 6 rows (assessment 4, scheduling_link 1, deadline 1; mode live 5 / recorded 1; superseded 4, open 2); rows for one message 0; conversations with more than one told or open 2, of those from one sender 2 (must be 0); wrong by a fixed rule 0 of 6; missed 0 of 6; arriving to stored median 14 min. Notices not switched on. |
| 4 | Scheduling | fix only a concrete defect | no defect found | conversations.mjs: auto-reply off, all six reply kinds off (person's switches); interview requests 2; scheduling preferences not saved; booking requests 0; booking safety 0/0/0. actionable.mjs: 1 time-sensitive message (a scheduling link, paradox: "the person picks", notice told). vitest scheduling-flow, schedprefs pass. Booking from links stays off. |
| 5 | Assessments | backfill/administration synthetic end to end | tested-synthetic + production read | comms-check.test.ts (assessgap: fills each gap once, second run 0) pass; loadtest/comms.test.sql on disc2_x (every migration): "all checks passed" (agent refused without both permissions; person's own kinds). Production: 15 in 60 days, person 15, done by others 0; backfill would fill {} (13 open: 8 recorded at the employer's page with no mail, 4 invitation states no deadline, 1 mail states none). No employer permission in writing: no automation. |
| 6 | Voice | transcripts pass, no cost | tested-synthetic | vitest voice-transcripts, caller, calls: pass (no real calls; calls off for both people). |
| 7 | Lovable deployment + UI checklist | marker; pass/fail per item | done | Live behind main; no UI file differs between d677e18 and main (`git diff --stat d677e18 origin/main -- src/routes src/components src/hooks` empty). Checklist: hand-back table. uiwiring on main: 1 "no page calls yet" (startBackfill, redundant: setAutopilotRunning already dispatches the backfill); removed engine-side here -> 0 dangling, 0 to look at, 0 uncalled. tsc clean, sync-scripts 28/28, schemacheck 0 errors. |
| 8 | Historical outbound exposure | one paragraph | done | sec.md production evidence + outboundreport in verify 46457244881. |

## Review

`code-review` (medium) on 20a5b1f..HEAD: 3 important, 5 nits, all fixed in
2b7d261 (cut-short reads, count reset after a rest, read-ahead duplication;
distinct-site counts, comment, hotTiers list-only sites, USAJOBS override only
under USAJOBS_TEST=1, unit spawn timeout and finally). The rotation was also
run by hand over a 10-row list (two resting sites): turn 0 reads 0,3,4,5;
turn 1 passes over 4,5 (read ahead) and reads 6-9; with no state the slice is
unchanged (0-3).

## Tests

- `node unit.mjs`: 672 passed (baseline 670; 2 new checks).
- `npx vitest run`: 804 passed (29 skipped, DB-backed). `npx eslint ... "*.mjs"`: clean.
- `loadtest/discover/e2e.mjs` on disc2_x (ports 56630-56632): 12 of 12.
- `loadtest/comms.test.sql` on disc2_comms: all checks passed.
- vitest: sync-scripts 28; voice/caller/calls/scheduling/assessment/comms-check 103 passed (7 skipped: the DB-backed lifecycle e2e).
- `npx tsc --noEmit -p .`: clean. eslint engine config on changed .mjs: clean.
- `APPLY_SELFTEST=1 node selftest.mjs` (full, once, at 2b7d261): all 47 passed.
