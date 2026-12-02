# Renaissance pre-flight findings (2 Dec 2026)

Read-only sweep on branch `ren/night` (`1fdf805`). One bounded stage: static inspection and run metadata
only; nothing was changed, deployed or submitted. Already documented problems are in
`RENAISSANCE-OVERNIGHT-HANDOVER.md` and `MASTER-REQUIREMENTS-AUDIT.md` and are not repeated; section 3
lists them by name only. "Proven" means the evidence is cited; "hypothesis" means it is not yet.

## 1. New findings, by priority

### P1-A. Fixes shipped on 2 Dec are not in the retry registry, so the postings they fix are never tried again
- **Evidence (proven).** `refixed.mjs REFIXED` ends at key `walled-not-tried`, dated 1 Dec 08:00 UTC; the
  file was last changed 1 Dec. The closure release (main `d7adbe9`, 2 Dec) added `blankscreen.mjs`
  (Workday empty final screen, 12 postings), the Greenhouse `select__single-value` fix (the "country
  country country phone" stops), `phasecap.mjs` (sign-in hang, 3) and `formverify.mjs`, with no registry
  entry. The holds report prints for each of the 39 defects "requeued once after a code change
  (refixed.mjs, one retry per fix)": that happens only for a registered fix.
- **Files.** `refixed.mjs` (`REFIXED`, `RETRYABLE_PARKED`), `apply.mjs requeueStaleParked`.
- **Root cause.** Registering a fix is a manual step no check enforces.
- **Consequence.** The 39 parked defect postings, and every Greenhouse posting parked on the phone
  country, stay parked although the code that stopped them is fixed. Isolated fixes never reach the
  postings that motivated them.
- **Remediation.** Add one entry per 2 Dec fix (note shape, systems, date), each offered once. Add a unit
  check: a commit that adds a fixture under a "fix" selftest name without a `REFIXED` entry fails.
- **Regression test.** Unit: each registry entry matches at least one note shape from the holds report
  fixtures; e2e: a posting parked with the Workday empty-screen note is offered once and sent.
- **Priority.** First code change of Renaissance; small.

### P1-B. The certification forms ask none of the questions real forms ask
- **Evidence (proven).** `loadtest/e2e/portal.mjs`: the "ordinary application form" every size test and
  most scenarios use has no sponsorship, work-authorization, prior-employment, age or relatives question;
  those exist only as single opt-in kinds (`?sponsor`, `?prior`, `?drug`, `?weekend`) used by two
  scenarios. Production round 46763564700: every Workday and Greenhouse form asked at least one. The
  seeded person in several scenarios has confirmed `review_marks` (`mock2.mjs` 155).
- **Root cause.** Tests measure the machinery (send once, stop, cap, isolation) on a form that is easier
  than any real one, with a person who is already onboarded.
- **Consequence.** "10 of 10 applied" was certified on every release from 29 Nov to 2 Dec while
  production sent 0 to 2 a day. Thousands of passing tests could not see the collapse.
- **Remediation.** Make the ordinary form carry the six commonest production questions by default; add
  the fresh-person canary (handover 9.8); record a baseline of sent and parked-by-reason.
- **Priority.** With the first merge; it is the test that guards everything else.

### P1-C. Parity and held-out benchmarks measure agreement on our own wordings, not production coverage
- **Evidence (proven).** Held-out 53 cases: 21 resolved, 0 wrong. Production pass: 996 questions, 23
  settled. 137 production prior-employment wordings are read by no reader, and none of them is in the
  held-out set, because the set was written from wordings the code already knew.
- **Consequence.** Benchmarks rose across four operations while production resolution stayed near 2%.
- **Remediation.** Build the held-out set from production: the analyzer prints each distinct unsettled
  wording once with the employer masked; a sample becomes the benchmark, refreshed weekly. Report
  "share of production questions settled", not cases passed.
- **Priority.** With handover step 3.

### P2-A. Two scheduled jobs are still held, against the record that says they were restored
- **Evidence (proven).** `watch.yml` line 313: `held_for_db_load=" resolve.yml natcat.yml "`. Last runs:
  both 1 Dec about 15:05 UTC, by hand. The master audit and earlier handovers list them as restored.
  `resolve.yml` here is the location resolver (not Resolve All); `measure` reports 216 waiting postings
  with no measured distance and the claim passes over "no distance measured" postings.
- **Consequence.** Postings without a distance cannot be claimed; the national catalogue is not
  refreshed. Supply shrinks quietly.
- **Remediation.** Restore each after one measured run, as the other five were; add a unit check that
  the hold list is empty or each entry carries a dated reason.
- **Priority.** Second day; supply matters once answers flow.

### P2-B. Run history before 1 Dec is gone, and a workflow exists that deletes every finished run
- **Evidence.** The Actions API holds one run older than 1 Dec 03:00 UTC (proven). `cleanup.yml`
  ("Delete every finished run", hand-dispatched) exists; its only recorded run is 25 Nov (proven). What
  removed 26 to 30 Nov is **not established** (repository retention setting, or deletions not recorded).
- **Consequence.** The 29 Nov collapse could not be dated from logs; every forensic question now needs a
  production read.
- **Remediation.** Owner: check Settings, Actions, retention (set at least 14 days). Remove or guard
  `cleanup.yml`. Keep one daily counts line in the database (the `holdreport` section 8 figures).
- **Priority.** Owner check on day one.

### P2-C. The full Resolve All pass has no schedule
- **Evidence (proven).** `answers.yml` triggers: `repository_dispatch` (answers, resolve) and by hand
  only. Its last run was the coordinator's dispatch at 04:25 UTC on 2 Dec. Each apply round runs
  `answerback.mjs`, which releases settled postings, but the pass's wider reading (`refusedback.mjs`
  error-filed questions, the pass rows the panel shows) runs only when someone presses Resolve All.
