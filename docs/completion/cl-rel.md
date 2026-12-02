# cl-rel: the closed-loop application engine (closure REL, 2 Dec 2026)

Branch `cl/rel` from fin/int 99332f4. Isolated only: nothing here has run against production.

## The defect

The answer pass could settle a question and release a posting while the filler never entered that answer, and
Submit could be pressed with a required box empty (e2e 46764767219, synthetic: `needs_help/unconfirmed: Clicked
submit ... The form's own check fails on 1 field` on a released prior-employment posting). A settled answer in
the database is never proof the employer's form holds it.

Root causes found (each fixed once, in the shared path every adapter uses):

1. `apply.mjs` required check, `chosenNearby`: to see a react-select's hidden value it climbed up to the
   `<form>` and took ANY list's value there as this field's. A required native `<select>` on "Select..."
   after an answered list was read as answered (the e2e press). Now a native list is read by its own value
   and the climb stops at a container holding another field.
2. The same check knew react-select's chosen value only as `singleValue` (emotion class names). Greenhouse's
   form uses `classNamePrefix="select"`, which draws `select__single-value`: a chosen phone country was
   called required and empty (production round 46763564700: every Greenhouse stop named "country country
   country phone; phone"). Now `single-value` / `multi-value` count too.
3. Nothing read the form back: an answer typed and then lost (a box redrawn when its neighbour changed, a
   list re-rendered) went unseen until the employer refused it.

## Requirements

| # | Requirement | Acceptance | Status | Evidence |
|---|---|---|---|---|
| 1 | Read every field's actual value back from the DOM after filling each screen | text, textarea, native select (chosen option), react-select / drawn pick-ones (own container), radio groups, checkboxes, date/number by digits, every frame | built, tested (isolated) | `formverify.mjs readFieldsInPage`; apply.mjs hook before the required check ("read back after filling") |
| 2 | Verify each intended answer is retained | the filler notes what it entered (`noteIntent`: fillField, checkBox, native select); normalised comparison | built, tested | unit `formverify: what was meant is kept`; selftest `readback: greenhouse phone` (number lost on redraw, repaired) |
| 3 | Required empty + on-page validation errors | own-control emptiness; `required`/`aria-required`/label `*`; error text beside a field | built, tested | unit `formverify: a required field empty ...` |
| 4 | Repair once by another way, re-read | select by option text + change event; label click; type-and-pick; retype | built, tested | selftest ghphone: "1 repaired" then 0 problems |
| 5 | HARD GATE before every press | in `beforeFinalSubmit`, before begin_submit, the press mark, the outbound check; not pressed, needs_help/incomplete naming each item whole (missingNote) | built, tested | unit `beforeFinalSubmit reads the form back before begin_submit ...`, `every engine press is gated ...`; assessrun.mjs (the one other press) reads back before its begin_submit |
| 6 | Outcome from the real page; never resend uncertain | unchanged: the existing receipt/confirmation path after the press | kept | no change to settleAfterPress / send_hold |
| 7 | Greenhouse phone-country | country from the record only, phone kept | built, tested (fixture) | root cause 2 + read-back repair; selftest `readback: greenhouse phone ...` FAIL on fin/int ("country country country"), PASS on cl/rel |
| 8 | Prior-employment family wordings entered by the applier | the 14 wordings answered by deducePrior's own rule (statement + resume), else the person's | built, tested (unit); e2e pending | `priorapply.mjs`, hook after applierAnswer; unit `priorapply: the fourteen family wordings ...` 14/0/0/0. ZB_FIELD_RELEASE NOT enabled |
| 9 | Released but not filled is never pressed | e2e scenario | built; e2e dispatched | `loadtest/e2e/scenarios.mjs released-unfilled`; selftest `readback: a released posting ...` FAIL on fin/int (sent with the list empty), PASS on cl/rel |
| 10 | Degree, education/employment end dates, state/country, first/middle name, Pinpoint consent | fixtures of each shape | NOT done | continuation below |

## Adapters and the gate

Every engine press goes through `beforeFinalSubmit` (the form path: Workday, Oracle, SuccessFactors, iCIMS, UKG,
Paylocity, Greenhouse, Lever, Ashby, Pinpoint and the universal filler all end at the one `press(submit)`; the
fall-back reader's `beforeSubmit`). `begin_submit` is called in one place in apply.mjs (unit-checked). The one
call with no read-back is the fall-back reader's after-the-fact record of a form the portal already sent on a
way on (no press of ours: `READ_ON.recordOnly`). The assessment lane (`assessrun.mjs`) had its own
`begin_submit`: routed through `verifyForm` before it. Eightfold/iCIMS internals untouched (SEC).

## Before / after (local, APPLY_SELFTEST=1 SELFTEST_ONLY=readback)

| Fixture | fin/int 99332f4 | cl/rel |
|---|---|---|
| released posting, required prior list nothing answers, after an answered list (novalidate form) | FAIL: `applied`, the form sent with the list holding "" | PASS: needs_help/incomplete naming the question, nothing sent |
| Greenhouse phone: react-select country (`select__single-value`) + number redrawn empty | FAIL: needs_help "country country country" | PASS: sent once, "United States +1", number kept (1 repaired) |

## Continuation (not done)

- Degree / education end dates: Greenhouse education block fixture (school/degree react-select, end-date-month-N,
  end-date-year-N), fill from `structureResume(...).education[N]` only where its dates name the month/year.
  The read-back gate already blocks a press with any of them empty.
- State/country selection, first/middle name: need the production form shapes (fin-run.md report section 6).
- Pinpoint consent: formintel termsKind already built (fin/run); no new shape seen here.
- Intent notes cover boxes, ticks and native lists; the many custom-combobox paths (Workday, Oracle prompts)
  are verified by required-emptiness only. Next: `noteIntent` after each `bestOption` pick.

## Second pass (2 Dec, coordinator's re-ordered list)

### Urgent: legally significant guesses (legalguard.mjs) - built, tested
- Cause: `defaultYesNo` answered "Have you worked for / been employed by X?" with "Yes" when the employer's FIRST WORD
  appeared anywhere in the resume (ANS parity probe; employer and person both "Fixture ..."). The combobox chooser
  could also take a list's first line for any question when nothing matched.
- Fix: `protectedAsk` (prior employment by the strict and family readers and any worked-for / employed-by / an
  employee-of wording; legal topics sponsorship, citizenship, workauth, criminal, clearance, termination,
  restrictive, conflict, selfid). `defaultYesNo` refuses them; `lastResort` answers prior employment only through
  `deducePrior` (work history + complete-history statement), nothing else protected; the chooser never takes a
  first line for them.
- Before/after: selftest "answering": fin/int answers "Yes" to "Have you ever worked for Fixture Labs?" and "Have you
  previously been employed by Fixture Labs?"; cl/rel leaves both to the person. The existing fixture
  "workday: work experience" had been passing on fin/int only because of a guessed "Yes" ("example" in the resume's
  email address matched "Example Freight"); its address was changed, and the strict rule now says No.
- Consistency with ANS's hunk (review_marks `at`): lastResort reads `HOLD.more.at.resume_complete`, the same field.

### Holds report (audit 46776117059), 39 programming defects

| Class | Count | Cause (evidence) | Fix | Fixture | Status |
|---|---|---|---|---|---|
| A Workday "No submit button ... no buttons; 0 box(es)" | 11 (+1 Eightfold same shape) | round 46763564700: after Apply Manually (or on the posting) the screen held one heading and nothing to press or type into; looked at again after 4.5 s, then filed | blankscreen.mjs: waited (25 s), loaded again once, waited (20 s); still empty: EMPTY_SCREEN_NOTE, never "No submit button" | selftest "workday late" (step drawn only on a second load): fin/int ends exactly as production; cl/rel sends once | built, tested |
| A' Workday "offered Settings/English/address buttons" | 2 | not reproduced (no log in the last ten rounds) | covered only if the step is bare; otherwise open | none | open |
| B "Gave up after 420 s" | 5 (workday 3, greenhouse 1, paylocity 1) | round 46770694426: Workday sign-in, "Sign In" pressed by force, then one await never returned | phasecap.mjs: every applier sign-in bounded (180 s) and said as a sign-in that did not answer; the give-up note names the last step reached | unit | built; greenhouse/paylocity causes not seen in logs (the step marker will name them next time) |
| C Greenhouse employer-62adc custom questions | 7 | pressed with required react-select questions on their prompts; the read-back gate refuses that press and names each question for the person | formverify gate + single-value fix | selftest "readback: greenhouse custom questions" (regression guard: on fin/int the existing check also stops this fixture, so not a before/after) | covered by the gate; exact cause on fin/int not reproduced |
| D "Never reached an application form" | 4 (greenhouse 2, workday 2) | Workday: the "Create Account/Sign In" step drawn without its account widget (log 46763564700 family) | the same wait + reload for a bare account step | none | Workday built; Greenhouse open |
| D' Greenhouse "only N fillable fields and nowhere for a resume" | 1 | no log | - | - | open |
| E Oracle "No submit button" / "(N out of N issues) You need to add ... info" | 2 + 1 | the second is a press refused for missing info: the read-back gate refuses such a press where Oracle marks the fields required | gate | none for Oracle's shapes | partly (gate), unproven on Oracle |
| F None "Please enter all required fields ... email" / SuccessFactors registration / iCIMS detached frame | 1 / 2 / 1 | email empty at the press: the gate names it where the box is required; SF registration not investigated; iCIMS frame transient (handled) | gate | none | partly / open / handled |
| G Eightfold | 18 external + 1 | the 1 is A's shape | A's fix | - | covered by A |

### iCIMS "Please Enable Cookies" (item 4)
Measured locally (Playwright 1.63 Chromium, two https hosts, a cross-site iframe setting `SameSite=None; Secure`):
the cookie is stored and sent back in a plain context, with `context.route` continue/fallback (as outbound.mjs
routes), and with `serviceWorkers: "block"`. So the browser keeps a third-party frame's cookies; the cause is not
Playwright's cookie handling. Remaining suspects: a request the outbound guard refuses on iCIMS's cookie-check path,
or a cookie set without `SameSite=None` from the cross-site frame (refused by every Chrome, not ours). Continuation:
one rehearsal on an iCIMS posting with the outbound tally per host printed at the email step.

### Intent coverage (item 1)
noteIntent after: box fill, tick, native list, the combobox chooser's chosen line (every adapter's custom lists),
Workday's Select One prompt (pickFromListbox), Oracle's list of values. A drawn prompt that lets go of its line is
chosen again from its own list by its exact words; Workday pills / "N selected" read as held. Boxes pushed off the
page, clipped or transparent are not fields (the hostile bench's gorse trap failed checks 46774479491 and passes now).

### Not done this pass
Items 2 (education end dates / degree) and 3 (state/country, first/middle name): no new code. The read-back gate
blocks a press with any of them empty and names them; filling them from structureResume needs the Greenhouse
education-block fixture described above.
