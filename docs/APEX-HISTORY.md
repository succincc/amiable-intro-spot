# Operation Apex: history reconciliation and independent QA

Written 1 Dec 2026 by the Apex QA agent (branch `apx/qa`, from main `8c1c978`). Sources: every
`docs/completion/*.md` tracker, `docs/*.md`, the git log of main, the coordinator registry
(`docs/OVERDRIVE-REGISTRY.md`), `docs/APEX-INVENTORY.md` and `docs/FINAL-ACTIVATION-REPORT.md`,
and the code itself where a claim could be checked against it. Nothing was dispatched and nothing
was read from production.

States: **built** · **tested** (isolated: local or CI, never production) · **on main** ·
**published** (live through Lovable) · **proven** (production evidence with a run id) ·
**blocked** (outside party) · **awaiting owner**. Synthetic is never production.

Scope note, said plainly: the inventory (APEX-INVENTORY.md, 96 open items) already reconciled the
trackers row by row. This file does not repeat its 96 rows. It (1) maps each historical operation
to its trackers and its state on main, (2) gives Overdrive's 27 workstreams one status each,
(3) adds what QA found that the inventory and the trackers did not say: forgotten requirements,
disconnected components, inaccurate completion claims and regressions, checked against the code,
(4) audits the 40 skipped tests and modules with no test, and (5) lists defects QA reproduced with
held-out cases. Per-row status inside each tracker stays in that tracker.

---

## 1. Operations, their trackers and where they stand

