# Operation Renaissance: overnight handover (2 Dec 2026)

Branch `ren/night`, from main `5534e6f`. Nothing here is on main. No production run was started tonight;
all production figures below come from runs already made (ids given). Status words: proven (evidence
cited) / hypothesis (not yet evidenced).

## 1. When and why throughput fell

**Baseline (proven).** Verify run 46743168142 (1 Dec, afternoon UTC) reported 210 applications sent by
ApplyNow in the 7 days before it and 247 in 30 days; 155 of the 210 were employer-confirmed. So the engine
was sending about 30 a day in the last week of November, and almost all of the month's sends came in that
week. On 1 Dec (UTC day) it sent 2; on 2 Dec so far 0 (round logs, `N of 300 sent today`).

**Run logs before 1 Dec are gone.** The Actions API holds one run older than 1 Dec 03:00 UTC, so the
day-by-day decline cannot be rebuilt from logs. The database still has it (`jobs.applied_at`): see step 1
of section 5.

**Cause 1 (proven from code and logs): the honest-answers gate, with the one-time review never done.**
Commit `c74cfc0` (29 Nov 15:32 UTC) did three things:

- It removed the rules that answered "No" for everybody to previous employment, dismissal, relatives,
  conflicts of interest, non-competes and debarment, and the invented team size, skill, notice period and
  start date.
- It holds four profile defaults the person never confirmed: `needs_sponsorship`, `over_18`,
  `can_background_check`, `willing_to_relocate` (`factgate.mjs heldFacts`, read at `apply.mjs` ~17298).
- It replaced them with four one-time statements and the held facts, to be confirmed on the Review page.

