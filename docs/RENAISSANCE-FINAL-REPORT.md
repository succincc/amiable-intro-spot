# Operation Renaissance: final report (2 Dec 2026, 18:05 to 22:05 UTC)

Status words, used exactly: **implemented** (code exists) / **integrated** (on the release commit, wired) /
**tested** (isolated) / **certified** (the exact release passed checks, load test, end to end) /
**deployed** (on main, the engine runs it; panel and database changes need Lovable) /
**production proven** (seen in a production run, id given). Synthetic results are never production results.

## 1. Result in one paragraph

The cause of the collapse is established and the engine's own share of it is fixed and certified; the
person's share is not yet done, so production sending has **not** recovered and nothing here claims it has.
At 18:03 UTC the engine had sent 0 applications today. The release makes one answer engine serve the pass
and the applier, enters what it releases, retries the postings earlier fixes left parked, runs Resolve All on
a schedule, and is certified on forms that ask what real forms ask. What still holds postings: the owner's
unanswered one-time questions (3 facts, 4 statements, 2 consents), wordings no reader recognises (137, their
recovery audit is waiting on a production gap), and owner settings.

## 2. Root causes (evidence in RENAISSANCE-OVERNIGHT-HANDOVER.md and RENAISSANCE-PREFLIGHT-FINDINGS.md)

| # | Cause | State after this operation |
|---|---|---|
| 1 | `c74cfc0` (29 Nov) stopped answering legal and personal questions by default; the one-time review was never completed | Safeguard kept. Sponsorship confirmed by the owner today; `over_18`, `can_background_check`, `willing_to_relocate` and 4 statements still open: **requires the owner** |
| 2 | Two answer chains (pass and applier) that disagreed | **Certified**: one engine; agreement 42 to 48 of 48, a required unit check; independent accuracy set 63 cases, 0 wrong |
| 3 | Labels reached the engine with the control's name and id appended ("…affiliates? prior prior"), so released questions were not entered | **Certified**: `labeltail.mjs`, applied at the engine's entry; e2e `resolve-all` family wording sent "No" once |
| 4 | The applier's guard returned before the engine was asked, so profile answers never reached forms | **Certified**: order fixed; `resolve-all-release` passes |
| 5 | A high school was not read as the school; education end year typed from the last job | **Certified**: `edublock.mjs` (found only because the test form became realistic: 14 of 14 parked before) |
| 6 | Fixes shipped without registering their parked postings for retry | **Certified**: 10 registry entries; unit guard `unaccounted()`; e2e `refixed-offer` |
| 7 | Certification forms asked none of the real questions; benchmarks written from known wordings | **Certified**: realistic two-page form is the default; `fresh-person` scenario with a baseline; accuracy set independent of both readers |
| 8 | The once-only re-read of cut questions was spent before notes were whole; notes cut again after being written whole | **Certified**: second key for old notes; three later cuts removed |
| 9 | Resolve All ran only when pressed; two jobs held though recorded restored | **Integrated**: pass every 6 h from the clock; `natcat.yml` restored after measured run 46947960724; `resolve.yml` restored after measured run 46955471179 (452 database calls, 0 of 5xx, 0 writes lost, 28 careers systems found in 51 min) |
| 10 | Wrong answers reachable in both chains | **Certified closed**: compound answered from one fact (two shapes), pay and "minimum qualifications" ticked as terms, AI screening ticked without authorization, work permit answered from sponsorship, age read from a degree, a self-ID default read as a fact |

## 3. What changed (files and functions)

- **One engine:** `resolveall.mjs` (`resolveQuestion`, `applierAnswer` now a call to it, `applierReproduces`,
  `fillFor`, answer contract), `plainrules.mjs`, `recordanswer.mjs`, `answerpath.mjs` (`deducePriorFamily`,
  `wordingOffer`), `labeltail.mjs`, `standing.mjs` (`future_roles`), `apply.mjs answerQuestion` (14 duplicate
  rule families removed; widget country default removed), `legalguard.mjs` unchanged in front.
