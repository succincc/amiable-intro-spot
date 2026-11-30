# Recruitment coverage beyond Workday (mx/systems) — completion tracker

Branch `mx/systems` from main f27c370. Status: implemented / tested-synthetic /
production-verified / blocked. Production numbers: public Actions logs, counts
only (verify 46487607109 on fx/integrate 18:44 UTC = main's reporters; apply.yml
lane logs of the 16 rounds 12:00-19:06 UTC, 45 Workday and 97 other lane jobs).
No migration.

| # | Task | Acceptance | Status | Evidence |
|---|---|---|---|---|
| 1 | Per-system production table | discovered / eligible / attempts / sends / confirmations / top stops per system | done (production, read-only) | table below |
| 2a | Workday account step drawn as a chooser | the "Create Account/Sign In" step whose title is the posting's, whose one control is the language picker and whose boxes sit behind "Sign in with email" goes to the wall path (ensureAccount; never a third party) | implemented, tested-synthetic | 16 claims in 16 rounds on 30 Nov ended "No submit button found after filling 0 fields" with the step `current step 1 of 6 Create Account/Sign In` in their own log (`signinstep.mjs`; 3-line hook in apply.mjs). Selftest "workday sign-in step": FAIL on f27c370 with the production note, PASS here (account made, requeued "registered", no third party pressed). In the same logs, the 29 claims that did reach the wall path signed in and went on to the form in the same run (next stop: the person's own questions). unit +1 |
| 2b | Lever employer questions (cards) | a box named `cards[<id>][field0]` with placeholder "Type your response" is read by its card's label | implemented, tested-synthetic | Lever lane 19:06 round (job 142105381262): 2 required boxes read as "type your response cards[…]" (one question for two), needs_help/incomplete. readLabel: card label for boxes only (never a radio/tick option). Selftest "lever cards": FAIL on f27c370 with the production note, sent here. Person 2 has 58 Lever postings queued |
| 2c | Genuine external checks (recorded once) | evidence, no bypass | recorded | iCIMS: hCaptcha on the email step ("Please Enable Cookies…", answer field present, email refused twice), 19:06 round. ADP: "an account already exists under this email" then ADP's own sign-in (Email or Mobile Number), 17:00 round. UKG: posting shows only Sign In, no boxes ("board takes applications only from a signed-in account"), 18:00 round. SmartRecruiters: DataDome. Ashby/BambooHR/JazzHR: reCAPTCHA at Submit (held + handed off). Lever: an invisible hCaptcha at the first step on one posting (coordinator). Eightfold: 12 queued but resting under the 3-checks-in-3-days rule (from the older email-door stops); 5 "please try again later" (portal refusal) |
| 3 | Reader rehearsal dispatch | exact apply.yml inputs, no submit, outbound protection holding | written (hand-back) | owner's lane none: 5 own-site postings queued and held by OWN_SITE_HOLD on timed rounds (lane logs: "held, not opened: 5"); trialpool: 0 parked postings a trial would put back. A hand-started run without submit sets OWN_SITE_HOLD 0 and is a rehearsal for everyone; person 2 (autopilot off, lane none) exits unopened |
| 4 | Board routing | board postings routed to an employer's own system, measured | measured: 0 of 0 | boardreport (verify 46487607109): LinkedIn/Indeed/ZipRecruiter/Monster/Glassdoor found 0 each in 30 days for both people; routes on record 0. Nothing to route: the board automation was removed on 30 Nov and the ZipRecruiter read-only search (names only) is off for both people. Owner decision in the hand-back |
| 5 | Per-system tracking | discovery, attempts, submissions, confirmations apart per system, in the existing reporter | implemented, unit-tested | platforms.mjs: `tracking:` line per system (discovered; eligible; attempts = claims, on N postings; submissions; employer confirmations), `defect or portal fault, by shape:` per system, and the named systems with nothing found. unit +1 |

## Per system, owner (person 1), 30 days (platforms.mjs, verify 46487607109)

found / qualified / tried / sent by ApplyNow alone / confirmed by the employer.

| System | Found | Qualified | Tried | Sent | Confirmed | Top stops (not sent, 30 d) |
|---|---|---|---|---|---|---|
| workday | 4031 | 343 | 387 | 169 | 123 | defect or portal fault 123, a person's answer 56, sign-in 28 (split below) |
| greenhouse | 362 | 48 | 87 | 52 | 33 | a person's answer 17, held after Submit 13, emailed code 3, check 2 |
| oracle | 46 | 30 | 23 | 13 | 6 | defect 5 (2 no submit button, 2 interrupted, 1 page issues), check 3, code 1 |
| eightfold | 33 | 13 | 11 | 6 | 6 | portal "please try again later" 5 |
| successfactors | 17 | 14 | 15 | 3 | 1 | sign-in 8, held 3 |
| own site (none) | 35 | 21 | 13 | 2 | 0 | held after Submit 8; OWN_SITE_HOLD on timed rounds |
| ashby | 60 | 6 | 11 | 1 | 0 | held (reCAPTCHA at Submit), handed to the person |
| smartrecruiters | 175 | 124 | 2 | 0 | 0 | DataDome; 125 set out |
| jobvite | 29 | 0 | 0 | 0 | 0 | 23 place not read (found elsewhere, undated) |
| icims | 20 | 9 | 6 | 0 | 0 | hCaptcha on the email step 6 |
| ukg | 13 | 11 | 11 | 0 | 0 | signed-in account only 10 |
| lever | 11 | 0 | 1 | 0 | 0 | 7 beyond the radius; 1 check |
| bamboohr | 10 | 9 | 9 | 0 | 0 | reCAPTCHA after Submit 7 (held, handed off) |
| adp | 8 | 7 | 1 | 0 | 0 | ADP's own sign-in; 6 set out |
| jazzhr | 4 | 3 | 3 | 0 | 0 | check 3 (held, handed off) |
| pinpoint | 3 | 2 | 1 | 0 | 0 | a person's answer 1 |
| workable | 0 | 0 | 0 | 0 | 0 | (person 2: 21 found, 19 qualified, never tried: autopilot off) |
| taleo, dayforce, avature, brassring, cornerstone, paylocity | 0 | 0 | 0 | 0 | 0 | catalogue: 27 / 21 / 14 / 6 / 11 / 11 employers, "nothing reads it" (no reader) |

