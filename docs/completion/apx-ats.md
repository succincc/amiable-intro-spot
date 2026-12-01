# apx/ats: applying engine and ATS coverage (OPERATION APEX, 1 Dec 2026)

Branch `apx/ats` from main 8c1c978. Status words: built / tested (isolated) / on main / proven in production.
Nothing here is proven in production. The coordinator measures that after integration.

## 1. Zero-sends defect: "queued: claimable 204" while lanes found "nothing waiting"

### Finding (from code, the coordinator's verify 46692452587 and the public lane logs)

**Internal defect (fixed): lane page starvation.**
- A portal lane (`ATS_ONLY`) read the 30 newest queued postings of its kind (`limit=30`, ordered `posted_at.desc`).
- It then passed over, in the program, every posting its own rules hold: employer resting (`CHECKED >= 3`), board resting (`heldByRest`), own site, held system, an employer busy or stopped this run, another shard.
- It never read past those 30.
- In the owner's queue, 54 SmartRecruiters postings at 3 employers resting after challenges seen on opened postings were the newest. They filled the page.
- Log evidence (job logs, timed rounds, owner):
  - other lane 142720608335 (14:47Z): 4 workers, "No queued other jobs left." ×4, "0 sent of 0 tried - nothing was waiting".
  - other lane 142776353802 (16:08Z): the same.
  - other lane 142755769472 (15:38Z): 1 UKG reached, then nothing.
