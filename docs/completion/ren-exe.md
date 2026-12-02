# Renaissance: agent EXE (execution and recovery) tracker

Branch `ren/exe` (from `ren/night` 97bd0fb). Status words: built / tested (isolated) / on main / proven in production.
Nothing here is on main or proven in production unless a row says so.

## Stage 1 (handed in 2 Dec, see commit log)

| # | Requirement | Acceptance | Status | Evidence |
|---|---|---|---|---|
| 1a | Every certified fix since 1 Dec 08:00 UTC has a retry-registry entry (pre-flight P1-A) | each offered once per fix to postings marked at its stop; never one pressed, held, sent or uncertain | built, tested (unit) | `refixed.mjs REFIXED`: +8 entries (`pinpoint-pick-lists`, `paylocity-how-heard`, `icims-frame-detached`, `workday-empty-screen`, `workday-bare-step`, `signin-time-limit`, `greenhouse-phone-country`, `readback-required`); note shapes from the holds report (audit 46776117059); unit "refixed: each fix of 1 and 2 Dec is offered once..." and "...never offered to a posting pressed, held, sent or uncertain" |
| 1b | Permanent guard: a fix cannot ship without accounting for its backlog | unit fails when a selftest fixture, a fixture group or an applying module is added without a registry key or a stated reason | built, tested (unit) | `refixed.mjs FIXTURE_BACKLOG` (36 groups, 91 cases, with counts), `MODULE_BACKLOG` (apply.mjs APPLYING_CODE, 38 files), `unaccounted()`; unit "refixed: a fix cannot be added without accounting for its backlog" (7 mutation cases) |
| 1c | e2e `priorNeverReleasedOnAWordingTheApplierDoesNotRead` flipped | family wording released for those who confirmed the statement and sent "No" exactly once; `prioralias` never released, never sent, never pressed | built; e2e pending on the branch | `loadtest/e2e/scenarios.mjs` resolve-all: `familyPriorReleasedAndSentNoOnce`, `aliasPriorNeverReleasedNeverSent`; released count 5 -> 6 per authorizing person |

### What the registry does and does not reach (measured from the holds report, not production writes)

- Unmarked parked postings (most of the 39: "[Submit not pressed]" only) are put back by `requeueStaleParked` when
  the applying code's commit is newer than their last word (200 a round, by score). The registry reaches the ones
  marked "the same again after a retry": of the 39, at least the Eightfold empty screen (1), iCIMS frame (1), Oracle
  no-submit (2) and SuccessFactors registration (2); the Oracle and SuccessFactors ones have no fix yet (item 4).
- `readback-required`: the Greenhouse "Required field" (7), Oracle "(N out of N issues)" (1) and "Please enter all
  required fields" (1) notes are refusals after a press unless the note says "[Submit not pressed]"; the existing
  guard (`mayOfferAgain`) never offers a pressed one. Registered so that the unpressed ones are offered once.
- Legal guard (`legalguard.mjs`): no entry, with the reason in `MODULE_BACKLOG`: it only withholds a guessed
  answer; what it stops is released by the person's answer (answerback), never by a retry.
- `markedOfferable` now also refuses a row carrying `send_hold` (the database already refuses that requeue).

## Items 1 to 5

Status words as above. "tested (isolated)" means local selftest and unit; e2e run ids are given where a run proved it.

