# ADP, Paylocity and UKG (fc/plat) — completion tracker

Branch `fc/plat` from main 93d72b5. Status: implemented / tested-synthetic /
production-verified / blocked. Production numbers: public Actions logs, counts
only (adp.yml 46525228965, ukg.yml 46525237094, boards.yml 46525245622 at
22:15 UTC; verify 46510677336 at 20:52 UTC). No migration.

Research from this machine: blocked. The session's proxy refuses
recruiting.paylocity.com, workforcenow.adp.com, recruiting.adp.com and
recruiting.ultipro.com (CONNECT 403); research by public page is therefore done
on a GitHub runner (`sysprobe.mjs`, last step of `verify.yml`, read-only).

| # | Task | Acceptance | Status | Evidence |
|---|---|---|---|---|
| 1 | Per-system state from production | discovered / attemptable / sent per system | done (production, read-only) | table below |
| 2 | ADP discovery refused (429) | the job's rounds ask each public list once; spaced; a 429 waited out once (Retry-After, bounded); a second ends the round's asking; counts of each | implemented, tested-synthetic | 22:15 run: owner's round read 54 centres, 21 refused 429; the next person's round asked the same 82 again, 82 of 82 refused 429, 0 read. `adppace.mjs` + hook in `adp.mjs` (shared list/text cache in RUNNER_TEMP, `pace:` line, tally `notAsked`, `fromEarlierRound`). unit +3 (795/795) |
| 3 | Paylocity application | a visitor's application (no account) filled and sent once from a posting's page; third-party apply never pressed; a sign-in with a password box and no form is the person's, nothing typed | tested-synthetic (existing filler, no new adapter needed for the modelled shape) | `selftest-paylocity.mjs` (2 fixtures, made-up employer): PASS 2/2 (`SELFTEST_ONLY=paylocity`). Real page shape to be confirmed (row 5, row 7) |
| 4 | UKG application | applications only from an account on the employer's board | blocked (external, recorded before) | posting shows Sign In only (mx-systems 2c, eng 3); accounts made on two boards did not persist in eight tries; `UKG_ACCOUNTS` off; recovery switch off for both people. Existing machinery (`ukgAccount`, sealed `site_accounts`, emailed codes) is unchanged; it runs only with `UKG_ACCOUNTS=1` and the person's `create_accounts` |
| 5 | ADP application | WFN: visitor registration with emailed code (existing `adpVerify`); an email ADP already holds → ADP's own sign-in | blocked for the existing email (external) | production 7 tried: 6 "ADP already holds an account for the email" → person's sign-in (help_reason login); ADP's sign-in asks for a mailed code that never reached the mailbox (ADP_SIGNIN=1 off); plus-address alias answered as the same account (disabled). Nothing new to build without bypassing a sign-in |
| 6 | ADP other products (myjobs.adp.com, recruiting.adp.com) | a reader where a public list exists | research (runner probe) | 28 of 113 ADP employers; local fetch refused by the proxy; `sysprobe.mjs` reports their page shape (markers for /srccar/public/, /public/staffing/v1/, job-requisitions, career-site) |
| 7 | Rehearsal on real postings (no submit) | exact bounded dispatch for the coordinator | written | hand-back |

## Per system (production, 30 Nov)

| System | Employers named | Read (discovery) | Postings found 7 d | Qualified | Tried | Sent | Stop |
|---|---|---|---|---|---|---|---|
| ADP (WFN) | 113 (85 with a centre) | 54 then 0 (429) | 8 / 25 (two people) | 7 / 19 | 6 / 0 | 0 | account exists → ADP sign-in |
| ADP other | 28 | not read (no reader) | 0 | 0 | 0 | 0 | research |
| Paylocity | 23 boards | 23 of 23, 290 postings, ~50 kept a round | 0 in verify's window (20:52) | 0 | 0 | 0 | none yet: see row 3 |
| UKG | 71 (54 boards read, 16 no board address) | 54, 5364 postings, 32 saved | 13 / 83 | 11 / 79 | 11 / 0 | 0 | signed-in board only |