Person 2 (autopilot off): qualified and queued greenhouse 1230, workday 2279,
ashby 962 (held), oracle 314, smartrecruiters 154 (DataDome), lever 59,
ukg 79, eightfold 35, successfactors 31, icims 21, adp 19, workable 19,
bamboohr 14, jobvite 11, pinpoint 8, jazzhr 7, own site 122.

Ranking (supply x feasibility x value), what limits each:
1. Workday: largest supply and the only system with proven volume; the
   account-step defect (2a) is this program's. The rest of its loss is the
   person's own questions (prior employment, "ever been employed by",
   sponsorship): answers, not engine.
2. Greenhouse: works (60%); losses are the person's answers and held presses.
3. Oracle: works (57%); 312 queued for person 2; defects 5 (2 "no submit
   button" logged before the page-offered evidence existed: not reproducible
   from the logs).
4. Lever: 58-59 queued for person 2; card questions fixed (2b); an invisible
   hCaptcha on some postings is the portal's.
5. Eightfold, SuccessFactors: work; held back by checks, sign-in and resting.
6. iCIMS, UKG, ADP, SmartRecruiters, Ashby, BambooHR, JazzHR: a genuine
   external check or account wall at the door (2c).

## Workday "defect or portal fault", by shape (verify 46498118040 on this branch, owner, 30 d)

134 in all: no submit button after 0 fields 53 (15 with the account step in
their note: fixed, 2a; 38 older notes written before the page's evidence was
kept, likely the same step, unverified), a screen refused only over the
person's own questions 30, the person's questions and others 31, other items
14 (not examined; unchanged on verify 46503011272 at fbb3c9b, which counts
relatives / non-compete / conflict-of-interest refusals as the person's), no
submit button after N fields 2, gave up 2, interrupted 2. So 61 of the 134
wait at least partly on the person's own answers, not on engine defects; 53
are "no submit button after 0 fields", 15 of them proven to be the account
step. `refixed.mjs` "workday-account-step"
offers the marked ones once after the fix (never a pressed one); the unmarked
are offered again by requeueStaleParked because apply.mjs changed. Postings
older than 14 days are not claimed (laneWindow).

Other systems' faults: oracle 5 (no submit button 0 fields 2, interrupted 2,
page named problems 1), eightfold 5 (the portal: try again later), ashby 1,
own site 1, successfactors 1, ukg 1 (page did not load), bamboohr 2, adp 1.

## Tests (synthetic)

- `node unit.mjs`: 701 passed (baseline 698; +3 checks: signinstep shape,
  faultShape/NAMED_SYSTEMS, the REFIXED entry).
- Selftest, new: "workday sign-in step" and "lever cards" each FAIL on f27c370
  with the production note and PASS here; "workday sign-in step, account
  creation off" PASS. Regression (targeted): workday (4 + 3 former-default
  cases), account, ukg (2), adp, security questions, own site sign-up, portal
  down/ashby/successfactors: all PASS (16 of 16 with the new ones).
- eslint (engine config) on every changed .mjs: clean. `node coverage.mjs check`:
  the written table is what the code says (lever now tier 3: a selftest form sent).
- code-review skill (low) on f27c370..HEAD: returned no findings (it may not
  have read this worktree); the diff was reviewed by hand: no value typed or
  pressed by the new code, no third party's sign-in reachable (ensureAccount's
  guard), the reporter prints coarse labels only.

## Reader rehearsal (task 3): the exact dispatch, after this branch is on main

Owner's lane `none`: 5 own-site postings queued, held unopened by
OWN_SITE_HOLD on timed rounds (the engine cannot otherwise reach them);
trialpool (verify 46487607109): 0 parked postings a trial would put back. A run
started by hand without `submit` sets OWN_SITE_HOLD 0, is a rehearsal for
everyone, and exits for person 2 (autopilot off, lane none) before opening
anything.

    gh api -X POST repos/succincc/amiable-intro-spot/actions/workflows/apply.yml/dispatches \
      -f ref=main -f 'inputs[ats]=none' -f 'inputs[max_jobs]=6' -f 'inputs[agent_trial]=3'

(`submit`, `as_scheduled`, `fresh_only`, `agent_trial_everyone` left out =
false; `quick` left out so the fixture gate runs first.)

Read in the `apply (none)` lane log, owner's round: `fall-back reader trial:
at most 3 posting(s) in this run (a rehearsal: filled, never sent)`; per
posting taken `fall-back reader: needs_help/dry_run; … N request(s) off the
employer's sites refused (by kind), 0 let through, N private box(es) never
typed into`; the run's `outbound:` line `… page navigations off the sites
refused N, landed off them 0; typing refused in a frame off the sites N;
presses held N`; `submit gate: 0 pressed`. Then verify.yml: agenttrial.mjs and
outboundreport.mjs. In the panel, each rehearsed posting's note "Dry run: the
fall-back reader filled N fields … Filled: <box> (<source>)" held against the
posting's own page. Stop on: any "let through" above 0, "landed off them"
above 0, any Submit pressed, or a box filled from anything but the profile and
the answers on file.