- Meanwhile 96 postings the rules take sat behind the page: Eightfold 17, UKG 11, ADP 8, Paylocity 5, iCIMS 3, Pinpoint 2, and 50 SmartRecruiters postings at employers that were not resting.
- Fix (`claimpage.mjs`, hook in apply.mjs's lane claim):
  - The lane reads page after page in a stable order (`…,id.asc`) until a posting is won, a page comes back short, or `CLAIM_PAGES` pages have been read (default 8).
  - No rule changed.
  - A lane that takes nothing now says which rules passed over how many, instead of "nothing was waiting".

**Report defect (fixed): `unsent.mjs` "queued: claimable".**
- It counted every queued posting that had a distance and attempts left, and ignored the claim's other rules.
- With the claim's context (`watchdog.mjs contextFor` + `claimtrace.mjs claimVerdict`), "claimable" now means only what the claim takes.
- `watchdog.mjs` itself was already correct: it uses claimVerdict.

**Fresh-only rounds (legitimate).** The hand-on "fresh-only" rounds (e.g. 15:27Z, 16:59Z) take only postings from the last 48 h at or above the score bar. "No queued other jobs left in the fast lane" is correct there.

**Workday shards (legitimate).** `workday@2of3` serves a third of the employers by hash. With 14 claimable Workday postings at a few employers, one shard can hold none. One application per employer per run (the `STALLED`/`BUSY` rules) limits the rest.

### Reconciliation of the 204 (owner, 11:32 ET, verify 46692452587)

These are the 219 queued postings minus 13 with no distance and 2 at 3 attempts (`unsent.mjs`).

| Class | n | Kind | Who moves it |
|---|---|---|---|
| Beyond the radius (Workday) | 29 | legitimate: owner geography (radius 25 + 3) | nobody; never changed here |
| Employer resting: 3+ challenges seen on opened postings in 3 days (SmartRecruiters, 3 employers 23/27/4) | 54 | legitimate: external challenge, per-employer evidence | next round once the rest ends |
| Own site / unknown system held (OWN_SITE_HOLD) | 5 | legitimate: deliberate hold (A17) | owner (I34) |
| Claimable by the rules: other lane (SR 50, Eightfold 17, UKG 11, ADP 8, Paylocity 5, iCIMS 3, Pinpoint 2) | 96 | **internal defect: lane page starvation (fixed)** | next round after integration |
| Claimable: Workday 14, Greenhouse 3, SuccessFactors 3 | 20 | reached by their lanes; one employer at a time and shards | next rounds |
| **Total** | **204** | | |

Expected outcomes once reached, from their last notes. Not a send forecast, and too few to tell rates:
- UKG 11 ("the same stop after a retry"): the board takes applications only from a signed-in account. UKG_ACCOUNTS is off (A13), so these will park as login. That is external.
- Pinpoint 2: the same stop after a retry.
- The other 103 claimable postings (SR 50, Eightfold 17, Workday 14, ADP 8, Paylocity 5, SuccessFactors 3, iCIMS 3, Greenhouse 3) are reachable for the first time.

## 2. SmartRecruiters: evidence-based reassessment

- The current code is already evidence-based:
  - The system-wide rule runs only with `SYSTEM_WALLS=1`, and no workflow sets it (owner decision of 1 Dec).
  - Each posting is opened and held only for a challenge drawn on its own page.
  - An employer rests after 3 challenges seen on its opened postings in 3 days. That is per employer, not per system.
- The production numbers: 54 resting at 3 employers; 2 old system-wide set-outs; 22 challenges seen on opened postings, the latest 0 days ago.
- The "104 held by an employer-system rule" were therefore 54 held per employer (evidence) and 50 claimable but starved by the defect in section 1.
- Built: `srevidence.mjs` (report only). For each SmartRecruiters posting not sent it gives the evidence class: seen on this posting / employer resting / seen at its employer (14 days) / set out by the old system rule / none. It also gives per-employer counts as employer-xxxxx. It prints in `claimtrace.mjs`, which already runs in verify.yml.
- No switch is needed: the attempted set does not change (per-employer is already the behaviour). Nothing bypasses a challenge.

## 3. False or broad failure classes

- The "program defect" in the 09:05 ET other-lane round was `frame.$$: Frame was detached`: iCIMS reloads its application frame after the email step.
- Fixed (`framegone.mjs`): before any press, such a throw puts the posting back in the queue once, with its attempt spent. Met again, it is filed as the error. After a press it is never this (settleAfterPress files it as sent-unconfirmed, as before).
- A7 (Oracle/iCIMS email step with an invisible check): unchanged. It is classified honestly and stays an external stop.
- Prior-employment questions stay legitimate stops: they are never guessed, and nothing here changed that.

## 4. Submission evidence across every adapter

- Every adapter (Workday, Oracle, SuccessFactors, Eightfold, iCIMS, UKG, Paylocity, ADP, the universal filler) sends through the one engine press: `beforeFinalSubmit(job, "form")`.
- `keepEvidence` runs there once, before the gate and the click.
- Re-presses after the first (a security code, Oracle's repairs) follow the evidence already kept for that application.
- Added: evidence before the fall-back reader's gate (`AGENT_FALLBACK`, off by default).
- Unit checks:
  - every `beforeFinalSubmit` call site is listed, and every evidence hook too;
  - a page that cannot be read and a save that fails return "failed" and never throw, so submission state is untouched.

## Requirements

| # | Requirement | Acceptance | Status | Evidence |
|---|---|---|---|---|
| 1a | Lanes reach claimable postings behind held ones | a page of held postings never hides a claimable one; no rule weakened | built, tested (isolated, unit model + source checks) | claimpage.mjs; unit "claimpage: …" |
| 1b | Lane verdict honest | "nothing was waiting" only when nothing was passed over | built, tested (unit) | nothingTriedTail |
| 1c | unsent "queued: claimable" matches the claim | beyond radius / resting / held split off | built, tested (unit) | unsent.mjs queuedHeldBy |
| 1d | Reconciliation of the 204 | every posting in one class | done (from production counts) | table above |
| 2 | SR evidence per posting | report by evidence class and employer | built, tested (unit); report only | srevidence.mjs, claimtrace.mjs |
| 3 | iCIMS detached frame not a program defect | requeued once before any press | built, tested (unit) | framegone.mjs |
| 4 | Evidence once before every final press | all gates covered; failure never throws | built, tested (unit) | unit "evidence: each gate…" |
| QA-D4 | A final button worded differently is never pressed as a step | "Submit ›", "Submit.", "Submit and Continue", "Review and Submit" go through the gate | built, tested (unit; selftest "workday: six screens" PASS) | submitgate.mjs finalWords |
| QA-D5 | Employer words of a sent application are press evidence | never offered again | built, tested (unit) | submitgate.mjs PRESS_WORDS |
| A1 | Throughput | sends in production | not proven; needs the next rounds after integration | |
| A7 | Oracle/iCIMS email step | unchanged (external) | open | |
| A8 | Two workers, one employer (two spellings) | one application per employer at a time, the employer normalised (samejob employerKey) in the lane's busy/claiming sets | built, tested (unit) | apply.mjs busyOf; unit "A8: …" |
| 5 | Workday stragglers, dropdowns, addresses, education blocks | not done (time) | open | |

## Continuation

1. After integration, read the next timed rounds' other-lane verdicts. Expect claims of Eightfold, ADP, Paylocity, iCIMS, Pinpoint and SmartRecruiters at non-resting employers.
2. Read `claimtrace` in the next verify for the SR evidence lines.
3. A8 across lanes (separate processes) is not covered: two lanes rarely share an employer (lanes are by system).

## Evidence (isolated; nothing here is production)

- unit.mjs: 1191/1191 on f988eff. Before this branch: 1176.
- Targeted local selftests, all PASS on f988eff (19 cases): icims (2), oracle (1), fault (13, with answering and former defaults), hidden steps (1), workday six screens (1), evidence (1).
- checks.yml (applier on Node 20 and 22, fixtures = full selftest, panel, window):
  - 46701426778 on de06a88: success.
  - 46704175958 on 1dc805b: success.
  - 46708317088 on f988eff: see the hand-back.
- e2e.yml 46708373092 on f988eff: see the hand-back.

## Production slot (read-only, for the coordinator after integration)

- What: `verify.yml` on main, no inputs. About 23 min (46692452587 took 22.6). Reads only, writes nothing.
- Why: it runs `claimtrace.mjs` (which now prints the SmartRecruiters evidence per posting) and `unsent.mjs` (whose "queued: claimable" now follows the claim's rules).
- When: after the first timed round on the integrated release.
- Compare:
  - the other lane's verdict: it should claim, or name the rules that passed postings over;
  - `unsent` "queued: claimable" should be about 116, not 204, on the same queue.
