# Assurance: agent EXE tracker (continues `ren-exe.md`)

Branch `asr/exe` (from main 3332970). Status words: built / tested (isolated) / on main / proven in production.
Nothing here is on main or proven in production unless a row says so.

## Increment 1: certification runs what production runs

Baseline: 0 jobs in checks.yml ran the unit checks without the browser library; apply.yml's gate does (Node 20,
nothing installed). Rounds 46976072429 and 46976973388 stopped there on 2 Dec on code that was green in checks.yml.

| # | Requirement | Acceptance | Status | Evidence |
|---|---|---|---|---|
| 1a | checks.yml job `gate-env` | apply.yml's gate, step for step up to the unit checks: checkout depth 40, Node 20, top-level env, nothing installed, `node --check` on every script, `node unit.mjs`; every other bare environment once | built; CI run below | three environments: Node 20 depth 40 (apply.yml gate), Node 20 depth 1 (successfactors.yml, tailor.yml: unit checks first), Node 22 depth 1 (workflows that run root scripts on Node 22). The gate's first step (the database breaker's gate) reads production and is not run; its script is held to the static check |
| 1a | Probes never skipped where the library is | `UNIT_REQUIRE_PROBES=1` in checks.yml `applier` and `applier-node22` | built | unit "gate-env: the jobs that install the browser library require the applier probes" |
| 1b | A future workflow cannot escape | unit fails when a step runs a root script where nothing is installed on a Node the job does not reproduce, or runs a shared check the job does not, or the job installs something / stops listing | built, tested (unit, 5 mutation cases) | `gateenv.mjs bareSteps/gateCover/uncovered`; 158 such steps in 55 workflows today (Node 20: 105, Node 22: 51, runner's own: 2), 117 distinct scripts, 0 uncovered |
| 1c | Static check | no module reached through static imports from a bare step's script imports a package at top level (or a missing file); offenders listed by module and entry script | built, tested (unit, 6 cases) | `gateenv.mjs offenders`: 0 today; `apply.mjs` is named when asked (imports playwright), as the proof the check sees it |
| 1d | Deployment compatibility | size tests on the realistic form on the production structure WITHOUT #23/#24/#25 | built; e2e run below | `stack.mjs E2E_WITHOUT` (only the newest migrations may be left out), e2e.yml input `without` (size tests only) |

CI (branch `asr/exe`):
- checks 46988299861 on 8a1c777: all 8 jobs passed (gate-env 20/40, 20/1, 22/1; applier and applier-node22 with the
  probes required: 1349 checks on Node 20 against 1348 in gate-env, where the two probes are one "not run here"
  check; fixtures; window; panel). gate-env on Node 20: "no browser library", "unit: all 1348 passed", "gateenv: 0
  uncovered, 0 offender(s)".
- checks 46992385628 on 7c9dd35 (the reader's two review fixes, the e2e switch): gate-env x3, applier,
  applier-node22, panel passed; fixtures and window still running at hand-back (neither commit after 8a1c777
  touches applying code).
- e2e 46988303729 on 8a1c777: FAILED at the size tests on my own rule ("only the newest migrations may be left
  out": #22 is later by timestamp than #23 and is applied). Fixed in 7c9dd35 (left out by name).
- e2e 46989812098 on 7c9dd35, `with_migrations=true`, `without=20261208110000,20261209100000,20261210100000`,
  sizes 2, 5, 10: PASSED. 67 of 70 migrations applied; realistic form; 4/4, 10/10, 20/20 ordinary postings
  applied; sent twice 0; another person's details 0; refused incomplete 0; nothing behind a check or broken
  recorded as sent. Isolated and synthetic: not production.

Limits, said plainly:
- The static check follows imports, not child processes. The 2 Dec defect was a spawned probe; what catches that
  class is the job itself running `node unit.mjs` with nothing installed (it did: reproduced locally in a copy of
  the tree without node_modules, 1368 passed, probes "not run here").
- "Runner's own Node" (2 steps: jobs that set up no Node) cannot be pinned by any job; they are held to the static check only.
- On the bare baseline (no migrations at all) the review's record does not exist, so nobody can be seeded confirmed
  and the realistic form cannot be sent there by design; the compatibility run is production's own state (every
  migration but the three not applied).
- apply.yml (LIFE's) is not edited: its lanes run the unit checks after the install, where the probes run anyway.

Local reproduction for any agent before a push (no shared node_modules touched):
`S=$(mktemp -d); git ls-files | grep -v '^node_modules' | tar -cf - -T - | tar -xf - -C "$S"; (cd "$S"; for f in *.mjs; do node --check "$f"; done; node unit.mjs | tail -2; node gateenv.mjs | tail -1)`

Proof the job sees the defect of 2 Dec: in a copy of the tree with nothing installed, with the hotfix's guard taken
out again, `node unit.mjs` fails on exactly the two checks that stopped the rounds (parity, accuracy: 2 failed, 1367
passed); with the guard, all pass and the probes are named as not run.

Review (code-review skill, on the worktree): 2 findings fixed (a matrix this reader cannot list was dropped, now
"unknown" and reported; a job line with a trailing comment), 1 not a defect (unit.mjs already fails on
`UNIT_REQUIRE_PROBES=1` when the probes are skipped, line 12030).

## After increment 1 (on main as cd998b2): what round 46983934974 showed, fixed

Production evidence read from the round's own public lane logs (2 Dec 22:20 UTC, main 3332970; 0 sent, 51 set out).
Everything below is built and tested in isolation; none of it is proven in production until a round on main runs it.

| # | Production shape (count) | Root cause | Fix | Baseline -> result (isolated) | REFIXED |
|---|---|---|---|---|---|
| A | Workday "No submit button found after filling 0 fields. The page offered: ... Decline / Accept Cookies ..." (5) and "Never reached an application form" with Apply still on the page (1 of 3) | not the banner: the POSTING's page had drawn nothing when the way in was looked for, so no banner was answered and Apply never pressed; the step loop's reload then drew the posting itself | `blankscreen.mjs giveDoorTime` (wait, then one reload, BEFORE the way in is looked for), hook in `revealForm` | selftest `workday door`: FAIL before ("Never reached an application form", the same log lines as production) -> PASS, sent once, banner answered once | `workday-blank-door` |
| B | Greenhouse "country country country phone" required and empty: 20 of 20 forms reached (25 "missing" lines); 90 parked postings carry it | the live group is a fieldset whose legend is "Phone": the list read as a phone field and was answered with the phone NUMBER; its 244 lines carry no roles, so read-back repair could not re-choose it | `phonecountry.mjs` (asked for the country on record, before the phone rule); `formverify.mjs` repair reads a list drawn without roles | selftest `readback: greenhouse phone as the live form draws it`: FAIL before with production's own lines ("wanted a 10-letter answer -> empty") -> PASS, sent once with country and number | `greenhouse-phone-legend` |
| C | every unanswered Greenhouse list named and counted twice ("16 required items" for 8; "country ...; phone"); its second reading cut to 60 characters (stop split (c) "a label kept to 60": 50) | the list's own hidden required stand-in box was read as a second required item, its question taken from the container kept to 60 | `drawnpick.mjs listStandIn`, skipped in the required scan only where the list's own box is itself required | selftest `readback: the same live phone form ... no country`: "2 required items ... country country country phone; phone" -> "1 required item ... country country country phone" | same key |
| D | (found by fixture, on main) an essay question naming "the central part of the state" answered "New Jersey" and SENT | the applier's profile-field word rules (`fieldValue`: state, phone, mobile, city, school, address, location, name ...) were applied to any label, a question in sentences included | `prosequestion.mjs asksInWords`; those rules are held back in a question in words (a question mark and 14 words, or 30 words); the rules that answer a question by its wording are not | selftest `long question, labelled`: FAIL before (sent with "New Jersey") -> PASS | none: withholds a wrong answer only |
| E | a required question written as one long bare text (160+) beside a box with no label: named "q_7 q_7" for the person (audit: "machine names in the label" 82) | `readLabel` passed over a text node of 160 characters and more | the long text is the question only where the box has no label of its own, the text asks, and the box stands alone beside it | selftest `long question`: stopped on "q_7 q_7; q_8 q_8" -> read as the questions they are (handled as a labelled question is) | none: a question, released by its answer |
| F | first 12 unknown readings of a screen kept, the rest dropped without a word | `recordUnknowns` | `unknowncap.mjs`: each question once (a twin reading is the same question), up to 60, the rest counted and said | unit | none |
| G | a question for the person, a hand-off's record, an answer, a stop's mark, a written resume: write errors discarded (10 places) | `.catch(() => {})` | `fillerrors.mjs notWritten`: counted in the run's tally by what it was and the failure's class | unit | none |

Changes that can lower sending, said as the rules ask:
- D: a long question formerly answered by a keyword (rightly or wrongly) now goes to the saved answers, the answer
  engine or the person. One-time answer that restores it: the person's answer to that question (Questions page).
- B's rule answers the phone's country from the record's country only; a person with no country on record is asked
  once (before: the number was typed and the form stopped anyway).

BANNER_PREFER_DECLINE (`bannerchoice.mjs`): built, OFF. The applier answers banners by accepting, as before. With
the switch on it presses the banner's own refusal first, only inside something about cookies, never a form's
button, a link or a tick box (selftest `workday door, the banner's refusal preferred`). The owner decides; one
Workday rehearsal first (a declined banner returns on some tenants and can break sign-in: apply.mjs 10603).

Not fixed, with evidence, for other owners:
- Workday `wd1[7]`: Apply pressed twice, landed on ".../apply" at "current step 1 of 6 Create Account/Sign In" with
  no box and the header's Sign In: the account step drawn without its widget (REFIXED `workday-bare-step` exists;
  it waited and the widget never came). 1 posting. Next: a fixture of the header's "Sign In" opening the widget.
- Workday `wd2[4]`: the posting's page stayed empty through the wait and a reload (portal trouble): said as that.
- For REC: sponsorship lists left unanswered in that round ("wanted null": 6 Workday pickers; 20 Greenhouse
  "missing" lines); and one Greenhouse line `assumed "Both direct and through ..." for "have you sold through a
  channel partner" (the resume's own words)` (not sent). The in-house writer answers "Which of our three shifts
  would you choose first, and why?" with "My background lines up with this ... role" (selftest `long question`).
- Greenhouse "location (city)" search box: 15 of 15 left empty (never required on those forms).

## ZB_FIELD_RELEASE: on by default (d9db0d0 before rebase; one-line hunks in REC's resolveall.mjs and LIFE's answers.yml)

- No workflow ever read the repository variable: setting it to 1 would have changed nothing. Now the pass releases
  by default and answers.yml hands the variable to the pass: `ZB_FIELD_RELEASE=0` is the switch back.
- The applier has read these answers all along (`applierContext: fieldRelease true`); unit, parity (48 of 48) and
  accuracy (63 of 63, 0 wrong) are the same with it on and off.
- Baseline, default off: e2e 46997043954 on faa1ac8: resolve-all, resolve-all-release, fresh-person, refixed-offer
  4 of 4 (released rows 18 and 18; fresh-person confirmed 4 of 4 sent, fresh 0, partly 0).
- Result, default on: see "CI" below.
- Not met: RENAISSANCE-FINAL-REPORT's own condition ("after one production round shows profile fields entered").
  The 22:20 round showed the phone country NOT entered (fixed above, isolated). A posting released and not filled
  is read back and never pressed empty; the cost of being wrong is a posting parked again.

## Increment 4: confirmation accuracy

| # | Requirement | Status | Evidence |
|---|---|---|---|
| 4a | One scenario, realistic form, mock mailbox: press -> applied -> the employer's receipt | built; e2e below | `loadtest/e2e/scenarios.mjs receipt-confirms` (17 checks) + `src/lib/receipt-confirm.e2e.test.ts` (the mail pipeline's own `ingestMessages`, per-person client). Per person: one realistic-form application (its receipt comes), one sent with no receipt, two pressed with the confirmation never read (one receipt comes, one never) |
| 4b | Confirmed only by a matching receipt | built; e2e below | checks `appliedIsNotConfirmed`, `ownReceiptConfirms`, `withoutAReceiptSentAndUnconfirmed`, `heldConfirmedByItsReceipt`, `heldWithoutAReceiptStaysHeld`, `anEmployerNobodyAppliedToConfirmsNothing`, `anotherPersonsReceiptConfirmsNothing`, `everyReceiptUnderItsOwnPerson`, `onlyTheNamedApplicationsConfirmed`, `readAgainChangesNothing` |
| 4c | Never resent | built; e2e below | two more rounds with everything set out aged past the applying code and the mail wait: `neverSentAgain` (the portal's count per posting unchanged, 1 each), `recordUnchangedByTheRounds` |

Found by it (the mail phase run locally against an isolated stack, no browser):
1. **A job title alone placed a message under an application** (`classify.server.ts matchJob`, LIFE's file; minimal
   hunk): the title scored 4, the threshold. A receipt from an employer nobody applied to, with the same title,
   was filed under the person's newest application with that title and the database confirmed it; a rejection would
   have marked it rejected. Fixed: the title counts only once the company is there (the comment beside it already
   said so). `classify-title-only.test.ts` (2 of 5 fail before); the 108 existing matcher tests pass.
2. **NOT changed, needs a production measurement first (LIFE):** one shared word of an employer's name is enough.
   Probe: a receipt from "American Express" is filed under an application at "American Airlines" (confirmed); a
   rejection from "First Republic" under "First Energy Partners" (rejected). In the fixture a receipt naming
   another person's employer confirmed this person's HELD, uncertain application on one shared word. Proposed:
   every distinctive word of the name in the body (`tokens.every`), the sender's own domain as now; measure with
   `receiptgap.mjs` before and after, since it can lower the receipt match rate where the record's name is longer
   than the employer signs its mail.
3. Two applications at one employer whose names differ only by a short token are one name to the matcher: the
   receipt goes to the newest (known: `spreadReceipts`). The scenario gives every fixture employer its own name.

## Increment 3

Done: D, E, F, G above (readLabel's 160; 12 unknowns a screen; discarded write errors).
Not done:
- The nine unreproduced postings and the iCIMS email step: no rehearsal lines yet. Requests below.
- Navigation load-state waits (18), sign-in reads (10) and the requeue writes that already return false to a caller
  that counts them: left as they are (a wait or a read, or already counted).

Rehearsal requests (each `apply.yml` on main AFTER this branch is merged, `submit` unchecked, `quick=true`; one at
a time; reads the queue, writes parked notes only; 10 to 25 minutes):
| Class | Inputs | Read in the lane's log |
|---|---|---|
| Greenhouse (holds 2, 3, 4, 12) and fix B | `ats=greenhouse`, `max_jobs=10` | `combo "country country country phone" wanted ... -> 1 selected` (fix B holds live), "missing" lines (each list once), "read back before Submit:" |
| Workday and fix A | `ats=workday`, `max_jobs=12` | "the posting's page held nothing to press, follow or type into; drawn after ..." then "pressed \"Apply\"" (fix A), no "No submit button found after filling 0 fields ... Accept Cookies" |
| Oracle (16, 17) | `ats=oracle`, `max_jobs=5` | "fill path:", "Last step reached" |
| SuccessFactors (19, 20) | `ats=successfactors`, `max_jobs=5` | the same |
| Paylocity (18) | `ats=paylocity`, `max_jobs=5` (also runs the previous-employers'-addresses step) | the same |
| iCIMS email step | `ats=icims`, `max_jobs=3` | "icims: the email step stopped; outbound guard ..." |
`ats` takes any system's name (`ats=eq.<name>`) and "other" (every system without a lane); checked in apply.mjs
17677 and peek.mjs 70.
After a timed round on main: re-run the read-only answers audit and read "left for the person, by shape" for
"country country country" (baseline 90) and "stop split (b)" (90 / 5 / 6 / 1) and "(c) a label kept to 60" (50).

## CI (branch asr/exe)

| Run | Commit | Result |
|---|---|---|
| checks 46997040503 | faa1ac8 (= 63dffb2 after rebase): fixes A, B, C, banner switch | all 8 jobs passed |
| e2e 46997043954 | faa1ac8, with_migrations: resolve-all, resolve-all-release, fresh-person, refixed-offer | 4 of 4 passed (the ZB_FIELD_RELEASE baseline) |
| checks 47000355747 | d9db0d0 (A, B, C + increment 4 + field release on) | all 8 jobs passed |
| e2e 47000359760 | d9db0d0, with_migrations: resolve-all, resolve-all-release, released-unfilled, fresh-person, refixed-offer, receipt-confirms | scenarios 6 of 6 passed (field release ON: released rows 18 and 18, as with it off; fresh-person confirmed 4 of 4 sent, fresh 0, partly 0; receipt-confirms 17 checks: 10 of 10 named applications confirmed, 5 held without a receipt still held, none received twice). The run's own conclusion is "failure" on another step: `src/lib/journey.e2e.test.ts` "the day's cap is the engine's own" (LIFE's): it counts today by UTC while `applications_today` (migration #25) counts the person's own day, so it fails between 00:00 UTC and the person's midnight (passed at 23:4x, failed at 00:23) |
| checks 47004713979 | 78f34c0 (+ D, E, F, G and the review fixes, before the rebases) | all 8 jobs passed |
| checks 47007215160 | b0b10d0 (the whole branch, rebased on main c6c71af) | all 8 jobs passed (gate-env x3, applier, applier-node22, fixtures, window, panel) |
| e2e 47005575441 | b0b10d0, with_migrations, sizes 2 and 5 on the realistic form, six scenarios | run succeeded. Sizes: 4 of 4 and 10 of 10 ordinary postings applied, sent twice 0, another person's details 0. Scenarios 6 of 6: resolve-all, resolve-all-release, released-unfilled, fresh-person (confirmed 4 of 4 sent, fresh 0, partly 0: the baseline), refixed-offer, receipt-confirms (17 checks: confirmed before mail 0; 20 messages, 10 filed under an application; 10 of 10 named applications confirmed; 5 held without a receipt still held; none received more than once; offered again 0) |

Review (code-review skill, on the worktree, diff cd998b2..HEAD): 10 findings, all addressed in 5f2768e. The ones
that changed behaviour: a field's own long label (a label wrapped round its list, a help sentence after the name)
would have stopped filling under D: a field rule now reads a question's first six words instead of nothing; the
door's wait ran on every look for the form (after a sign-in too): now only where the posting is first opened, and
judged on the page's own document (a human check's badge frame no longer makes a blank page "drawn"); the phone
country "US"/"USA" written as the list writes it; the registry's date was a guessed hour (02:00Z): moved to
12:00Z so a posting parked by old code before the merge is still offered; the refusal-first switch (off) narrowed
to cookie banners by name, never a data-privacy consent, and never accepts after refusing.

## Greenhouse rehearsal 47014667255 (3 Dec, main 7a07639, Submit off): what it shows about the phone country

Read from the lane's own log (scratchpad copy `reh-47014667255-143941720909.log`), not from the one line that says "empty":

| Measure | Round 46983934974 (before fix B) | Rehearsal 47014667255 (with fix B) |
|---|---|---|
| Forms whose labels carry "country country country phone" | 20 | 16 |
| What the list was asked for | the phone number ("a 10-letter answer") | the country ("a 13-letter answer") |
| "missing" lines naming it | 25 | 0 |
| Stops naming it | 20 of 20 | 0 of 18 |
| Forms complete ("Dry run: filled N fields, did not submit") | 0 | 2 |

So fix B holds on the live form: the country is chosen. What the rehearsal does show is a second defect, in the
applier's own verdict: `chose "United States +1"` then `clicked "United States +1" -> did not take` and `wanted a
13-letter answer -> empty` (19 times, "took" 0). The list draws a country as its name and its code in two
elements, so the widget reads "United States" and "+1" on two lines, and the check looked for "united states +1"
as written. Judged not taken: the choice was not noted for the read-back (which then cannot choose it again where
the page lets go of it), the log said "empty", and Down and Enter were pressed at a list that already held its
answer.

- Fix: `picktaken.mjs showsLine/widgetShown` (spacing made one; a widget that shows only the line's own name, or an
  intl-tel-input flag's dial code, is read by that part; a widget showing anything else has not taken the line).
- Fixture: the live phone form now draws its lines and its value in two parts. Before: FAIL with the rehearsal's
  own three lines, then stopped on "country country country phone" once the page let go of the country (no intent
  to repair from). After: "-> took", "-> 1 selected", sent once with country and number.
- The control is Greenhouse's own react-select (id `country`, frames `select__input-container`,
  `select__value-container`, `select__control`); the intl-tel-input on the page is the number box's, its search box
  hidden ("skipped as invisible"), and nothing in the log shows it as the thing that stops a form. No driver for it
  was built and no `greenhouse-iti-country` key registered: there is no stop for such a key to offer, and the
  stop's own key (`greenhouse-phone-legend`, postings parked before 2026-12-03T12:00Z) already offers every posting
  parked on the list. `picktaken.mjs` is accounted under that key.
- Not shown by a rehearsal with Submit off: that the employer's side accepts the form with this country. The
  required scan, the read-back and two complete forms say the page holds it.

## Review band (LIFE's hunk, applied at the coordinator's instruction; the owner's decision)

`apply.mjs`: the one condition that sends a held band asks `reviewband.mjs sendsReviewBand` with the person's own
stored choice (`search_config.send_review`) and whether it is the owner's round. `SEND_REVIEW=false` still holds
everybody's: it is read inside `sendsReviewBand` (unit: the stop holds whatever is stored and whoever it is). Never
chosen, or a database without the column: as before. Unit "review band: the applier sends a held band only ...".

## Run 3 (EXE3, 3 Dec from 02:35 UTC): increment 1 certified, raw address controls, form recovery

Increment 1: asr/exe 156ec37 certified (checks 47021308576: 8 of 8 jobs, gate-env x3, fixtures = the full
self-test on GitHub) and merged to main as 3fa7515. The two commits keep the stopped agent's trailer (the
coordinator accepted them as they are).

| # | Requirement | Acceptance | Status | Evidence |
|---|---|---|---|---|
| 2a | A previous employer's address control never reaches the person as a question | the control is recognized by its machine id on Paylocity (`public-candidate-work-history-address-<n>-*`), on Workday (`workExperience-<n>--location`) and in the usual list shapes (`employment[0].address.city`, `work_history_1_zip`, ...); recordUnknowns hands none of them over; the stop note names each in words (`work history address (form block N): a previous employer's ...`; asklayer: researchable) | built, tested (isolated) | `historyaddress.mjs`; unit "history address" x4; selftest `paylocity: work history` (13 of 13 Paylocity cases pass), with new checks: no machine id in the note, nothing handed to the person. Baseline: the note named `address line 1 public-candidate-work-his...` and said "the person's to confirm" (FAIL) |
| 2b | Filled from the record, part by part, on any system; researched and held otherwise | the role's own town for a location box (the block's title narrows it; a role the person gave as remote is "Remote"), or the employer's typeable stored address (confirmed or researched), part by part; input or native list (exact line only); county felt for (`loadCounties`: a later column); never the home address; nothing on file: `historyAddresses` researches the employer, the box is held and the note says research holds it | built, tested (isolated) | selftest `work history address: workday` x2. Baseline (old code): FAIL x2, Workday **sent the person's home town** in every past role's Location (`["Princeton, NJ","Princeton, NJ"]`). After: each role's own town, sent once; a role with no town and no address held, not sent, nothing asked |
| 2c | Workday history address shape from a rehearsal | the "labels:" line of the My Experience step | NOT met: rehearsal 47014670782 never reached My Experience (7 "labels:" lines, all My Information). The fixture models the standard block's one Location box. Request below |
| 3a | Form recovery: repair and retry in the same run | a value refused for its format, where the form's error shows the shape it wants (phone, ZIP, date), is typed again in that shape (the same digits) and the screen pressed again once (a Next; never a final Submit, which the step loop never presses), or the form read back again at the gate before any press; nothing guessed when no shape is shown; a value a mask rewrites is put back | built, tested (isolated) | `formrecover.mjs`; unit "form recovery" x2; selftest `form recovery` x3. Baseline (old code): 2 of 3 FAIL, both set out for the person ("the portal refused to move past this screen over: phone ... as (555) 555-5555"; "Phone (the form refuses what it holds: ...)"); after: 3 of 3 pass, sent once with "(732) 555-0100", the no-shape form still not sent |
| 3b | REFIXED for every repair | key, fixtures, module accounted | built | `format-refusal` (notes of those two shapes, any system, at ASSURANCE); fixture group "form recovery" and `formrecover.mjs` name it. `historyaddress.mjs` and the group "work history address": none (it withholds a wrong answer; nothing parked waits on a retry) |

Changes that can lower sending, said as the rules ask:
- 2b: a Workday past role's Location with no town on file for that role and no stored address for the employer was
  typed with the person's home town and sent; now the posting is held until the address is on file (research, or
  the person's own town for the role in Settings → experience). The one-time answer that restores it: the role's
  location in the person's work history.

Review (code-review skill, medium, diff 9437769..c6f9030): 10 findings, all addressed before the next push: held
label words kept per posting (another posting's "Location" question was dropped); a block's country left to the
applier's own rules as before; "#" shapes and an error that quotes the refused value; a mask that rewrites the value
gets the old value back; one repair a screen per visit (was per process); the same refusal after a repair stops the
screen; a remote role never gets the employer's office town; the note says research only where an address is
missing; machine-named phone boxes.

Not done:
- For REC: `backlogclass.mjs layerOf` counts "personal: a previous employer's address" (66 questions on 13 postings in
  audit 46976333790) as the person's layer, while `asklayer.mjs` says researchable; one line there.
- Nothing requeues a posting held on a previous employer's address when the research settles it (an
  `employer_addresses` row turning resolved or confirmed): REC/LIFE (the requeue trigger reads answers and profile
  facts only).

## P0 (coordinator, 3 Dec ~04:00 UTC): employer address discovery

Production: the panel says "no published address found" for two former employers whose own sites print the address
(a parish school: in no catalogue, so no site was read; a national chain's store: the catalogue knows the careers
host, the store is on the chain's public store locator, which nothing read). Before: `prepare` read Overture (when
its 200-second read worked) and the catalogue's site (JSON-LD on five fixed pages).

| # | Requirement | Status | Evidence |
|---|---|---|---|
| P0a | Discovery from free public sources | built, tested (isolated) | `employerfind.mjs discover`: Nominatim by name in the role's town (usage policy: 1 request a second, `ApplyNow-employer-address-lookup/1.0 (+https://applynow.lol)`, answers kept for the run; the query carries the employer, the town and the state only), for the place's own website; the employer's own site (catalogue host, record website, or the brand's own domain only where the page names itself as the employer); the home page's links to directions/contact/location pages; a chain's store locator `stores.<domain>/<st>/<town>` (and `locations.`) and the store pages it links there |
| P0b | Parsers | built, tested | JSON-LD (as before), microdata (store locators), a full written address with its ZIP in the page's text; the page is data (a fixture carries an instruction in its text: never followed, never stored) |
| P0c | Branch, head office, other | built, tested | an official page's address in the role's own town and state (townships folded) is verified with its evidence; the organisation's address elsewhere is offered as hq; others offered; a public record alone is offered, never resolved; echoes of a proven branch in a record ("2210 NJ 9") are not a second location |
| P0d | Resolve only a unique evidenced match; store with evidence | built, tested | `resolveResearched` as before (one verified branch in the town; several: the person chooses); `rowFor` writes street/city/state/postal/country, `source_url`, `provenance` researched, `verified_at`, `evidence`, `research_method` (place_page) where the columns exist (20261212100000, applied); verified places go to the shared cache `employer_places` (employer_site); a declined or confirmed row is never touched; every member (forusers.mjs) |
| P0e | Rows the first method asked are looked at again | built, tested | `mayRevisit`: an asked row without the "(2)" mark is revisited at once; this method's asked rows after 30 days |
| P0f | Benchmark | built | `node employerbench.mjs`: 6 of 6 as expected, wrong addresses 0; the two resolvable employers: before 0 of 2 (the old method on the same fixtures), now 2 of 2. Fixtures `loadtest/heldout/employer-addresses/` with made-up names, towns and streets |
| P0g | Live read-only probe of the two real pages | NOT run: this sandbox's network refuses both sites and Nominatim (agent proxy 403; Node's fetch ENOTFOUND); the environment that allows Nominatim cannot be switched to from this session. The probe is ready: `node employerbench.mjs live "<employer>" "<town>" <ST> [catalogue host]` (refused on CI: public logs) |

Review (code-review, medium, on the discovery diff): 10 findings, all fixed in d852f97: each locator address read
in its own element (a second store had taken the first's ZIP); "Union City" is not "Union"; a shared host (k12.nj.us,
site builders) is nobody's domain and links are followed on the same host only; a written address counts only with
the employer's name beside it (never a footer's web designer); "St" never matches the start of "Stelton"; a record is
an echo of a proven branch only on the same road; a guessed domain is accepted only by the organisation's own
structured-data name, title, heading or site name; one site per host, the guessed brand domain given its turn; the
"(2)" mark only where discovery ran. c90fb03: twenty seconds a role (three at most) kept back from Overture's read.

