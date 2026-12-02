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