- **Execution and recovery:** `refixed.mjs` (`REFIXED` +10, `FIXTURE_BACKLOG`, `MODULE_BACKLOG`,
  `unaccounted`), `edublock.mjs`, `fillerrors.mjs` (271 of 672 discarded fill-path errors now counted per
  posting by control and cause), `blankscreen.mjs isChromeOnly`, `peek.mjs` (a lane with only resting
  employers ends at the peek), `apply.mjs requeueStaleParked` (defects before question stops),
  `stopwords.mjs` and three cut sites.
- **Certification:** `loadtest/e2e/realform.mjs`, `realpeople.mjs`, `fresh-person.baseline.json`, scenarios
  `fresh-person`, `refixed-offer`; `loadtest/heldout/accuracy.mjs`, `parity.mjs` (required).
- **Scheduling, monitoring, accounting:** `watch.yml`, `answers.yml`, `clockjobs.mjs`, `prodalarm.mjs` (in
  `health.yml`), `cleanup.yml` (typed confirmation, keeps 14 days), migration `20261210100000_person_day.sql`
  (#25), `secaudit.mjs` provenance breakdown (paged), `wfcheck.mjs` (refuses an unreadable workflow).
- **Maps and audit:** `docs/SYSTEM-MAP.md` (23 subsystems, 11 breaks), `MASTER-REQUIREMENTS-AUDIT.md` section 11.
- Trackers with every detail: `docs/completion/ren-int.md`, `ren-exe.md`, `ren-sys.md`.

## 4. Release and certification

Release commit: see the top of `git log` on main after this report's commit; code certified at `d1394eb`
(branch `ren/rel`), which is `852ce52` plus 19 lines in 4 files (`recordanswer.mjs`, `resolveall.mjs`,
`loadtest/heldout/accuracy.mjs`, `unit.mjs`). After certification two changes were added: this report and
the removal of `resolve.yml` from the clock's hold list (one line, after its measured run; unit and wfcheck
re-run locally).

| Run | Commit | Result |
|---|---|---|
| checks 46957840260 | `d1394eb` | success (applier Node 20 and 22, full fixtures, window, panel) |
| e2e 46957845923 (migrations; realistic form sizes 2, 5; 7 scenarios) | `d1394eb` | success: resolve-all, resolve-all-release, released-unfilled, fresh-person, held-fact, refixed-offer, stop-at-submit |
| e2e 46955364373 (migrations; sizes 2, 5, 10, 20, 30; every scenario) | `852ce52` | every size applied all ordinary postings (4, 10, 20, 40, 60 of the same), 0 sent twice, 0 wrong person; 23 scenarios passed, including stop, cap, signal and kill at Submit, uncertain after Submit, key rotation, backup and restore, fair share, fresh-person, refixed-offer |
| loadtest 46955358461 | `852ce52` | success (trusted-evidence, booking steps, person-day, capability equality) |
| Local | release | unit 1,365 of 1,365 (also as CI runs it), tsc, eslint, wfcheck clean |

Not run on the final commit: the load test (no SQL or migration changed in the 19 lines).

## 5. Production

**State at 22:00 UTC. Sending has not recovered; no application was sent today (0 of 300 at the last round that ran).**

- **Deployed:** main `552d5fc` at 21:25 UTC (tree identical to the certified branch), then hotfix `048d197` at 21:56.
- **A release defect reached production and stopped two rounds (21:36 and 21:41 UTC, runs 46976072429,
  46976973388).** The round's gate runs `node unit.mjs` before the browser library is installed; the two new
  required checks (parity, accuracy) load `apply.mjs`, which imports it. Certification could not see this:
  `checks.yml` installs the library first. Both rounds stopped at the gate: nothing was opened, pressed or
  sent. Fixed in `048d197` (reproduced locally without `node_modules`: 1 failed before, all pass after; with
  the library both probes run). **Not yet seen passing in a production round** at the time of writing.
  Lesson recorded: the gate's own environment needs a certification job (continuation, first item).