Paylocity rehearsal 47034309350 (main 95486b6 with increment 2, Submit off), read from the lane's log:
- the raw-control fix holds live: both stops name "work history address (form block 0): a previous employer's ...,
  held for the program's research"; no "asking the panel" line names a work-history box; the machine id appears only
  in the shape line the applier logs (2), never in a note;
- the research step itself ("Previous employers' addresses (before the round)") **timed out after 8 minutes having
  printed nothing**: the root of "no published address found" is that the research does not run at all in a round.
  45da70b bounds it: duckdb from wheels only (two minutes at most each, else the employers' own pages alone), a
  share of six minutes a person (30 to 150 s, forusers.mjs), a start line and its own end per person. Which part
  hung (the install or the research) is not shown by that log; the next rehearsal's lines will say.

Production slot (after merge): `apply.yml` on main, `ats=paylocity`, `max_jobs=1`, `submit` unchecked, `quick=true`.
Its step "Previous employers' addresses (before the round)" runs `forusers.mjs employerprep.mjs` for every member
(8 minutes at most, 100 seconds a person). Writes: `employer_addresses` rows (a new row, or an asked row of the first
method updated while still asked), `employer_places` cache rows (verified official-site places). Read in its log:
`employer history: {"roles":..,"discovered":..,"osmFound":..,"locatorRead":..,"resolved":..,"asked":..}`. Then the
panel's Review page for the two employers.

Not proven: today's HTML of the two real pages (the fixtures model a directions page with the address written out
and a Yext-style locator with microdata and JSON-LD). If the chain's locator draws its town page by script only, the
store page's JSON-LD still carries it; if robots.txt refuses the locator, nothing is read (kept to).

