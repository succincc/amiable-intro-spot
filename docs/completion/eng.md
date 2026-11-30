# Application engine (ov/eng) — completion tracker

Branch `ov/eng` from main d677e18 (main merged in at ce496ef, own-site hold). Evidence: public Actions logs — apply.yml run 46350529657 (jobs 141629338604 ashby, 141629338593 none, 141629338623 other), runs 46344928532 / 46281551475 (ashby), 46320899521 / 46338066677 (other); verify run 46330024917 (job 141557466435: attempts.mjs, platforms.mjs, recovered.mjs). Production numbers below are from those logs, counts only.

## Tasks

| # | Task | Acceptance | Status | Tests | Evidence / blocker |
|---|------|------------|--------|-------|--------------------|
| 1a | Ashby: why 6 of 6 stopped | cause read from the log, reproduced synthetically, fixed or restriction documented | tested-synthetic | selftest `ashby:` 3 cases PASS; unit 2 blocks PASS | Each of the 6 (and 1 on 29 Nov, job 141611574245): filled, pressed once, then reCAPTCHA's picture challenge (`bframe`) shown — Ashby gates its submission on the check's token. Settled as "pressed, not a confirmation", held as uncertain and counted "this program's to fix". The check itself is the portal's and is never got round. |
| 1b | Ashby: the check after Submit decided by evidence | not sent only when nothing left the browser; anything that left stays held | tested-synthetic | `ashby: Submit answered by the portal's own picture challenge…` PASS (captcha, nothingLeft, gate asked once, nothing received); `…after the application already left the browser…` PASS (unconfirmed) | `leftafter.mjs` (requests by kind and host class, never addresses or bodies); `apply.mjs` captcha branch + `stillNothingLeft` re-check when the application ends; `submitgate.mjs settleAfterPress` keeps a nothingLeft captcha; the press stays on record (never pressed again). `originOf`: a check after the press is the portal's. `humancheck.mjs`: a frame parked off the page or in a transparent holder is not "shown". |
| 1c | Ashby: resume into the right box | resume in `_systemfield_resume`, not the "Autofill from resume" drop zone | tested-synthetic | `ashby: its own form…` PASS (reproduced first: "Missing entry for required field: Resume") | `uploadKind` gives an autofill drop zone its own kind. Production: one Ashby attempt in 7 days ended "missing entry for required field". |
| 1d | Ashby: other widgets (29 Nov, job 141407857796) | — | found, not fixed | — | "Missing entry for required field: Current Location (a 'Start typing…' place picker) / What segment have you worked with? (tick list) / Do you have experience … remote teams? (Yes/No buttons)". Filed as error; the yes/no and tick list are the person's answers (answers pipeline); the place picker is this program's. One posting. |
| 1e | Coordinator: uncertain Ashby postings never re-offered | test | tested-synthetic | unit "refixed: an Ashby posting whose Submit was pressed … is never offered again, by any fix" PASS | `markedOfferable`, `mayOfferAgain`, `pressEvidence` keep both the held six and a nothingLeft stop out; no REFIXED entry can reach them. |
| 1f | Coordinator: receipt for an "unconfirmed" Ashby send | link it | blocked (not engine) | — | `uncertain.mjs` matches loose confirmations by the first word of the employer and two title words; `matchJob` (src/lib/classify.server.ts) did not link it (needs company tokens in subject/body; Ashby mails from ashbyhq.com, which carries no company). Mail-side change; left to the mail owner. The send it belongs to cannot be told from the logs (the 29 Nov press also met the picture challenge; the person may have applied by hand). |
| 2 | Own-site stops (board sign-up wall) | clear hand-off, nothing typed into a board's sign-up | tested-synthetic | selftest `own site: an Apply that opens a job board's sign-up page…` PASS; unit signupwall PASS | Both: "Apply now" → new tab, `/sign-up`, "Sign up to apply to remote jobs on the #1 remote work board", username + email, "Already a member? Log in"; the engine typed into it and filed "No submit button found" (this program's to fix). Now `signupwall.mjs` → `login` with a note that rests the employer ("only from a signed-in account"). Own-site postings are held in production anyway while OWN_SITE_HOLD=1. |
| 3 | Portal sign-in stops (lane other) | (a) fix, (b) clean hand-off | evidence recorded; no (a) defect the logs show | — | Lane other, 29–30 Nov: 11 × UKG ("board takes applications only from a signed-in account": the posting shows Sign In and Apply With LinkedIn only; UKG's own sign-up is email + password + Continue with Google). (b): accounts made there did not persist on two boards, eight tries (UKG_ACCOUNTS=1 off); clean hand-off already, and the employer rests 3 days after two. 1 × ADP ("an account already exists under this email"; ADP's own sign-in is "Email or Mobile Number" + Continue; recorded by shape) → (b), the person's account. SuccessFactors 7 parked (`sf-walled` 5, `sf-registration` 2, marked again after the fix: recovered.mjs). Never SSO, never a third party's sign-in. |
| 4 | Tier-2 systems | path or exact restriction | documented (table below) | leftafter covers every check-at-Submit system (BambooHR, JazzHR) | See table. |
| 5 | REFIXED | one per fixed stop, never a pressed posting | implemented | unit "refixed: the two own-site postings … offered once more" PASS | `board-signup-wall` (ats none, `No submit button found … Log in`). Ashby: none — the six were pressed (held) and a "Missing entry" refusal is not re-offerable by `mayOfferAgain`; unmarked parked postings are put back by `requeueStaleParked` after the merge anyway (`leftafter.mjs`, `signupwall.mjs` added to APPLYING_CODE). |
| 6 | Per-system table | five honest columns | done | — | below |

## Per system (person 1, 30 days, verify run 46330024917; synthetic = selftest.mjs on this branch)

| System | Recognised | Discovery reader works | Application workflow works (synthetic) | Production-proven submission | Blocker |
|---|---|---|---|---|---|
| Workday | yes | yes (`quick.mjs`; 2974 found) | yes (4 forms sent, 2 end with the person) | yes: 324 tried, 168 sent, 122 confirmed | queue waits on the person's answers (answers agent); 68–74 parked |
| Greenhouse | yes | yes (330 found) | yes (3 sent) | yes: 77 tried, 49 sent, 32 confirmed | 12 held unconfirmed; 11 answers |
| Oracle | yes | yes (`oracle.mjs`) | yes (1 sent) | yes: 22 tried, 12 sent, 6 confirmed | 3 email-step invisible check (unproven cause) |
| Eightfold | yes | yes (`boards.mjs`) | no fixture | yes: 22 tried, 6 sent, 6 confirmed | 11 "first step ran its own human check on the visit" (unproven: review.mjs), 5 "please try again later" (provider refusal); no page evidence in the retained logs to build a fixture from |
| SuccessFactors | yes | yes | yes (1 sent, account made) | yes: 15 tried, 3 sent, 1 confirmed | registration refused on 2 portals after the fix; 5 walled in-run |
| Own site (none) | yes | yes (`jobposting.mjs`) | yes (1 sent); board sign-up wall handed off (this branch) | 17 tried, 2 sent, 0 confirmed | OWN_SITE_HOLD=1 in production (outbound protection pending) |
| Ashby | yes | yes (`quick.mjs`; 46 found, 869 on the board list) | yes: sent through its own form shape (this branch); check-at-Submit → not sent / held by evidence | 3 tried, 1 sent, 0 confirmed (30 days); 7 of 7 presses since 29 Nov met the picture challenge | reCAPTCHA picture challenge at Submit for this browser: the person's (by hand or the extension). Not got round. |
| SmartRecruiters | yes | yes (146 found) | no (never reaches a form) | no: 2 tried, 0 sent | DataDome check (`captcha-delivery` frame on an otherwise empty page) before the form; 113 parked (63 opened + 51 set out by the weekly system rule, walls.mjs). Real check; stays. No public application API without the employer's key. |
| iCIMS | yes | yes (`icims.mjs`) | email step only (`icimsDoor`) | no: 6 tried, 0 sent | 6 × email step refused twice with an invisible hCaptcha's field present (unproven cause, review.mjs) |
| UKG | yes | yes (`ukg.mjs`) | ends with the person (2 fixtures) | no: 11 tried, 0 sent | applications only from a signed-in account; accounts made did not persist (UKG_ACCOUNTS off); recovery switch off for both people |
| BambooHR | yes | yes (`boards.mjs`) | general form engine; no fixture of its own | no: 9 tried, 0 sent | 7 × reCAPTCHA challenge after Submit (now decided by what left the browser), 2 × the person's answers |
| JazzHR (applytojob) | yes | yes | general form engine | no: 3 tried, 0 sent | 3 × human check ("please verify"); 1 queued, resting |
| ADP | yes | yes (`adp.mjs`) | ends with the person (1 fixture) | no: 1 tried | account exists under the email; ADP's own sign-in recorded by shape |
| Jobvite | yes | yes (21 found) | none proven | no: 0 tried | 16 of 21 place not read; none qualified |
| Lever | yes | yes | general form engine | no: 1 tried | 1 × human check |
| Pinpoint | yes | yes | general form engine | no: 1 tried | the person's answer |
| Workable | yes | yes (`sweep`) | none proven | 0 tried (19 queued for person 2, autopilot off) | none seen yet |
| Paylocity, Taleo | yes | reader, not yet seen in production | none | none | no supply |
| Avature, BrassRing, Cornerstone, Dayforce | yes | no (feed cut / session / token) | none | none | no reader; no supply |

## Checks (this branch)

- `node unit.mjs`: all 609 passed (baseline 601 + 8 new; main's own additions included).
- targeted selftest: `ashby:` 3/3, `own site: an Apply that opens` 1/1.
- full selftest, vitest, tsc, eslint: see the last checkpoint below.