- **Mistake by the coordinator:** an audit runner dispatched `audit.yml` every few minutes from 18:49 to
  19:20 UTC while rounds ran; each was refused in seconds and mailed the owner (at least 12). Stopped at
  19:22; nothing in production was read or changed by them.
- **Measured runs (production, main):** `natcat.yml` 46947960724 success; `resolve.yml` 46955471179 success
  (452 database calls, 0 of 5xx, 0 writes lost, 28 careers systems found in 51 min). Both restored to the clock.
- **Answers audit** (masked wordings, layers): run started 21:37 UTC, in progress at the time of writing.
  **Resolve All** and the **holds audit** (day-by-day history) follow it. Their figures are not in this
  report; they go into `MASTER-REQUIREMENTS-AUDIT.md` section 12 when read.
- **Production figures still at their earlier values:** 428 answer-blocked postings; 996 questions, 23
  settled, 1 released (run 46809686346, before this release).

## 6. Every outstanding item, classified

### Fixed and certified (awaiting production proof)
One engine; label tail; guard order; education block; registry and guard; realistic certification; second
re-read key; scheduled pass; alarm; cleanup guard; wrong-answer paths in section 2 row 10.

### Awaiting deployment (Lovable, in this order)
1. Publish main (panel sources changed: `src/lib/standing.ts` gains `future_roles`; earlier closure changes
   `decideMember`, sign-in message).
2. #23 `20261208110000_engine_identity.sql`, then #24 `20261209100000_trusted_evidence.sql` (prompts and
   verification queries: `docs/completion/cl-sec.md`), then #25 `20261210100000_person_day.sql` (independent).
3. The "Answer once" section on the Review page (prompt in `docs/completion/ren-int.md`): held facts,
   statements, and the two consents `ai_screening` and `future_roles`, asked once for every user.
4. A fresh deep security scan of the exact published release.
Never `20261201150000_urgent_notices_live`. `OUTREACH_SEND_KEY` and `SEAL_UNSEAL_KEY` stay unset.

### Requires the owner (no code can supply these)
- Review page: over 18, background check, relocation; the four statements (complete history first);
  relatives; the two consents. True values only.
- Rotate the panel password; update `APPLYPILOT_PASSWORD`; change or reset the 17 portal accounts that hold it.
- Create the engine login and set `ENGINE_EMAIL` / `ENGINE_PASSWORD` (until then every round runs on the
  owner's login, and the owner's own session can write what a member's cannot).
- Find what deletes workflow runs after about 28 hours (Settings, Actions, retention; account security log;
  outside tools holding a token). Nothing in the repository does it.
- Confirm the panel's `GITHUB_TOKEN` expiry (the clock's backup).
- Decisions: Ashby and JazzHR hand-over (1,176 held), radius (957 beyond), UKG and ADP accounts (20),
  email-ownership proof for access requests (I11), whether members get the "send my review band" switch,
  whether the cap's day follows the person's zone as the counter now does.

### Externally blocked
Employer human checks (SmartRecruiters rests, 94 queued); portals' own unseen checks (Eightfold 18, Oracle 8,
iCIMS 6); boards that take signed-in accounts only.