## Previous employers' addresses on Workday (REC's request, 00:30 UTC): built in run 3 (above), shape unconfirmed

Why not in this run: it must be built on REC's branch once it is on main (c6e8ecc rewrites employerprep.mjs,
employerresearch.mjs, resolveall.mjs and 197 lines of apply.mjs); and there is no page shape: no Workday form in
round 46983934974 reached its work-history step, and every "previous employer's address" item in the audit is
Paylocity's ("public-candidate-work-history-address-n-..."). Continuation:
1. Merge REC, then asr/exe. One Workday rehearsal (`ats=workday`, submit unchecked); read its "labels:" line on
   the My Experience step: the address or location field's names per block ("workExperience-N--location" is the
   standard block's one free-text Location box; an address group, if a tenant has one, will show its own ids).
2. Where the fill lives today: `apply.mjs fillHistoryBox` (called only under `onPaylocity`, ~13061), `historyAddresses`
   (~9444), `addressKind` (paylocity.mjs), `employerhistory.mjs addressFor`; the pass's side is
   `fieldanswer.mjs historyAddressesReady`, settled only where every block can be typed.
3. To build: an `addressKind` for the Workday block's ids (new module), the block's employer read from the same
   block (`workdayWorkHistory` already walks them), the value from the same `applierAnswer` call REC names, typed
   with `fillBox`, `noteIntent` on each so formverify reads it back; a Workday work-history fixture in
   `selftest-workday.mjs` (block builder at line ~120) with a required Location / address group; REFIXED key on the
   note shape "a previous employer's address" for Workday and Paylocity.