The owner's rounds still log `default facts held for the person's confirmation: 4 (...); statements
answered: 0 of 4` (round 46576443947, 1 Dec 04:40 UTC). So every form that asks sponsorship, prior
employment, relatives, age, background check or relocation now stops, and nearly every Workday and
Greenhouse form asks at least one. Production round 46763564700: about 40 tried, 0 sent, each stop naming
those questions. Analyzer (run 46807497146): 266 questions wait on `resume_complete`, 65 on
`needs_sponsorship`.

This was a correct safeguard exposing a real defect: the earlier volume rested on guessed legal answers.
It is not to be reverted. The loss is recovered by the owner's eight confirmations plus the fixes below.
Expected effect of the confirmations alone on the parked backlog: about 60 postings (analyzer estimate);
the larger effect is on every new posting, which is not measurable until confirmed.

**Cause 2 (proven): two answer chains that do not agree.** The pass (`resolveall.mjs resolveQuestion`,
`answerback.mjs`) decides a posting is answerable and releases it. The applier answers with its own chain
(`apply.mjs answerQuestion ?? fieldValue ?? lastResort`). `loadtest/heldout/parity.mjs`: 43 of 48 agree.
Where they differ, a posting is released, not filled, and parked again (e2e 46764767219, 46774755476,
46796594850). The read-back gate now stops the press, so this costs throughput, not safety. 137 parked
prior-employment questions are in this class ("the deduction does not read this phrasing").

**Cause 3 (proven tonight, fixed on this branch): the one re-read of cut questions was spent before it
could work.** `a0a00d0` (30 Nov) added a once-only offer to revisit a posting whose questions were cut
short (`answerpath.mjs wordingOffer`, key `answer-wording`). The applier only began writing items whole
in `d90f86b` (1 Dec, `stopwords.mjs WHOLE_MARK`). Postings offered in between were parked again with cut
items and can never be offered again. The offer also required that nothing else wait on the person, so
47 mixed postings were never eligible. Analyzer: 117 questions cut short on 124 postings; "offered once
to read cut questions whole: 0"; causes: a label kept to 60 (56), the note's 300 cap (32).

**Cause 4 (proven, owner settings, not defects).** Holds report (run 46776117059), postings queued but
passed over by a claim rule: Ashby held by name 1,176; Workday beyond the radius 829; other beyond the
radius 128; outside the freshness rule about 290; SmartRecruiters resting after human checks 94. The
radius reads 25 to 28 miles. These are the owner's own settings (`HOLD_SYSTEMS`, radius, freshness) and
were not changed.

**Cause 5 (proven, fixed on main in isolation, unproven in production).** 39 programming defects; the
largest is Workday's empty final screen (12), fixed by `blankscreen.mjs`.

**Not the cause (checked).** The Submit block and the legal guard reached main on 2 Dec ~03:50 UTC, after
the fall. Lane paging was fixed on 1 Dec (claimable-unclaimed 204 to 15). The 300 limit is the owner's
stored cap; 2 of 300 used.

## 2. Hypotheses still open

- Whether the fall began 29 Nov (code on main) or when Lovable applied migration `20261129170000` (the
  gate holds nothing until it is applied). The daily histogram settles it.
- How much of the last week's 210 were postings whose forms asked none of the removed questions (these
  still send) against forms that got a guessed "No". `past_application_audit` holds this per person.
- 24 applications "marked sent with no press record" and 11 "confirmed without a receipt" (provenance
  audit): by-hand records or a counting defect.

## 3. The answer backlog: why 996 questions gave 23 answers and 1 release

| Class (analyzer 46807497146) | Postings | Root cause | Who can clear it |
|---|---|---|---|
| Prior employment | 229 | 250 questions wait on `resume_complete`; 137 use wordings only `priorfamily.mjs` reads | owner (statement), then us (applier fill, cause 2) |
| Cut short | 124 | cause 3 | us: fixed on this branch |
| One-off | 72 | 56 distinct questions, most free text about the person | owner, once each; some by in-house prose |
| Sponsorship | 60 | held fact | owner |
| Compound | 42 | one question joins several conditions, one of them legal | owner; a splitter is possible where each part is on record |
| Relative at employer | 16 | statement `relatives` | owner |
| On record, not taken | 16 | 39 items: a profile field the record holds, left empty by the applier (state, country, degree, dates, names) | us |
| Released then guarded | 15 | "stopped the same way twice": released, not filled (cause 2) | us |

A posting is released only when every question on it is settled, so one unsettled item holds the rest.
That is why 23 answers freed 1 posting.

## 4. One unified design (uses what exists; no new system)

1. **One answer function.** `resolveall.mjs applierAnswer` becomes the only source of an answer for both
   the pass and the applier. `apply.mjs answerQuestion`, `fieldValue` and `lastResort` call it first and
   keep only page mechanics (which control, how to pick). `legalguard.mjs protectedAsk` stays in front.
2. **Release only what the applier will fill.** The pass releases a posting when `applierAnswer` settles
   every item through the same call the applier makes. `parity.mjs` becomes a required check at 48 of 48.
3. **Whole questions always.** Every stop writes each item whole; a stop whose note predates that is
   revisited once (this branch).
4. **Profile fields are answers.** `fieldanswer.mjs` readings go through `applierAnswer`, then
   `ZB_FIELD_RELEASE` can be removed.
5. **Read-back decides.** `formverify.mjs` is already the gate; its named items feed the Answers page.

## 5. Tomorrow, in order

| # | Work | Postings | Needs | Certification | Production check |
|---|---|---|---|---|---|
| 1 | Daily histogram of sends, 30 days, by system (read-only script, counts only), and `past_application_audit` counts | diagnosis | main | unit | one audit run |
| 2 | **Owner: Review page.** Confirm 4 facts and 4 statements (true values only), then sponsorship, relatives | about 60 parked, plus most new postings | owner | none | `resolve`, then the next round's sent count |
| 3 | Merge this branch's re-read fix | up to 124 | checks + e2e `resolve-all,held-fact,released-unfilled` | as left | `answers` audit: "offered once to read cut questions whole" above 0, then cut-short count falls |
| 4 | Applier fills `priorfamily` wordings via one answer function (design 1, 2) | 137, after step 2 | step 2 | parity 48/48; e2e `priorstrict`, flip `priorNeverReleasedOnAWordingTheApplierDoesNotRead` | released prior postings sent with "No" once |
| 5 | Applier enters profile fields (residence, state, country, degree, dates, names) | 16 + 3 + new | fixtures per control | e2e `resolve-all-release` passes, then `ZB_FIELD_RELEASE` on | stop split (b) falls from 44 |
| 6 | Remaining defects: Workday buttons-only (2), give-ups (2), Greenhouse no-form (2), Oracle (2), SuccessFactors registration (2) | 10 | holds report | selftest fixtures | holds report |
| 7 | Security rollout: Lovable publishes main, applies #23 then #24, deep scan; owner rotates the panel password and 17 portal accounts; engine login provisioned | all users | Lovable, owner | deep scan clean | `secaudit` portal count 0; verify log "engine login" |
| 8 | Owner settings review: Ashby/JazzHR hand-over (1,176 held), radius (957 beyond), UKG/ADP accounts (20) | about 2,150 | owner decision | none | holds report section 2 |
| 9 | Counter by the person's time zone; 6 follow-ups sent for unsent applications; provenance signs | accuracy | none | unit | audits |

The 167 historical requirements stay in `docs/MASTER-REQUIREMENTS-AUDIT.md`; nothing above replaces a row.

## 6. Implemented tonight (branch `ren/night`, not merged)

- `answerpath.mjs`: `WORDING_WHOLE_KEY`, `wordingKeyFor`; `wordingOffer` offers a posting once more when
  its note lacks the whole mark (written before `d90f86b`), whatever earlier offer it had, and also where
  other items wait on the person. Guards unchanged: never one pressed, held, sent, or already offered
  under the new key; never one the answer path's own release already returned (`BACK_KEY`).
- `answerback.mjs`: the offer is recorded under the key its note calls for; 8 a round as before.
- `unit.mjs`: one expectation changed on purpose (an old-form note after the first key is now offered),
  one new block of 10 cases.
- `holdreport.mjs`: new pure `sentByDay` and report section 8 (sent per UTC day and system for 30 days, and
  each day's parked postings by reason; reads only, counts only). It runs with `audit.yml only=holds`, so
  step 1 of section 5 needs no new workflow.
- Tests: `node unit.mjs` 1312 of 1312; eslint and wfcheck clean. One `checks.yml` run was dispatched on the
  branch at the end of the night (read its result first); no e2e and no production run.

## 7. Unfinished

- Step 1 is built, not yet run in production (needs the branch on main, then `audit.yml only=holds`).
- Steps 4 and 5 are designed, not built.
- e2e for this branch has not run.

## 8. Start here tomorrow

1. Ask the owner to do step 2 first thing; it needs no code.
2. Read the `checks.yml` result on `ren/night`; run e2e `resolve-all,held-fact,released-unfilled` on it; merge
   when green; run `audit.yml only=holds` and read section 8 (the day sending fell), then `only=answers`.
3. Then steps 4 and 5 as one change (the single answer function), certified with parity and e2e.

## 9. Final preparation before reset (2 Dec, second stage)

### 9.1 Overnight CI
`checks.yml` 46835980022 on `558a6f5`: **success** (all jobs). The truncation fix is ready for e2e
`resolve-all,held-fact,released-unfilled` (with migrations), then merge.

### 9.2 Every candidate-answer implementation (the conflict map)

| # | Where | What it answers | Used by |
|---|---|---|---|
| 1 | `resolveall.mjs resolveQuestion` (line 436) | the full order: record, confirmed answers, facts, calculation, standing, prose | the pass only |
| 2 | `answerpath.mjs planAnswer` (606), `deduce` (489), `deducePrior` (385) | statements and prior employment | the pass; the applier calls `deducePrior` directly at `apply.mjs` 8160 and 11717 |
| 3 | `resolveall.mjs applierAnswer` (1039) | a SUBSET of 1: standing, `formIntelAnswer`, `fieldAnswer`, four special readings | the applier |
| 4 | `apply.mjs answerQuestion` (1306) | `knowledgeFirst`, `intelWaits`, then 3, then `priorFamilyAnswer`, then its own older rules | the applier |
| 5 | `apply.mjs fieldValue` (1699) | profile fields by label | the applier |
| 6 | `apply.mjs lastResort` (8137), `defaultYesNo` (7833) | defaults; now behind `legalguard.mjs` | the applier |
| 7 | `apply.mjs answerFromWidgetId` (7144) | by widget id; types "United States of America" when the profile has no country | the applier |
| 8 | `standing.mjs standingAnswer`, `formintel.mjs`, `fieldanswer.mjs`, `legaltopic.mjs`, `priorapply.mjs` | parts called by 1, 3, 4 | both |
| 9 | Adapters (icims, oracle, paylocity, smartrecruiters, successfactors, ukg, adp) | none answer a question themselves (checked by ANS) | n/a |

The conflict is 1 against 3+4+5+6: the pass decides with the whole of 1, the applier fills with a subset
and its own older rules. `parity.mjs` measures it: 42 of 48 after tonight (41 before). The six that differ:
two prior wordings where the probe cannot set the statement time, two acknowledgements (wording of the
tick), two self-identification decline lines.

### 9.3 Final architecture (one engine)

- **One function, `resolveall.mjs resolveQuestion`, answers. `applierAnswer` becomes a thin call to it**
  with the applier's context (`profile`, `roles`, `answers` on file, `selfid`, `at`), returning the answer
  for every source except `person`; `generated` prose stays the applier's existing prose path.
- `apply.mjs answerQuestion` calls it first. `knowledgeFirst` and `intelWaits` stay as guards in front (they
  only ever withhold). Its older rules after the call are deleted one family at a time, each deletion
  gated by parity staying equal and the selftest staying green.
- `fieldValue` keeps only the mapping from a profile field to a control; `lastResort` and
  `defaultYesNo` keep only what `legalguard.mjs` permits; `answerFromWidgetId`'s country default goes
  (it types a country the profile does not hold).
- **Release rule:** the pass releases a posting only on answers obtained through the same call. Parity
  48 of 48 becomes a required unit check.

### 9.4 The 137 prior-employment questions: corrected finding

The analyzer's "the deduction does not read this phrasing: 137" means **no reader recognises the wording
at all** (`backlogclass.mjs priorWhy`: `priorEmployment()` returns null), not that the applier fails to
fill it. The separate family wordings sit inside the 250 "statement not confirmed". So:

1. **Family wordings (built tonight, see 9.7):** the pass and the applier now use one rule.
2. **The 137 unread wordings:** print them. Add to `backlogclass.mjs` one line per distinct unread prior
   wording, with the employer replaced by "[the employer]" (`normalize.mjs questionKey` already does
   this) and its posting count; then extend `priorfamily.mjs` for each that is a plain prior-employment
   question, with a held-out case each. Without the wordings this cannot be finished; it is one audit run.
3. Both depend on the owner's complete-history statement; until then every one stays the person's.

### 9.5 Why profile information does not reach forms (items 16 + 39 "on record, not taken")

- **Proven:** the pass withholds profile-field releases (`ZB_FIELD_RELEASE` off) because e2e 46796594850
  showed a residence question released and not entered (5 of 5 held by the gate).
- **First thing to check (hypothesis, from reading `answerQuestion`):** `intelWaits(label, p)` returns
  before `applierAnswer` is reached (`apply.mjs` ~1322), so a question the intel layer marks as waiting
  never gets `fieldAnswer`'s reading. Log `knowledgeFirst`, `intelWaits` and `applierAnswer` for the
  label inside scenario `resolve-all-release`; the round's own output is not in the job log today, so
  print it there.
- **Known separately:** stop split (b) "a profile field the record holds, left empty: 39" is the
  control's operation (state, country, degree, date parts, names): `fieldValue` has the value; the
  widget is not operated. Needs one fixture per control (fin-run.md "Form-parsing stops").

### 9.6 Redundant, disabled or disconnected intelligence

| Item | State | Action |
|---|---|---|
| `ZB_FIELD_RELEASE` | off | remove after 9.5 passes e2e |
| `apply.mjs` older answer rules after `applierAnswer` | duplicate of the pass, drift source | delete by family under parity (9.3) |
| `answerFromWidgetId` country default | types a value not on the profile | remove |
| `backlogclass.mjs priorWhy` text "the applier does not answer yet" | stale after 9.7 | reword |
| e2e check `priorNeverReleasedOnAWordingTheApplierDoesNotRead` (`scenarios.mjs` ~894) | asserts the old behaviour | flip to "released and sent No once" for kind `prior`; keep `prioralias` withheld |
| `SEAL_UNSEAL_KEY`, `OUTREACH_SEND_KEY` | unset on purpose | keep unset |
| Held jobs in watch.yml `held_for_db_load` (discover, crawl, indexes, nearby) | off since the database load | supply; restore one at a time after throughput returns |
| Engine login (#23) | inert until provisioned | section 5 step 7 |

### 9.7 Implemented in this stage (branch `ren/night`, not merged)

- `answerpath.mjs`: `deducePriorFamily` and `plainPrior` (moved from `priorapply.mjs`); `deduce` now
  settles family wordings by that one rule. `priorapply.mjs priorFamilyAnswer` delegates to it.
  "No" only under the confirmed complete-history statement, never when the resume may name the employer,
  never a "Yes" where the wording asks capacity or dates; acquisitions, predecessors and the other
  "never" wordings stay the person's (existing unit check, unchanged, passes).
- Tests: unit 1313 of 1313 (one expectation changed on purpose: the 15 production family wordings are now
  answered by the pass, and asserted equal to the applier's answer; one new block). Held-out
  `zeroblockers.mjs`: resolved 21 of 53 (18 before), **wrong 0, legally significant 0**. Parity 42 of 48
  (41 before). eslint clean.
- **Not run:** CI and e2e for this commit. e2e `resolve-all` will fail on
  `priorNeverReleasedOnAWordingTheApplierDoesNotRead` until that check is flipped (9.6); do that first.

### 9.8 Permanent regression tests that would have caught 29 Nov

1. **Throughput canary (e2e scenario `fresh-person`).** A synthetic person with a full profile and NO
   review marks, 10 ordinary postings whose forms ask the six commonest questions in production
   (sponsorship, work authorization, prior employment, age, relatives, relocation). Assert the sent
   count and the parked-by-reason counts against a recorded baseline; fail when sent falls by more than
   a set share without the baseline being changed in the same commit. On 29 Nov this goes from 10 sent
   to 0 and names the six questions.
2. **Same scenario after the eight confirmations:** all 10 sent once. Proves the recovery path.
3. **Parity as a unit check** at 48 of 48 (9.3).
4. **Production alarm (health step, counts only):** sent in the last 24 h under a share of the 7-day
   daily mean while postings were tried, and the top stop reason; the owner is told once. The 1 Dec fall
   would have been reported the same day.
5. **Daily history kept** (`holdreport.mjs` section 8) so the next fall is dated without logs.

### 9.9 Implementation sequence for Operation Renaissance (start here; no investigation needed)

1. Owner: Review page, eight confirmations (true values only), sponsorship and relatives.
2. `ren/night`: flip the e2e check (9.6), dispatch checks + e2e `resolve-all,held-fact,released-unfilled`;
   merge when green. Run `audit.yml only=holds` (section 8) and `only=answers`; dispatch `resolve`.
3. Print the unread prior wordings (9.4 step 2); extend `priorfamily.mjs`; held-out cases; merge.
4. One engine (9.3): `applierAnswer` calls `resolveQuestion`; parity 48 of 48 as a unit check; delete the
   applier's duplicate rules by family.
5. Profile fields (9.5): the `intelWaits` order, then fixtures per control; `resolve-all-release` green;
   remove `ZB_FIELD_RELEASE`.
6. Regression tests 9.8 items 1, 2 and 4.
7. Section 5 steps 6 to 9 (remaining defects, security rollout, owner settings, accuracy items).