### Unfinished, with exact continuation
| Item | Continuation |
|---|---|
| The gate's environment is not certified | Add a checks.yml job that runs `node unit.mjs` and `node --check` exactly as apply.yml's gate does (no browser library, Node 20), and set `UNIT_REQUIRE_PROBES=1` in the jobs that install the library; confirm the next round passes the gate on `048d197` |
| 137 prior-employment wordings no reader recognises; 72 one-offs; 42 compound | Run `audit.yml only=answers` on main in a gap; save the `backlog wording [` lines; `node loadtest/heldout/wordingsread.mjs <file>` on `ren/int-next`; extend `priorfamily.mjs` by pattern, two dev and two held-out cases each; certify; merge |
| 9 defect postings never reproduced (Greenhouse 4, Paylocity 1, Oracle 2, SuccessFactors 2) and the iCIMS email step | `apply.yml` on main, `dry_run=true`, one lane each; read "fill path:" and "Last step reached"; fixture, fix, register |
| Applier rules still answering where the pass asks the person | `fromProfile`, `livesInListedState`, "did you graduate", government employment, licensed physician: move into the engine or delete, under parity |
| `ZB_FIELD_RELEASE` | e2e now passes with it on; turn on by default after one production round shows profile fields entered |
| Label over 160 characters dropped by `readLabel`; 12 unknowns a screen; panel display over 300 | fixtures, then lift |
| Remaining 401 discarded errors outside the fill path | classify by table in `ren-exe.md`; convert navigation, auth, submit, recovery |
| Mail classification in production | `mail.yml audit=mailaudit` (read-only): no production figure exists |
| Provenance signs (17, 11, 24) | `secaudit.yml check=provenance` after merge: the old read took one page of 1,000, so the counts may be overstated |
| Live owner and member acceptance test | cannot run from the development environment; procedure in section 8 |
| `calendar.server.ts` line 200 reads `profile.timezone`, which does not exist | one-line fix with a test |

### Material security concerns that remain
1. No separate engine identity in production (#23 not applied, login not provisioned).
2. #24 not applied: a member's own session can still fabricate confirmations and move queue state.
3. The owner's panel password sits in 17 employer portal accounts until rotated.
4. Email ownership is unproven at access request (held logins grant nothing until approval).
5. The last deep scan predates this release; a fresh one is required after publish.

## 7. Scorecard (measured; no percentages of "completion")

| Area | Before | After | Evidence | Level |
|---|---|---|---|---|
| Pass and applier agreement | 42 of 48 | 48 of 48, required | unit | certified |
| Answer accuracy (independent set) | not measured | 63 cases, 0 wrong | `accuracy.mjs` | certified |
| Held-out resolution | 18 of 53, 0 wrong | 21 of 53, 0 wrong | `zeroblockers.mjs` | certified |
| Released then entered (family prior wording) | 0 of 3 | 3 of 3, once | e2e `resolve-all` | certified |
| Realistic form, confirmed person | not tested | 4/4, 10/10, 20/20 applied | e2e 46951023922 | tested on branch; release run in section 4 |
| Fresh person | not tested | 0 sent, 0 pressed, 7 questions named | e2e `fresh-person` | certified |
| Fixes with backlog retry | 0 of 10 registered | 10 of 10, guarded | unit, e2e `refixed-offer` | certified |
| Discarded fill-path errors | 672 silent | 271 counted and named | `fillerrors.mjs` | certified |
| Resolve All without a press | never | every 6 h | `watch.yml` | integrated |
| Requirements recorded "proven" that are | 19 | 15 (4 downgraded) | audit section 11 | verified |
| Unit checks | 1,313 | 1,365 | local and CI | certified |
| Applications sent today (production) | 0 at 18:03 | see section 5 | round logs | production |
| Postings released by the pass (production) | 1 of 428 | see section 5 | audits | production |

Throughput, automatic coverage in production, employer coverage, recruiter and resume intelligence,
unattended operation and competitive standing have **no new production evidence** from this operation and are
not scored.

## 8. Acceptance test the owner or a member must run (outstanding)

1. Sign in; Review page shows "Answer once" (after Lovable's step 3); answer every item truthfully.
2. Wait one round (about an hour); Dashboard "sent today" rises, or each parked posting names one question.
3. Open one sent application's evidence; confirm the answers shown match the Review answers.
4. Press STOP; confirm nothing is sent in the next round; press START.
5. A member repeats 1 to 4 and confirms they see none of the owner's records.

## 9. Next actions, in order

1. Owner: Review page answers (section 6).
2. Coordinator: answers audit, holds audit (section 8 of the holds report dates the fall), `resolve`
   dispatch, then read the next rounds' "sent" and the alarm's first issue.
3. Lovable: section 6 deployment order.
4. Continuation table, top to bottom.