## Run 4 (asr/exe4, from main 84f5376): requeue, the layer, the research rehearsal's two asked employers

| # | Requirement | Status | Evidence |
|---|---|---|---|
| 4a | A posting held only on a previous employer's address goes back once research settles it | built, tested (isolated) | `resolveall.mjs` (one hunk): the item settles from the stored rows on any system where it is a control the applier types by its machine id (before: Paylocity only); the round's answer path (`answerback.mjs`) re-offers it with its own guards. Unit: before, 1 of 2 held postings went back (Paylocity); after, 2 of 2; 0 of the pressed (submitted_at), uncertain (send_hold), still-asked, no-table, or also-waiting cases; a second pass moves 0 |
| 4b | backlog layer | built, tested | `backlogclass.mjs layerOf`: "personal: a previous employer's address" -> researchable (as asklayer.mjs), counted in the layers line |
| 4c | Why a role stays asked, in the round | built, tested | `employerfind.mjs whyAsked`: codes `resolved`, `no-town-on-history`, `discovery-not-run`, `pages-refused`, `no-official-page-read`, `guessed-site-refused`, `name-not-beside`, `no-address-parsed`, `town-mismatch`, `in-town-without-zip`, `in-town-unproven`, `ambiguous-N`; with pages refused by status, parsed, in town, name not beside. Counts only, in the line `employer history: {...}` |
| 4d | Fixes for the shapes that would ask a findable address | built, tested | an address page (directions/contact/location) proves an address without the name beside it, its footer left out; directions links first, 7 address pages; a brand's own locator tried when its home answers 403, accepted only where the locator names the employer; one store in two spellings is one place; never Route 9 = Route 99, Avenue N = Avenue S, W Main = Main; offered addresses never cached; controls held only by machine id, never a country |
| 4e | "public records not read (exit 1)" | fixed | the reader (duckdb) was not installed: 1.4.1 and 1.1.3 have no wheel for the runner's Python (rehearsal 47040530190's own pip lines); apply.yml now 1.4.4 then 1.4.3, wheels only; employerplaces.py says an absent reader as that |