- **Hypothesis.** Some releases therefore wait for a human press; how many is not measured.
- **Remediation.** Add it to `watch.yml`'s list at a low rate (for example every 6 h), behind the same
  breaker; confirm with the analyzer that the round path and the pass release the same set.
- **Priority.** After P1.

### P2-D. One clock drives everything
- **Evidence (proven).** 35 of 55 workflows have no schedule of their own; `watch.yml` dispatches them.
  The backup (`cron/tick.ts` waking watch) needs `GITHUB_TOKEN` and `GITHUB_REPO` in the panel and
  reports "no GitHub connection in the panel" when they are absent.
- **Consequence.** If watch stalls or the panel token expires, every lane stops silently.
- **Remediation.** Confirm the panel token is set and dated; add the "sent in 24 h against the 7-day
  mean" alarm (handover 9.8 item 4), which also catches a stopped clock.
- **Priority.** Day two.

### P3-A. Silent failure is the applier's default style
- **Evidence (proven).** `apply.mjs`: 18,447 lines, 667 catches that discard the error
  (`.catch(() => {})`, `null`, `undefined`). 305 root modules.
- **Consequence.** A control that is not operated, a pick that does not take, a write that fails: each
  becomes a later, different-looking stop. This one pattern plausibly underlies "profile field left
  empty" (39), give-ups with no named step, and released-not-filled.
- **Remediation.** Not a rewrite. For the fill path only (`fillField`, list picks, `fieldValue` writes):
  count discarded errors per screen and print the count with the control kind; `formverify.mjs` already
  catches the result, this names the cause. Continue task 21 (modularize under fixtures) by family.
- **Priority.** Alongside handover step 5.

### P3-B. Modules nothing invokes
- **Evidence (proven).** Referenced by no other module, workflow or script: `certify.mjs`,
  `fallbackaudit.mjs`, `lifecycleaudit.mjs`, `clocksim.mjs`, `assesslane.e2e.mjs`, and six benches
  (`answerbench`, `archivebench`, `boardbench`, `proseb`, `resumeheldout`, `stopbench`).
- **Consequence.** Audits that were "built" in earlier operations never run; their completion rows
  overstate coverage.
- **Remediation.** For each: wire into `audit.yml` by name, or delete. Mark the matching audit rows
  "built, never run".
- **Priority.** Low; one sitting.

### P3-C. Reports that mislead their reader
- **Evidence (proven).** "the deduction does not read this phrasing" was read last night as a
  form-filling failure; it means no reader recognises the wording. `priorWhy` also says "the applier
  does not answer yet", untrue since 2 Dec. The daily counter says "today" in UTC.
- **Remediation.** One pass over analyzer labels: each names the layer at fault (recognition, answer,
  fill, read-back, release).
- **Priority.** With handover step 3.

## 2. Patterns behind several defects

1. **Decide in one place, act in another, with no check that they agree** (pass against applier; fix
   against retry registry; restore recorded against hold list; migration on main against applied).
   Each produced a "done" that was not in effect. Renaissance should add, for each pair, one check that
   compares the two.
2. **Certification on easier inputs than production** (forms, onboarded person, own wordings).
3. **Errors discarded at the point of failure, reported later as something else.**
4. **Completion recorded at "built", not at "in effect in production".**

## 3. Already documented (not repeated)

Honest-answers gate without the owner's confirmations; two answer chains; the spent re-read offer; owner
settings holding about 2,150 postings; 39 programming defects; profile fields not entered;
`ZB_FIELD_RELEASE`; migrations #23 and #24 and the deep scan; engine login; password rotation and 17
portal accounts; 6 follow-ups for unsent applications; provenance signs; email-ownership proof (I11).

## 4. Not examined in this stage (bounded; for Renaissance to schedule)

Mail ingestion and employer-response classification end to end; authentication expiry and credential
recovery in long rounds; race conditions in claiming under more than two people; database query cost
and caches; the extension. No evidence was gathered on these tonight, so nothing is claimed.

## 5. Supplement to the Renaissance sequence (handover 9.9)

| Insert | Work | Why |
|---|---|---|
| Before step 2 | P1-A: register the 2 Dec fixes in `REFIXED` | releases the 39 defect postings and the Greenhouse phone stops to the fixed code |
| With step 2 | P1-B: realistic ordinary form and the fresh-person canary | every later change is certified on forms like production's |
| With step 3 | P1-C and P3-C: production-derived benchmark; honest labels | the 137 wordings, and a number that predicts production |
| After step 4 | P2-C: schedule the pass; P2-A: restore the two held jobs | nothing waits on a human press; supply |
| Day one, owner | P2-B: Actions retention; P2-D: panel GitHub token | evidence kept; the clock has a backup |
| With step 5 | P3-A: name discarded errors on the fill path | causes instead of symptoms |
| Any time | P3-B: wire or delete uninvoked modules | the audit says what is true |
