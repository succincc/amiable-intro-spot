# Application diversity (ef/div) — completion tracker

Branch `ef/div` from main 20a5b1f. Status: implemented / tested-synthetic /
production-verified / blocked. Production numbers from public Actions logs
(counts only). No migration.

| # | Task | Acceptance | Status | Evidence |
|---|---|---|---|---|
| 1 | iCIMS (6) and Eightfold (11) re-offers verified | Each re-offer's outcome from a lane log | waiting on the first round on 20a5b1f | The fixes (5343c55, 6a6d744) are in 646e1fc and 20a5b1f only. No apply round ran on 646e1fc; the 15:00 round ran on 78de53b (before them): its census still shows needs_help icims 6, eightfold 22, and no "offered once more, a human check nobody saw" line. The first rounds on 20a5b1f (46455604513 by hand 15:54, 46456873943 timed 16:00) were still in their gate (self-test) at 16:10 |
| 2 | Why working platforms send few | Supply / stops by kind / starvation per platform | done (analysis) | verify 46423677814 (main 12:58) platforms/attempts/coverage; verify 46457991402 (ef/div) catalogue; apply 46445326958 (15:00): all 8 lanes "nothing was waiting" |
| 3 | Catalogue reporter | system x band x reader x found/eligible/tried/sent; last step of verify.yml; underserved named | production-verified (reporter) | `catalogue.mjs`; verify 46457991402 on ef/div printed it for both people; unit 7 checks |
| 4 | BambooHR / JazzHR hand-offs | Held by name and handed to the person unopened only where Submit meets a human check | implemented, tested-synthetic | Production record (verify 46423677814 attempts, 7 d): BambooHR 9 tried, 7 "filled N fields and pressed submit; the portal answered with a captcha challenge", 2 error, 0 sent; JazzHR 3 tried, 3 needs_help/captcha (one "please verify." after the press), 0 sent. apply.yml HOLD_SYSTEMS and HANDOFF_SYSTEMS "ashby,bamboohr,jazzhr"; syshandoff.mjs HANDED_BEFORE so lifting a hold offers the handed-over ones again. unit 3 checks + 2 expectations updated to the new value |

## Tests (synthetic)

- `node unit.mjs`: 680 passed (baseline 670 on main; 10 new checks; the two
  checks that read `HOLD_SYSTEMS: "ashby"` now read the new exact value).

## Production evidence (counts only)

Per platform, person 1 (autopilot on), 30 days, verify 46458841246 on
ef/div (16:05 UTC): found / qualified (at the bar, in reach) / tried / sent
/ confirmed by the employer.