| Operation | Trackers / documents | Reached main | State (with inventory ids for what is open) |
|---|---|---|---|
| Earlier workstreams (ov/, ef/, fx/, uni) | ans, ans2, comms, disc, disc2, div, eng, sec, fx-assess, uni | yes (all trackers are on main) | Mostly tested-isolated; production-measured rows exist in eng.md (8), disc.md (2), disc2.md (2), div.md (2). Open: F5/I31 (extension loop, now closed by code, see 3.3), D11 (switches off by the person's choice) |
| Maximum Performance (29-30 Nov) | mx-answers, mx-assess, mx-catalog, mx-disco, mx-outcome, mx-post, mx-provision, mx-speed, mx-systems; LOVABLE-MAX.md | yes | Assessment lane built, off (A19); catalogue growth (C4, see 3.4: the "off by default" claim is wrong); outcome analytics report-only; B9 (model answers not checked for unsupported terms) **not started** |
| Stress Test (30 Nov) | st-activate, st-bench, st-catalog, st-mock, st-resume; LOVABLE-STRESS.md | yes | Synthetic benchmarks and mock journey (tested-synthetic only); CMS 403 (J10); mode C/D (E5, E6) |
| Recruiter Advantage | st-resume, fc-resume2, fc-resume3 | yes (final release cc81c03) | In-house-first default on, comparison PASS on fictional pages (slot 5, 46593402455); real-application effect **not measured** (E1); DOCX wired (E2); resume_submissions (E3) applied per 905411f, first real row not yet seen |
| Limitless Coverage | fc-monitor, fc-universal, fc-scale, docs/SCALE.md | yes | Monitor and root-cause layers tested-isolated; NJ monitor run in production (resolve 46675280583: 6,042 sites, 230 handed on); scale switches built, off (G9); WS15 opportunity expansion not started (C6) |
| Absolute Autonomy | fc-answers, fc-prose, fc-mail, fc-int2, fc-setup2, fc-mock2; RELEASES.md | yes (release D, 4f34a87) | Answer intelligence and Resolve All proven in code and in the backlog audit; 0 releases by engine answers so far (Final Activation 3.3). **Slot (b) of fc-int2 (fallbackaudit.mjs) was never run** (see 3.1) |
| NJ Dominance | fc-njsrc, fc-njsrc2, fc-cov, fc-catconv | yes | Cold catalogue published (catalogue-cold-east-20261201, merge off, restore 58/58); natcat read it in production (46674976254: NJ 232,930 -> 350,167); yield low (catalogue 11 eligible per 1,000 added). Owner decisions I17-I24 |
| Database Efficiency (WS4) | fc-dbeff | yes (release E fa04cbe) | **proven** live (measure 46592079484, apply 46592881316): sign-ins 1 per round; batched ranks after migration; heavy measure read still open (G11) |
| Production Resilience (WS5) | fc-resilience, CI-AUDIT.md, DR.md, RESILIENCE.md | yes (final release) | Breaker opened as designed once (canary 46622715523) but crashed (A4); fix 71f423b has held since (Apex inventory note). DR: no copy of rows outside Supabase (G13). RESILIENCE.md still stale on reconcile/catch-up (D3/D4) |
| Overdrive (27 workstreams) | OVERDRIVE-REGISTRY.md and the fc-* trackers of 1-2 Dec | yes (final release cc81c03, then 905411f and later) | Section 2 |
| Final Activation | FINAL-ACTIVATION-REPORT.md | yes (8c1c978) | Live build proven (verify 46692452587); 0 of 21 sent today; migration 18 published; mailbox reconcile `--apply` not run; 3 of 7 held jobs run by hand (see 3.4 on what "restored" means) |

## 2. Overdrive's 27 workstreams, one status each

| # | Workstream | Status | Evidence | Open (inventory id) |
|---|---|---|---|---|
| 1 | Reconcile all operations | on main | APEX-INVENTORY.md (ea8c572); this file | - |
| 2 | Throughput recovery (releases B, C) | on main, published; **throughput not recovered** | a19985c, 4527777; every round since B sends 0 (A1) | A1, B1 |
| 3 | Absolute Autonomy completion, 214 audit, 641/660 investigation | on main (release D) | fc-int2.md; slot 7 audit 46611453061 | fallback slot (b) never run (3.1) |
| 4 | Database efficiency | proven | registry 2:00 AM checkpoint | G10 (answered: batch on), G11 |
| 5 | Production resilience | on main; breaker proven open once; crash fixed and held | 71f423b; inventory note | G1-G3, G13 |
| 6 | Elite resume intelligence | on main; comparison passed (fictional) | 46593402455 | E1 effect unmeasured |
| 7 | Coverage + NJ dominance | on main; proven at low yield | 46674976254, 46675280583 | C1-C16 |
| 8 | Platform expansion (ADP, Paylocity, UKG, iCIMS) | partial: Paylocity fix on main; ADP myjobs on main (adp.yml runs from watch.yml every 4 h, saves by default); UKG built, off; iCIMS blocked | fc-platx.md, fc-thru3.md | A13-A15, C7, I9 |
| 9 | Email intelligence | on main; reconcile `--apply` never run | slot 1 46587915681 (report only) | D2 (coordinator slot, owner-approved) |
| 10 | Recruiter visibility | built, off | fc-mail2.md row 10 | I2 |
| 11 | Certification, release management, Workday regression | on main | certify.mjs, CERTIFY.md; A2 fix 2b6bdb0 | I8 |
| 12 | Production endurance | measured | rounds in FINAL-ACTIVATION-REPORT.md 3.1 | A1 |
| 13 | Continuous improvement engine | **not started** as a workstream (improve.mjs predates Overdrive: 28 Nov, run by stuck.yml) | registry row 13; no hand-back | E7 |
| 14 | Conversion intelligence | **not started** as a workstream (convert.mjs exists from 1 Dec, used by natcat/audit reports) | registry row 14 | E7 |
| 15 | Opportunity expansion | not started | fc-cov.md row X | C6 |
| 16 | Maintenance + diagnostics registry | on main, report-only; summary not saved (`MAINT_SAVE` 0) | maintreg.mjs; summary.yml | G8 |
| 17 | Recruitment lifecycle | partial on main (mailstage, booklinks, assess) | fc-mail2.md; booklinks.yml is **hand-dispatch only** | D7, D8 |
| 18 | Infrastructure portability | design only | PORTABILITY.md | G14 |
| 19 | Release registry + Lovable prompts | on main | RELEASES.md, release.mjs, LOVABLE-OVERDRIVE.md | - |
| 20 | Backup + disaster recovery | tested (schema rebuild 2.3 s, sample restore); no off-site copy of rows | DR.md | G13 |
| 21 | Security + privacy review | on main (S1-S4, S10, S6); S5 blocked | fc-sech.md; 4ded796 | F1, F2; QA-D3 (3.6); P1 in APEX-EQUALITY-AUDIT.md |
| 22 | Owner dashboard metrics | Companies panel on main; extended metrics not started | fc-dbeff.md row 12 | G12 |
| 23 | CI/CD reliability audit | on main | CI-AUDIT.md | G3-G6 |
| 24 | Queue watchdog | on main, report-only; save off | watchdog.mjs; `WATCHDOG_SAVE` 0 | G8, H6; **"claimable 204" disagreement (3.5)** |
| 25 | Integration certification process | on main | certify.mjs, wfcheck.mjs | 17 of the 40 env-gated tests are not in it (section 4) |
| 26 | New-user readiness | tested (mock2 85/85, engine 10/10); UI on main | registry release H | F6, H8 |
| 27 | Telemetry + daily reporting | on main, report-only | fc-ops.md; summary.yml | D12 |

## 3. What QA found beyond the inventory

### 3.1 Forgotten requirements (built or promised, never carried out)

| # | Item | Evidence | Owner area | Next step |
|---|---|---|---|---|
| F-1 | fc-int2 row 3.4, "Slot (b): old professional-response fallback in SENT applications": `fallbackaudit.mjs` was prepared (e7b187d) and is referenced only in RELEASES.md; no workflow runs it and the registry records no slot (b) run. Its own finding: the fallback (ats.mjs composeAnswer) is still the live path whenever the free models refuse | `grep fallbackaudit .github/workflows` -> nothing | ANS | A coordinator read slot (public run logs, counts only) or wire it into audit.yml report mode; ties to B9 |
| F-2 | `resolveall.mjs` exports `releasableNow` and `unlockTable`; nothing calls either (not even unit.mjs) | grep: definition only | ANS | Remove, or use releasableNow in answerback.mjs where the release decision is made, so the "back in the queue" rule has one implementation |
| F-3 | Auto-resume after a person clears a check (`humangate.mjs checkCleared`) is built and called by nothing (A6 says "NOT wired"; confirmed: no caller in apply.mjs or extension/) | grep | ATS | As A6 |
| F-4 | `assesslane.e2e.mjs` (the assessment lane's database side over PostgREST) is run by no workflow | grep over .github and loadtest | ATS/QA | Add a step to e2e.yml (it skips itself without E2E_REST_URL) |
| F-5 | `booklinks.yml` (interview booking) and `answers.yml`, `stuck.yml`, `verify.yml`, `tenancy.yml`, `crumbs.yml`, `setting.yml`, `block.yml`, `cleanup.yml`, `holdfail.yml`, `natcold.yml`, `rebuild.yml`, `seal.yml`, `titles.yml`, `storagebench.yml`, `localai.yml`, `deps.yml`, `assess.yml` are hand-dispatch only (no cron, not in watch.yml's list, no workflow_run) | `.github/workflows` scan | coordinator | Expected for reports and owner tools; confirm booklinks and holdfail ("run a day after release") are meant to stay manual |

### 3.2 Disconnected components (exported but never called; switches never read or never passed)

- **`VCODE_STRICT` cannot be switched on by a repository variable.** apply.mjs (~6316, ~6365) reads
  `process.env.VCODE_STRICT === "1"`, but no workflow passes it (grep over `.github/workflows`: no
  hit). Owner decision I1 therefore needs an apply.yml env line as well as the variable. Area: ATS
  (apply.yml) with REC (mail).
- `SYSTEM_WALLS`, `FIT_RANK_BATCH`, `RESUME_INHOUSE_FIRST`, `PREMIUM_RESUMES`, `ADP_MYJOBS_SAVE`
  are also never passed by a workflow: each runs on its code default (off, 50, on, off, on). That
  matches the decisions recorded (APEX-DECISIONS.md), but none of them can be changed by a
  repository variable alone.
- Every env name a workflow sets is read somewhere (code or the workflow's own shell): none dead.
- Exported, used nowhere, not even inside their own file (13): `benchforms.unseenWrong`,
  `boardroute.DIRECT_VIAS`, `employerintel.LAYERS`, `growth.CODEC_RATIO`, `monitor.pickForBrowser`
  (a back-compatible alias), `natcat.WEIGHED`, `outbound.typedIn`, `prose.__compose`,
  `resolveall.releasableNow`, `resolveall.unlockTable`, `signinretry.SIGNIN_WAITS`,
  `standing.standingDemand`, `sysread.answerText`. A further 317 exports are used only inside their
  own module (harmless; listed by the QA scan, not reproduced).
- Root modules imported by nothing and run by no workflow: `archivebench.mjs` (a documented
  by-hand benchmark, STORAGE.md), `fallbackaudit.mjs` (F-1), `assesslane.e2e.mjs` (F-4).
- **Dead code in the extension:** `extension/background.js` `loop()` and `applyToJob()` remain, but
  `running` is never set true and nothing calls `loop()`. The extension does not apply on its own
  (closes I31; sec.md row 6 is stale). Area: ATS (extension/).

### 3.3 Inaccurate or stale completion claims

| Claim | Where | What the evidence shows |
|---|---|---|
| "40 skipped tests ... They run in e2e.yml, which passed" | FINAL-ACTIVATION-REPORT.md section 2 | **17 of the 40 never run in e2e.yml** (section 4): mock-mail (7), assess-permitted (1), journey (6), assessments (3). The other 23 ran and passed in 46672414775 / 46673278506 |
| "Catalogue growth saving: built, saving off by default" | APEX-INVENTORY.md C4; mx-catalog.md row 7; natcat.yml header lines 10-12 | natcat.yml line ~127: `(vars.CATALOGUE_GROWTH \|\| 'on') == 'on'`, so growth **saves by default** (since 30 Nov, per the inline comment). When natcat goes back on watch.yml's clock (every 6 h, max 400) it will write unless `CATALOGUE_GROWTH=off` is set. The coordinator should know this before restoring it |
| "Restored today, measured healthy: sweep, natcat, resolve" | Apex rules | Only sweep is back on the clock. watch.yml line 313 still lists `resolve.yml natcat.yml` in `held_for_db_load` (as FINAL-ACTIVATION-REPORT 7.1 intends: by hand once, back on the clock after a day of measured yield) |
| sec.md row 6 "extension autopilot loop: blocked (owner decision)" | sec.md | Code: the loop cannot start (3.2). COMPLETION.md 1b' is right |
| RESILIENCE.md "reconcile.mjs not built", "Gmail catch-up not built" | RESILIENCE.md | Already flagged by the inventory (D3/D4); verify.yml runs reconcile.mjs and mail.yml runs mailcatchup (grep confirms) |
| fc-int2.md header "Nothing here is live" | fc-int2.md | Merged in release D (already flagged by the inventory) |

### 3.4 Regressions

No regression found in the safeguards QA checked: 200 held-out cases pass on main (section 5).
The one production regression of the period (A4: an uncaught breaker refusal crashing a lane) has
a fix on main that has held in every lane since (inventory note). The cap-at-submit scenario's
earlier failure was a test-setup race, and it passed 15/15 on `ec76aac` (46673278506).

### 3.5 "queued: claimable 204" while lanes find nothing waiting (top internal defect): QA's reading of the code

Not proven (production data needed); three concrete mismatches between what the watchdog counts as
claimable (`claimtrace.mjs claimVerdict`, used by `watchdog.mjs postingClass`) and what a lane can
actually claim (apply.mjs ~17500-17670):

1. **The lane reads a window, not the queue.** Each tier reads `limit=30` rows (40 x shards) of its
   portal, newest first, then skips rows in-process (employer resting, sign-in rest, own-site hold
   by `trialScope`, held systems, busy/claiming/stalled employers, per-employer daily limit, same
   job in hand). There is no second page: when all 30 rows are skipped the lane claims nothing and
   prints "No queued <lane> jobs left", **the same words as an empty queue**. The watchdog judges
   every row and calls the rest "claimable". With 104 SmartRecruiters postings in the "other"
   lane's window, a handful of resting employers can fill the window.
2. **Rules the lane applies that claimVerdict does not:** `trialScope` treats `ats` values
   `jobposting|unknown|other|custom|site|employer_site` as own-site (held on scheduled rounds), while
   claimVerdict holds only an empty/`none` ats; `BUSY_COMPANIES`/`CLAIMING`/`STALLED_COMPANIES`
   (in-run) and `REHEARSED` have no equivalent.
3. **Different moments.** The watchdog's 204 (11:32 AM verify) is larger than the whole queue later
   reported (168), so part of the gap is time; a single read giving both numbers is needed.

**Corroborated independently by agent ATS** (branch `apx/ats` a2965ab, read-only review by QA): ATS
found the same mechanism in production logs ("54 postings at three resting employers (the newest)
filled the page and 96 others the rules take were never reached", verify 46692452587) and pages
past held rows (`claimpage.mjs`, `CLAIM_PAGES`), with a per-rule count in the lane's last line in
place of "nothing was waiting". QA's mismatch 2 (trialScope vs claimVerdict on `ats` values such as
`jobposting`/`unknown`) is not covered by that change.

Exact read-only production request (for the coordinator): one `verify.yml` run on main with its
watchdog report (read-only, the same as 46692452587; about 5 requests, ~600 rows read, 0 written),
started within 5 minutes after a scheduled apply round, and that round's "other" and "workday"
lane logs. Compare per lane: rows read by the tier, rows skipped by each in-process rule (needs a
counted log line; owner ATS), against the watchdog's claimable-by-lane. Suggested fix for ATS:
page past skipped rows (keep reading until a claim or the queue's end, bounded) and log "read N,
skipped by rule: {...}" instead of "No queued jobs left" when N > 0.

### 3.6 Defects QA reproduced with held-out cases (not used to build any fix)

All in `loadtest/heldout/defects.mjs` (expected to fail on main; run by nothing in CI):

| Id | Area | Severity | Defect | Reproduction |
|---|---|---|---|---|
| QA-D1 | ANS | **high** (legally significant answer reversed) | A person who said they NEED sponsorship is answered "No" when the question carries the employer's own instruction, e.g. "Answer No if you do not need sponsorship.": `NOT_NEEDING` in screening.mjs matches the instruction and inverts. Live path: apply.mjs ~1311 -> options.mjs `sponsorshipNowOrLater` -> screening.mjs `sponsorshipAnswer` | 3 questions, `{needs_sponsorship: "Yes"}` -> "No" |
| QA-D2 | ANS | **high** (prior-employment answer) | With the statement "my resume lists every employer" confirmed, "Have you ever worked for X?" is answered "No" whenever the resume spells X differently: IBM / International Business Machines, Facebook / Meta Platforms, PwC / PricewaterhouseCoopers, Wal-Mart / Walmart (factgate.mjs `statementAnswer` -> `resumeNames`). Should go to the person when the match is not exact-and-certain | 4 pairs -> "No" |
| QA-D3 | SEC (with ATS/REC) | medium | Retained evidence (formstate.mjs `keepable`) keeps SSN/DOB values when the label is "Social-Security Number", "ssn_field", "socialSecurityNumber", "dateOfBirth", "S.S.N.", "Birthday", or when the sensitive words come after character 300 of a long label (the label is cut before it is tested); values are never checked (an SSN-shaped answer in free text is kept). The engine never types SSN/DOB, so a value appears only if a portal's autofill or the person put it there | 8 cases. **Re-run on main 58e7cf5 (SEC fix): 7 of 8 now pass**; still kept: an SSN embedded in a free-text answer ("My SSN is 123-45-6789 ..."), residual, low (the engine never types one). QA's further held-out probes on 58e7cf5 (SS#, Soc. Sec. No., D.O.B., Date-of-Birth, Taxpayer ID, bare 9-digit and spaced SSN values, a card number) are all dropped |
| QA-D4 | ATS | medium (defence in depth: duplicates, STOP, cap) | `advanceStep` presses any NEXT_SELECTORS match unless `finalWords()` says it sends; `finalWords` is anchored to exact phrases, so "Submit ›", "Submit →", "Submit.", "Submit and Continue", "Continue and Submit", "Review and Submit", "Agree and Submit" would be pressed as a step, outside the Submit gate (no begin_submit, no press mark, no STOP/cap check). Exposure is limited to buttons that also match NEXT_SELECTORS (Workday footer ids; any text containing Continue/Next) | 7 wordings |
| QA-D5 | ATS | low (defence in depth) | Where no press mark exists, `pressEvidence` does not read employer confirmation words ("Application submitted successfully", "Thank you for applying", "Your application has been received") as a press, so `mayOfferAgain` allows such a row back | 3 notes |

## 4. The 40 env-gated vitest tests: do they run in e2e.yml?

Read from the job logs of e2e 46672414775 (job 142730958033) and 46673278506 (job 142734085179),
both on `ec76aac`, both success.

| File | Tests | Gate | Run by | In 46672414775 | In 46673278506 |
|---|---|---|---|---|---|
| mail-pipeline.e2e.test.ts | 7 | E2E_REST_URL | loadtest/e2e/run.mjs, noextension.mjs, scenarios.mjs | 7 passed (30 people) | 7 passed; again in ai-quota and noextension |
| comms.e2e.test.ts | 8 | E2E_REST_URL | run.mjs, comms.mjs | 8 passed (30 people) | 8 passed |
| lifecycle.e2e.test.ts | 7 | E2E_REST_URL + secret + E2E_PHASE | noextension.mjs (phases start 3 + after 4) | 3 + 4 passed | 3 + 4 passed |
| seal-rotation.e2e.test.ts | 1 | E2E_REST_URL | scenarios.mjs key-rotation only | **not run** (no scenarios in this run) | key-rotation pass (8 checks) |
| mock-mail.e2e.test.ts | 7 | E2E_MOCK=1 | loadtest/e2e/mock.mjs only | **not run** | **not run** |
| assess-permitted.e2e.test.ts | 1 | E2E_MOCK2=1 | loadtest/e2e/mock2.mjs only | **not run** | **not run** |
| journey.e2e.test.ts | 6 | E2E_REST_URL + E2E_DB + secret | **nothing** (no driver, no workflow) | **not run** | **not run** |
| assessments.e2e.test.ts | 3 | E2E_REST_URL + E2E_DB + secret | **nothing** | **not run** | **not run** |

Result: 23 of 40 ran and passed in the certification runs; **17 of 40 (4 files) are run by no
workflow**. mock.mjs and mock2.mjs were run by hand on branches earlier (registry: mock2 85/85), but
they are not part of certification. Continuation (owner: QA/coordinator; e2e.yml is shared): add
one e2e.yml step that runs journey and assessments against the stack `run.mjs` already builds
(both skip themselves without the variables), and one optional step for mock.mjs/mock2.mjs; then
cite the vitest counts per file in the certification line.

### Modules with no test that names them

Root modules no unit block, selftest, loadtest driver or vitest file mentions by file name (they
may be exercised indirectly through apply.mjs): `agentforms.mjs`, `compactcheck.mjs`,
`countries.mjs`, `extension-zip.mjs`, `fallbackaudit.mjs`, `humancheck.mjs`, `icims.mjs`,
`oracle.mjs`, `outboundreport.mjs`, `ownkey.mjs`, `panelcheck.mjs`, `resumeread.mjs`, `setting.mjs`,
`suggest-titles.mjs`, `tenancy.mjs`, `titles.mjs`, **`uncertain.mjs`** (unconfirmed sends and
receipts: safety-relevant), `assesslane.e2e.mjs`.

Panel server modules with no test file of their own and no test that names them:
`assessfill.server.ts`, `ats-detect.server.ts`, `ats-probe.server.ts`, `geo.server.ts`,
`workday.server.ts`, `aikey.functions.ts`, `calling.functions.ts`, `companies.functions.ts`,
`employer-addresses.functions.ts`, `lifecycle-stage.functions.ts`, `resumesent.functions.ts`,
`setup.functions.ts`, `workauth.functions.ts` (**workauth**: U.S. work authorisation answers,
legally significant).

## 5. Held-out tests run

- `node loadtest/heldout/heldout.mjs`: **200 passed, 0 failed** on main 8c1c978 (Node 22, local):
  sponsorship never inferred (36 unsaid cases x 2 functions), other-country questions never
  answered from U.S. facts (10), compound questions never Yes with a part unsaid (5), adverse
  statements never typed as Yes (8), prior employment not answered without the statement or a
  company (3), person-only topics (6), press evidence and never-offered-again for every press
  marker and every note the engine writes after a press (40+), STOP/cap/unreadable at the gate
  (30+), evidence secret labels and caps (5 groups).
- `node loadtest/heldout/defects.mjs`: **25 of 25 cases reproduce** QA-D1..D5 (expected; exit 1).
- heldout.mjs is run by one appended unit.mjs block (so checks.yml guards it from now on); defects.mjs is run by nothing in CI.

## 6. Owner identity

See `docs/APEX-EQUALITY-AUDIT.md` (owner requirement "universal performance equality"): 5
capability differences for PERF (E1 cap default 50, E2 middle band sent for the owner only, E3 the
owner always first in every round, E4 the reader trial owner-only, E5 the owner's hand runs not
held to autopilot), 2 privacy findings (P1 `x-act-as` lets the owner's own login read any member's
rows; P2 archive owner-only), the admin-only list, and a twins test design.

## 7. Read-only audit of the other Apex branches (final pass, 18:10 UTC)

`git fetch` + `git diff 8c1c978...origin/apx/<x>`; each branch tree extracted to scratch and the
held-out files run in it. **The 200 held-out safeguard cases pass on every branch** (ans 1bab06b,
ats 302873e, cov d79545d, rec d8bb949, perf 34cb9ab, sec 193b85b, ux b70d26d). No secret value
appears in any diff.

### QA defects, per owning branch

| Defect | Branch | Result with QA's cases | QA's further held-out probes of the fix |
|---|---|---|---|
| QA-D1 sponsorship instruction inverted | apx/ans 1bab06b | **PASS** 3/3 | 7 more phrasings: all right (instructions no longer invert; genuine "without sponsorship" still inverts; "No" on file kept) |
| QA-D2 prior employment "No" by spelling | apx/ans 1bab06b | **PASS** 4/4 | Alphabet/Google, EY, 3M/Minnesota Mining, BofA: go to the person; a resume naming another employer only still answers "No" (feature kept) |
| QA-D3 evidence keeps secrets | main 58e7cf5 (SEC fix) | **7/8 PASS** | Still kept: an SSN inside a free-text answer ("My SSN is 123-45-6789 ..."). Residual, low. SS#, Soc. Sec. No., D.O.B., Taxpayer ID, bare/spaced 9-digit values, card numbers: all dropped |
| QA-D4 final button pressed as a step | apx/ats 302873e | **PASS** 7/7 | Next / Continue / Save and Continue / Review still steps. Any button containing "submit" is now gated ("Submit later", "Submit & Next"): safe; a form whose step button says "Submit and Continue" now stops at that step (possible throughput cost on such portals) |
| QA-D5 confirmation words not press evidence | apx/ats 302873e | **PASS** 3/3 | Not covered: "Thanks for applying!" and "We have received your application" (still not press evidence). Residual, low (only where no press mark exists) |

### Risky changes for the coordinator

| Branch | Risk | Level |
|---|---|---|
| apx/perf 34cb9ab | Migration `20261206140000_daily_cap_optional.sql`: `daily_cap` default dropped; **rows at 50 set to NULL; NULL = no personal daily limit**, only a 600-presses-an-hour runaway circuit in begin_submit; `claim_next_job` with a NULL cap also has no daily stop. The Apex rules list "the 300/day cap" as a safeguard to preserve; PERF cites an owner amendment ("cap optional"). The coordinator must confirm the owner really removed the 300/day ceiling for everyone without a number, and that changing stored 50s is approved (APEX-DECISIONS.md X3). Also: apply.mjs's fallback path now passes `Infinity` to `fallbackVerdict`, which answers "unknown" (held) for a non-finite cap: on a database without begin_submit a NULL-cap person is never sent. Safe, but the e2e run without migrations should show it. begin_submit was otherwise copied from the latest definition (QA diffed it) | **high** (safeguard semantics) |
| apx/perf | `peek.mjs` ends a lane before the browser install when nothing is claimable. Put-backs are not lane-scoped and the leading lane always runs, so nothing parked is stranded; a full page reads "unsure" | low |
| apx/ats 302873e | `framegone.mjs`: "target closed" before a press requeues once (attempt spent). A STOPped or killed run's browser throws the same words; the press mark decides, so it is not a duplicate risk. Re-run the killed-mid-submit, signal-at-submit and stop-at-submit scenarios on the integrated build. Claim paging (`CLAIM_PAGES`) | medium (scenario re-run) |
| apx/ux b70d26d | New last-moment gate in apply.mjs (`remoteonly.mjs`): a person's "remote only" now enforced; not-remote postings skipped, unknown parked for the person. If the choice cannot be read twice (not a missing column), **the whole round exits without applying** (fail closed). Reads `search_config?id=eq.1` as the rest of apply.mjs does. Changes which postings are applied for remote-only people (their own stated preference: correct, but it moves counts) | medium |
| apx/sec 193b85b | Access requests: per-address limit plus a reference the owner checks with the person. This is not the e-mail verification the owner asked for (still blocked by Lovable Cloud); the owner should accept it as the interim. `permissions: contents: read` on 12 workflows: no token write found in any. Migration `20261206150000_access_gate.sql` follows the Cloud rules (no auth.users, grants before RLS, nothing to anon/authenticated) | low |
| apx/rec d8bb949 | mail.yml's one writing mode (`mailreconcile --apply`, main + confirm only, then the read-back): owner-approved. The unit check "never --apply" was replaced by a stricter one | low |
| apx/ans 1bab06b | Stop notes now keep each item whole (no 300-character cut). Employer question text in a note is read by `pressEvidence`/`PRE_PRESS` regexes (unchanged, existed before at 300): longer notes give it more employer words to match. Direction is safe (more "pressed"), but watch for parked postings never offered again because a question's own words say "submitted" | low |
| apx/cov d79545d | Monitor cache falls back to shard 0's; stable failures back off; new boards read back 30 days (more rows written; freshness at claim unchanged) | low |

Tests changed (not weakened): ats widened 3 source-shape regexes with optional groups for its new
code; perf's fair-share expectation follows its cap change; rec replaced "never --apply" with a
stricter rule; ans replaced one note-format regex; ux passes a fixed time to one test and adds
assertions. No test was skipped or deleted outright.