| # | Requirement | Acceptance | Status | Evidence |
|---|---|---|---|---|
| 1 | Realistic certification form | two pages; required profile fields; work history; education; a react-select and a native list; sponsorship, work authorization, prior employment, age, relatives, relocation; one conditional and one compound question | built, tested (isolated); e2e pending | `loadtest/e2e/realform.mjs`; `portal.mjs` serves it for every ordinary posting, the plain form is `?plain` / `PORTAL_PLAIN=1`; selftest `realistic form` (4 cases) |
| 1 | Three candidates | confirmed: sent once, every answer the record's; fresh (no review marks): parked, each question named whole, nothing guessed, never pressed; partly (as the owner stood on 2 Dec) | built, tested (isolated); e2e pending | `loadtest/e2e/realpeople.mjs`; `apply.mjs reviewForTests` (selftest only) sets the review record as `main()` does |
| 1 | Scenario `fresh-person` with a recorded baseline | fails when sent falls, or a question joins or leaves a stop, unless `fresh-person.baseline.json` changes in the same commit | **passed, e2e 46951023922** | `scenarios.mjs`, `fresh-person.baseline.json` |
| 1 | Size tests on the realistic form | with `with_migrations=true` every person is seeded confirmed and an ordinary posting not applied is a fault (before: only printed) | **passed, e2e 46951023922** (4/4, 10/10, 20/20) | `run.mjs` (`REALISTIC`, `ordinaryNotApplied`, `refusedIncomplete`); on the bare baseline the plain form stands and the output says so |
| 1 | Existing scenarios keep passing | machinery scenarios keep the plain form | built; e2e 46941023907: resolve-all PASS, resolve-all-release PASS | `scenarios.mjs REALISTIC` list; `stack.mjs` hands `PORTAL_PLAIN` to the portal (default plain for every harness that does not ask) |
| 2 | Profile fields by control | state (react-select full names, native codes), country (native long names, drawn list), degree (react-select), month lists and year boxes (only what the record states), first/middle name (middle only from the record), residence asked as questions; read back by formverify | built, tested (isolated) | selftest `profile controls` PASS; `edublock.mjs` (education dates from the education line; a school that is no college); unit `edublock: ...` (2) |
| 2 | `resolve-all-release` passes | prior released for those who said, sent "No" once, alias never | **passed, e2e 46941023907** (on 6339e9c) | fix: `labeltail.mjs` + one hunk in `answerpath.mjs deducePriorFamily` (INT's file) |
| 3 | Fill-path observability | per posting, one line of counts by screen, control kind and cause; never a value | built, tested (unit + selftests) | `fillerrors.mjs`; 271 catches converted (`.catch(lost(kind))`); unit `fillerrors: ...` also fails if a fill action's error is thrown away again |
| 4 | Workday buttons-only (2) | header-only step given its time and a reload; said as that | built, tested (fixture) | `blankscreen.mjs isChromeOnly`, selftest `workday late` (second case); REFIXED `workday-header-only`. Not a before/after: the old code was not run on the new fixture |
| 4 | iCIMS email step | one rehearsal prints the outbound guard's per-host-class tally and cookie counts where the step stops; no check bypassed | built (unit); needs one production rehearsal | `outbound.mjs hostClass/outboundHosts` (additive hunk), `apply.mjs` at `door.stop` |
| 4 | Give-ups Greenhouse/Paylocity (2), Greenhouse no-form (2) and "only N fields" (1), Oracle no-submit (2), SuccessFactors registration (2) | fix what a fixture reproduces | **open: not reproduced** | no page shape on record for any of the nine; the fill-path counts (item 3) and the step marker now name the cause on the next visit. Continuation below |
| 5 | Question capture end to end | no place cuts a question silently | built, tested (unit) | table below; unit `capture: ...` |

### Added at the coordinator's request (19:08 UTC)

| Item | Status | Evidence |
|---|---|---|
| Merge `ren/rel` (INT's one answer engine) into `ren/exe` | done (29cd288) | unit 1342; selftests `realistic form` 4/4, `profile controls`, `readback: a released` pass on the merged code |
| Family prior wording not entered | fixed at the root before the request (`labeltail.mjs`): the label, not the control | e2e 46941023907, 46946432847: resolve-all, resolve-all-release PASS |
| `requeueStaleParked`: this program's own stops first | built, tested (unit, source-shape) | `refixed.mjs staleShares/STALE_A_ROUND`; `apply.mjs`: error/no_form/login read first within the round's 200, question stops take the rest; press guards unchanged. Not measured in production |
| `peek.mjs`: end a lane whose every queued posting is at a resting employer | built, tested (unit) | `restingEmployers`, `restingRow`: narrower than the claim's own count (45 min margin; any send in the day; never a posting offered for a fix); a failed read leaves the lane running. Not measured in production: expect "nothing claimable ... each at an employer resting" in the peek step |
| e2e `refixed-offer` (P1-A regression) | **passed, e2e 46951023922** | marked before the fix: offered once and sent; pressed, marked later, offered already: never; a second round offers nothing |

### Certification on this branch (isolated; nothing here is production)

| Run | Head | Result |
|---|---|---|
| checks 46936947478 | 5b68f34 (stage 1) | success |
| e2e 46936832353 | 5b68f34 | failed as expected before the label fix: resolve-all `familyPriorReleasedAndSentNoOnce` |
| e2e 46941023907 | 6339e9c | resolve-all, resolve-all-release PASS; realistic sizes 0 of 14 applied (School box: defect 2 below) |
| checks 46942171667 | 76fbbd9 | success |
| e2e 46946432847 | abcab43 | 4 of 5 scenarios; fresh and partly equal to the baseline; confirmed parked on prior (the fixture's employer shared a word with the seeded name) |
| checks 46946461676 | abcab43 | failed: one fixture of mine read another's cached work history (fixed a3b0cbc) |
| **e2e 46951023922** | **4f774ad** | **success, every step**: realistic sizes 4/4, 10/10, 20/20 applied, 0 refused incomplete, 0 twice; scenarios 7 of 7 (fresh-person, refixed-offer, resolve-all, resolve-all-release, released-unfilled, held-fact, stop-at-submit) |
| checks 46951028844 | 4f774ad | fixtures, panel, window success; applier and applier-node22 failed on INT's one check "parity (required)": on a runner quiet.mjs masks the word "parity" in the probe's output and the regex finds nothing. Fixed on INT's head (93c7590); passes locally and with CI=true once that line is taken |

After the 19:50 cut (not in the release candidate unless merged later): a second `profile controls` fixture with every
list worded the other way (state codes in a react-select, "NJ - New Jersey" natively, three-letter country codes, a
drawn list of long country names): passes with no code change.

### Found by the realistic form (each a production-relevant defect, fixed at the shared root)

1. **A question read with its control's machine names after it** ("...affiliates? prior prior": `readLabel` appends
   name and id). `priorfamily.mjs` took the tail for a follow-up instruction, so the pass released the posting on
   the clean wording and the applier parked it again on the form (e2e 46764767219; e2e 46936832353 on 5b68f34 failed
   exactly so). Fix: `labeltail.mjs`, used inside `deducePriorFamily` (pass and applier alike). e2e 46941023907:
   resolve-all and resolve-all-release PASS, prior sent "No" once.
2. **A school that is no university or college was never read from the resume** (`resumeread.mjs
   parseSchoolFromResume`): a person whose education is a high school had the School box left empty on every form.
   e2e 46941023907: 0 of 14 realistic forms sent, all parked on step 1. Fix: `edublock.mjs schoolOf` (only under the
   resume's Education heading), selftest "realistic form: the end-to-end test's own confirmed person".
3. **An education block's "End date year" was typed from the last job's end year** (`workAnswer`). Fix:
   `edublock.mjs` (the box's block is read from the page; only what that education's line states).
4. **A stop's note was cut after it was written whole**: to 300 characters when a posting was marked "the same
   again", to 600 when it named a held fact or a former default. Fix: `stopwords.mjs fitNote` at those three places.
5. For INT (not changed here): `apply.mjs` ~1400 answers "at least 18" **Yes from a degree on the resume** when
   `over_18` is held (a bachelor's, associate's or master's named). It is a deduction, not the person's confirmation;
   the realistic selftest's fresh person had the age radio ticked by it (nothing was sent: the other questions stopped it).

### The 672 discarded errors in apply.mjs (pre-flight P3-A counted 667), by what the discarded call was

| Class | Count | In the form | In sign-in / account code | Converted |
|---|---|---|---|---|
| harmless: a read, a wait, a scroll, a tab closed | 258 | 206 | 52 | no |
| a press (click, key) | 167 | 138 | 29 | yes: `press`, `key`, `sign-in press`, `sign-in key` (trial clicks before the Submit gate left as they were) |
| fill: a box typed, a list line, a tick, a file | 90 | 58 | 32 | yes: `box`, `list`, `tick`, `upload`, `sign-in ...` |
| recovery / database writes | 78 | 74 | 4 | no (each has its own "could not be persisted" count) |
| navigation (goto, reload; load-state waits) | 33 | 13 | 20 | goto/reload yes (15); load-state waits no |
| other (own helpers) | 46 | 36 | 8 | no |

Submit and confirmation are not a separate row: the count's key carries the screen the posting was on
(`phasecap.mjs`: "signing in or registering", "filling screen N", "at the Submit button"). 271 converted; behaviour
unchanged (`lost(kind)` returns what `() => {}` returned).

### Question capture, place by place

| Place | Cut | State |
|---|---|---|
| DOM read (`apply.mjs readLabel`) | a `label[for]`, `aria-label`, `aria-labelledby` text is whole; a question that is only a bare text node beside the box is read only when under 160 characters | documented, not changed (raising it pulls instruction paragraphs into neighbouring labels; needs fixtures) |
| Fill path, the question handed on for the person (11 places) | `label.slice(0, 200)` | **fixed**: `ITEM_MAX` (300), the answers row's own length |
| `recordUnknowns` / `saveGeneratedAnswer` answers row | `slice(0, 300)`, silent | **fixed**: `wholeItem` (past 300 cut visibly with "…") |
| answers `q_key` | 200 | kept (a key, not shown) |
| `recordUnknowns` | first 12 unknown questions of a screen | documented (the note names up to 8 whole; the count says how many) |
| Stop note (`stopwords.mjs missingNote`) | 2000, at an item's end; 8 items | as built on 1 Dec |
| Note when marked "the same again" | 300 | **fixed** (`fitNote`) |
| Note naming a held fact / a former default | 600 | **fixed** (`fitNote`) |
| Error note + "[Submit not pressed]" | 420 | kept: an error's words, not a question |
| `send_hold` audit copy (migration) | `left(last_error, 600)` | kept: an audit copy, not read for questions |
| Panel display | not examined here (Lovable's UI) | open: one check by the coordinator on a 300+ character question |
| formReadBack's unknowns | 300 | kept (the row's own length; Submit block untouched) |

### Registry (REFIXED) after this branch

`pinpoint-pick-lists`, `paylocity-how-heard`, `icims-frame-detached`, `workday-empty-screen`, `workday-bare-step`,
`signin-time-limit`, `greenhouse-phone-country`, `readback-required` (dated at their release on main), and this
operation's `workday-header-only`, `profile-field-controls` (dated 22:05 UTC 2 Dec; `reoffered_for` keeps each to once).

### Open, with exact continuation

- **Nine postings not reproduced** (holds report 2, 3, 4, 12, 16, 17, 18, 19, 20): each needs its page shape. One
  production rehearsal per class is enough: `apply.yml` on main, `dry_run=true`, limited to the posting's lane, after
  this branch is on main. The log then carries, per posting, "fill path: N action(s)..." and for a give-up
  "Last step reached". Oracle (16, 17) and SuccessFactors (19, 20) are marked "the same again": they are offered
  only when a registry entry is added for the fix that follows.
- **iCIMS**: one rehearsal on an iCIMS posting; read the line "icims: the email step stopped; outbound guard ...".
  A refused request to `icims.com` or a human-check provider there is this program's cause; none refused and
  cookies held means the portal's own check.
- **readLabel's 160-character text-node limit** and **the 12-unknowns-per-screen cap**: fixtures first.
- The size tests on the bare baseline (no migrations) still run the plain form: the review's record does not exist there.