| System | Found | Qualified | Tried | Sent | Confirmed | Where the rest went |
|---|---|---|---|---|---|---|
| workday | 3604 | 363 | 351 | 168 | 122 | (agent B's) |
| greenhouse | 349 | 45 | 77 | 49 | 32 | set aside: 159 distance, 40 place not read, 80 below the bar; stops: 12 held (Submit may have been pressed, form still there), 11 a person's answer, 3 emailed code, 2 human check |
| oracle | 40 | 28 | 22 | 12 | 5 | stops: 3 human check at the email step, 5 defect/portal (2 "no submit button" marked again after the APPLY NOW fix, 2 interrupted, 1 page issues), 1 emailed code; untried: 5 set out by the employer-wide human-check rule |
| eightfold | 32 | 13 | 22 | 6 | 6 | stops: 11 email-door human check (re-offer pending), 5 "please try again later" (marked) |
| successfactors | 17 | 14 | 15 | 3 | 1 | stops: 8 sign-in (5 walled after the first refusal in a run, 2 registration refused), 3 held, 1 defect |
| own form | 34 | 21 | 15 | 2 | 0 | stops: 8 held, 5 defect, OWN_SITE_HOLD on timed rounds |
| ashby | 56 | 5 | 11 | 1 | 0 | held by name since 30 Nov (picture challenge at Submit) |
| smartrecruiters | 171 | 121 | 2 | 0 | 0 | DataDome wall: 63 set out, 58 set out unopened (system-wide) |
| jobvite | 27 | 1 | 0 | 0 | 0 | 20 of 27 place not read (supply defect: the board's place not read) |
| icims | 19 | 9 | 6 | 0 | 0 | 6 email-door human check (re-offer pending); 10 place not read |
| ukg | 11 | 11 | 11 | 0 | 0 | 11 account required (re-tried 14:19 on 78de53b: 11 again) |
| bamboohr | 10 | 9 | 9 | 0 | 0 | 7 captcha after Submit, 2 error -> now held and handed over |
| adp | 7 | 7 | 2 | 0 | 0 | account (ADP sign-in) |
| lever | 7 | 0 | 1 | 0 | 0 | 7 of 7 beyond the radius (39 boards watched) |
| jazzhr | 4 | 3 | 3 | 0 | 0 | 3 human check -> now held and handed over |

Queue starvation, today's rounds 00:00-15:00 UTC (102 lane logs): every
greenhouse (19), oracle (11), none (10) lane run said "nothing was waiting";
other 7 of 10 (the 3 that ran tried UKG: 12/11/1, all account walls);
workday 35 of 50. The gate starts a lane for a parked posting it counts as
work (needs_help incomplete/dry_run/email_verification/registered) that the
round does not put back: lanes start for nothing, but no posting starves.
What limits non-Workday sends is supply: in the 15:00 round the whole
queue held 38 postings, 6 ready (2 own-site, held), 4 out of attempts.

Catalogue (verify 46458841246, catalogue.mjs): person 1, 5072 employers;
boards watched 1101 (greenhouse 273, workday 130, ashby 223, lever 36 of
them found nothing in 30 days); careers pages on the shared list not
watched as a board, by the system they run on: successfactors ok 146,
icims ok 130, oracle ok 114, eightfold ok 29, bamboohr ok 11, jazzhr ok 4;
not supported or failed: adp 70, ukg 57, taleo 28, dayforce 20, avature 14,
brassring 10, jobvite 10, paylocity 8, cornerstone 7, paycom 5; not named:
failed 2214, pending 518. Underserved within 50 mi (eligible not sent):
smartrecruiters 29 of 29 (DataDome), oracle 16 of 28, successfactors 9 of
11, own site 9 of 9, adp 5 of 5, icims 4 of 4, ukg 3 of 3.

## Why 0 were sent in 24 h (coordinator's question, 16:20)

Timed and fresh rounds 13:00-15:06 UTC (46424084263, 46425278666,
46434029243, 46435279919, 46445326958, 46446371556), every lane log:

- Ready within 28 mi and fresh ("standing:" line): 13:00 {workday 7, none
  2}; 14:00 {workday 15, ukg 11, adp 1, none 2}; 15:00 {none 2} (own site,
  OWN_SITE_HOLD on timed rounds). The 16:18 set (workday 36, greenhouse 3,
  icims 1, adp 6, none 4) arrived after 15:06; 46456873943 (16:00) is the
  first round to have it.
- Workday, 22 claims, 0 sent: 15 stopped on questions only the person
  answers (prior employment with the employer ~11; sponsorship / "prior to
  hire date" 3-question pages), 1 on the free model allowance, 4 "no submit
  button after 0 fields" on a page of Sign In / View All Jobs / Back to Job
  Posting, and the same employers "signed in at a wall that had rendered no
  fields, requeued" round after round (employer-2204a 3 rounds, e3b0d and
  e867b 2 each): a requeue loop until attempts run out (Workday, agent B).
- Other lane 14:00: 12 claims, 11 UKG signed-in-account boards, 1 ADP
  account exists: account requirements.
- Greenhouse (19 lane runs), oracle (11), none (10): nothing waiting.
- Person-side: 5 default facts held for confirmation (needs_sponsorship,
  over_18, can_background_check, veteran_status, willing_to_relocate); the
  Answers page's top stoppers are sponsorship (6 stops each, several
  wordings), willing to work at the location (5), reside within distance (3).
