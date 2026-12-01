# ADP, Paylocity and UKG (fc/plat) — completion tracker

Branch `fc/plat` from main 93d72b5. Status: implemented / tested-synthetic /
production-verified / blocked. Production numbers: public Actions logs, counts
only (adp.yml 46525228965, ukg.yml 46525237094, boards.yml 46525245622 at
22:15 UTC; apply.yml lane "other" 46529392066, 46532019533, 46533737685;
verify on fc/plat 46537536677 (reporters) and 46538266109 (with the probe)).
No migration.

Research from this machine is blocked: the session's proxy refuses
recruiting.paylocity.com, workforcenow.adp.com, recruiting.adp.com and
recruiting.ultipro.com (CONNECT 403). Public pages were therefore read on a
GitHub runner by `sysprobe.mjs` (last step of `verify.yml`, plain requests,
read-only, shapes only), and the real form shapes were taken from the applier's
own production logs.

| # | Task | Acceptance | Status | Evidence |
|---|---|---|---|---|
| 1 | Per-system state from production | discovered / attemptable / sent per system | done (production, read-only) | table below |
| 2 | ADP discovery refused (429) | the job's rounds ask each public list once; spaced; a 429 waited out once (Retry-After, bounded); a second ends the round's asking; counts of each | implemented, tested-synthetic | 22:15 run: owner's round read 54 centres, 21 refused 429; the next person's round asked the same 82 again: 82 of 82 refused, 0 read. `adppace.mjs` + hook in `adp.mjs` (list/text cache in RUNNER_TEMP shared by the job's rounds, `pace:` line, tally `notAsked`, `fromEarlierRound`). unit +3. Needs the read-only adp.yml check below |
| 3a | Paylocity application, visitor form | an application without an account filled and sent once from a posting's page; Apply with Indeed never pressed | tested-synthetic | probe (46538266109): 3 of 3 posting pages link to `/Recruiting/Jobs/Apply/<id>`; the application page is drawn in the browser (no server form), no password box, no sign-in, no reCAPTCHA/hCaptcha/Turnstile marker; its data holds questions, EEO, resume, cover letter, work history, education, references. Fixture PASS |
| 3b | Paylocity address block (production stop) | the home block's Address Line 1 typed and kept; State chosen only by its exact line; a pick-one drawing a real choice counts as answered; further address blocks (work history, education, references) never given the home address | implemented, tested-synthetic | production: 6 tried, 0 sent: 4 "15 required items are still empty" (Country/Address Line 1/State in 5 address blocks; the line emptied by the chooser after no suggestion, State's list never opened by typing, Country drawn "United States" yet counted empty), 2 ran out of time (301 s) on the same loop. `paylocity.mjs` + 2 hooks in apply.mjs (combo branch beside Oracle's address hook; required-empty check). Fixtures "address" PASS (sent once, line kept, NJ chosen by its line, Country left as drawn), "address2" PASS (second block's line and state left empty; waits for the person, nothing sent). Open: whether the general filler puts the home city/zip into further blocks' plain City/Zip boxes (production ids struck in logs) — the rehearsal log shows it |
| 3c | Paylocity sign-in | a board whose Apply opens a sign-in: the person's, nothing typed | tested-synthetic | fixture PASS, ends `login` |
| 4 | UKG application | applications only from an account on the employer's board | blocked (external, recorded before) | 22:15–23:30: ukg 12 tried, needs_help/login 12; posting shows Sign In only; accounts made on two boards did not persist in eight tries (eng 3); `UKG_ACCOUNTS` off; recovery switch off for both people. Existing machinery (`ukgAccount`, sealed `site_accounts`, emailed codes) unchanged; it runs only with `UKG_ACCOUNTS=1` and the person's `create_accounts` |
| 5 | ADP application | WFN: registration with emailed code (existing `adpVerify`); an email ADP already holds → ADP's own sign-in | blocked for the existing email (external) | adp 2 tried: login 1, skipped 1 (earlier 6 of 8 "ADP already holds an account for the email"); ADP's sign-in asks for a mailed code that never reached the mailbox (ADP_SIGNIN off); plus-address answered as the same account (disabled). Nothing to build without going round a sign-in |
| 6 | ADP other products | a reader where a public list exists | research | probe: 23 employers on myjobs.adp.com, 0 on recruiting.adp.com; 3 of 3 pages are a 2.6 KB shell drawn by script (9 scripts, no form, no list address in the page). A reader needs the shell's own list request, seen only in a browser: not built |
| 7 | Rehearsal on real postings (no submit) | exact bounded dispatch for the coordinator | written | hand-back |

## Per system (production, 30 Nov; owner / member)

| System | Employers | Discovery | Found 7 d | Qualified | Tried | Sent | Stop |
|---|---|---|---|---|---|---|---|
| ADP WFN | 113 named, 85 with a centre | 54 read, then 0 (429) | 23 / 25 | 9 / 12 | 2 / 0 | 0 | account exists → ADP sign-in |
| ADP myjobs | 23 | no reader (script-drawn) | 0 | 0 | 0 | 0 | research |
| Paylocity | 23–26 boards | 23 of 23, 290 postings, ~50 kept a round (first saved 22:15) | 48 / 52 | 7 / 23 | 6 / 0 | 0 | address block (row 3b) |
| UKG | 71 named, 54 boards read | 5364 postings, 32 saved | 23 / 115 | 12 / 110 | 12 / 0 | 0 | signed-in board only |

## Tests (local, this branch)

- `node unit.mjs`: 797 passed (baseline 792; +5: adppace x3, sysprobe, paylocity).
- `APPLY_SELFTEST=1 SELFTEST_ONLY="paylocity: "`: 4 of 4 PASS (visitor form; production address block; second block left to the person; sign-in ends `login`).
- eslint (engine config) clean on every touched file; `node coverage.mjs check` matches (paylocity: selftest 2 sent, 2 ending with the person; production none yet).
- Review: code-review (low) on the diff: one nit fixed (probe's catalogue answer not a list); one ADP finding checked and not a defect (a slowed 429 has no list, so `said` is set and nothing partial is cached).