Benchmark: `node employerbench.mjs` 9 of 9 as expected, wrong addresses 0; resolvable employers before 0 of 4, now 4 of 4.
Rehearsal 47040530190 (main 84f5376) read: the step finished (no timeout), discovery reached the live pages
(osmFound 2, locatorRead 1, discovered 1, cacheAdded 1) and both roles stayed asked; which code applies is what
the next rehearsal's `why` counts will say.

## Run 5 (asr/exe5, from main 1205590): the method's version on each asked row

Rehearsal 47050247231 (main 1205590): Python 3.12.16, then "public records nothing to research", todo 0: the
rehearsal before had asked both employers with the "(2)" mark, and a row this method asked was left for 30 days.
`employerprep.mjs`: `RESEARCH_VERSION` 3, written as "(3)"; `researchVersion(row)` (no mark: 1); `mayRevisit`: an
asked row of an older version is looked at once (the newer version writes its own mark), this version's after 30
days; confirmed, declined and resolved rows never. Unit: a "(2)" asked row researched once and marked "(3)"; the
second pass "nothing to research"; the declined and confirmed rows unchanged.

## Run 6 (asr/exe6, from main ca5ef24): "ambiguous-3"

Rehearsal 47054285958 (main 95a27f3): Overture read (release 2026-11-18.0), revisited 2, resolved 1, asked 1 with
`why` "ambiguous-3": three candidates in the role's town that the method counted as three addresses. The log cannot
say whether they are one address in three spellings or three addresses; both are now handled:
- one address in other spellings: an apostrophe is no word break ("Fixture's" = "Fixtures"), with Ln/Lane and a
  township's name already folded; `oneAddressInTown`: every candidate in the town one address, a page proved it ->
  resolved from that reading with its evidence; two addresses are never chosen between;
- the round now says an ambiguous role's candidates by shape: `ambiguous: [{candidates, addresses, numbers, roads,
  proven}]` (counts only). If the next rehearsal shows `addresses` 2 or more, the ambiguity is real and the person
  chooses (nothing else changes).
Benchmark: 11 of 11, wrong 0 (new: one address in three spellings resolved; the parish office at another street asked;
the first failed before the apostrophe fix: asked, 2 offered).
