# Master requirements audit (Operation Breakthrough, 1 Dec 2026)

The authoritative input for the independent Codex audit. Written by agent REQ on branch `brk/req`
from main `8be7ddd`. Nothing was dispatched against production and nothing was read from it; every
production number below is quoted from a recorded run, with its run id.

## 1. How to read this

**Sources.** docs/APEX-HISTORY.md (operations and Overdrive's 27 workstreams), docs/APEX-FINAL-REPORT.md
(inventory statuses A-H, section 15 defects), docs/APEX-INVENTORY.md (96 open items, ids A1..H8, I1..I34,
J1..J15), docs/APEX-DECISIONS.md, docs/APEX-EQUALITY-AUDIT.md, docs/COMPETITIVE-MATRIX.md,
docs/FINAL-ACTIVATION-REPORT.md, docs/completion/*.md (57 trackers), docs/COMPLETION.md, AGENTS.md, and
the code on `8be7ddd`.

**The ten classification labels (the owner's), and the short code used in the last column:**

| Code | Label | Meaning here |
|---|---|---|
| PROVEN | Fully implemented and production proven | A production run id shows the behaviour itself, not just the job running |
| UNPROVEN | Implemented but not production proven | Wired into its production caller and tested in isolation; no production run shows the behaviour yet |
| DISCONNECTED | Implemented but disconnected | Code exists; no production caller, workflow or UI reaches it |
| DISABLED | Implemented but disabled | Wired, behind a switch that is off (the switch and its default are named) |
| PARTIAL | Partially implemented | Part of the request works; the missing part is named |
| INCORRECT | Incorrectly implemented | Does something other than the request (a defect is named) |
| MISSING | Missing | Not built |
| REGRESSED | Regressed | Worked, and no longer does |
| EXT | Externally blocked | An outside party refuses or does not offer it |
| OWNER | Awaiting genuine owner authorization | Only the owner can decide; engineering is ready or deliberately stopped |

**"Connected" column.** `V:` means REQ traced the caller by grep on `8be7ddd` today (import or workflow
line named). `T:` means taken from the tracker or report named, not re-traced. About 45 rows are `V`.
A row is never marked PROVEN or UNPROVEN because a function exists: UNPROVEN requires a traced
production caller.

**Deployment words.** *main* = on `8be7ddd`; *live* = panel release 2026-12-01-2630c383c903 or later
published by Lovable, engine running from main; *branch* = on an agent branch only.

**Counts by classification (167 rows in section 2; a requirement that appears under two operations is
counted in each):** PARTIAL 39 · UNPROVEN 37 · MISSING 23 · PROVEN 20 · OWNER 12 · DISABLED 12 ·
INCORRECT 9 · EXT 8 · DISCONNECTED 6 · REGRESSED 1.

**Sections:** 1 how to read · 2 matrix · 3 hidden gaps · 4 remediation queue · 5 owner decisions ·
6 scorecard (18 categories) · 7 built but under-used · 8 intervention taxonomy. A CRITICAL security
finding found during Breakthrough (the outreach route) is described in section 6.

**Standing facts as of this writing (1 Dec, ~3:30 PM ET):**

- Lovable published 16 interface changes and migrations 19 (`daily_cap_optional`) and 20 (`access_gate`)
  (commit 5869497). Migration `20261201150000_urgent_notices_live` remains unapplied, as instructed.
- **0 applications sent on 1 Dec.**
- The lane-paging fix is proven in production as a mechanism: apply 46729012098, the "other" lane tried
  24 postings (before the fix it reported "nothing was waiting"). It sent 0: 7 SmartRecruiters (DataDome
  human check), 7 UKG (signed-in only), 6 iCIMS (invisible check), 2 Paylocity ("how did you hear"
  rejected), 2 Pinpoint (self-ID dropdowns not operated). The Paylocity and Pinpoint stops are **internal defects**
  being fixed by agent THRU on `brk/thru`; the other 20 are external or owner-gated.
- Submission evidence is proven in production: 2 `application_evidence` rows kept.
- Mailbox reconciliation `--apply` ran once (mail 46723334373): 15 writes answered (13 "rejection
  moved", 2 "rejection filed"); the report after it still planned 2 writes, so the read-back said NOT
  DONE (section 3.9; fix on this branch).

## 2. Traceability matrix

Columns: **Requested** · **Implemented (files / functions)** · **Connected (caller)** · **Migrations /
flags** · **Tests** · **Deployed** · **Production evidence** · **Defects / limits** · **Satisfies?** ·
**Class**.

### 2.1 Original requirements (AGENTS.md, COMPLETION.md, early trackers ans, comms, disc, div, eng, sec)

| # | Requested | Implemented | Connected | Migrations / flags | Tests | Deployed | Production evidence | Defects / limits | Satisfies? | Class |
|---|---|---|---|---|---|---|---|---|---|---|
| O1 | Apply unattended on employer sites for each approved person | apply.mjs (lanes), forusers.mjs (per person), lanes.mjs | V: apply.yml cron -> forusers.mjs apply.mjs | `RESPECT_AUTOPILOT`, `MAX_JOBS`, `RUN_BUDGET_MIN` | selftest.mjs, e2e run.mjs | live | 42 sent, 33 employer-confirmed in 7 days (verify 46663994183); **0 sent 1 Dec** (apply 46729012098: 24 tried) | Throughput collapsed since release B; see A1, T1-T4 | partly | PARTIAL |
| O2 | Never send the same application twice; never resend an uncertain one | submitgate.mjs, `begin_submit`, `send_hold` | V: apply.mjs and agent.mjs import submitgate.mjs | begin_submit migrations | unit, scenarios stop/cap/uncertain/killed-at-submit (15/15, e2e 46673278506), heldout 200/200 | live | watchdog class "held: Submit was or may have been pressed 32", none resent (verify 46692452587) | none known | yes | PROVEN |
| O3 | STOP (autopilot off) honoured at once | apply.mjs autopilot read; begin_submit | T: eng.md; scenario start-stop, stop-at-submit | `RESPECT_AUTOPILOT` true on schedule (V: apply.yml 341, 564) | scenarios | live | Member 2's autopilot off: 3,560 eligible never claimed (registry slot 4) | E5: a hand run for the owner sends whatever the owner's autopilot says | yes | PROVEN |
| O4 | Daily cap per person | begin_submit / send_hold / claim SQL; apply.mjs | T: apx-perf.md | migration 19 `daily_cap_optional` (live) | loadtest/dailycap.sh, cap-at-submit scenario | live | Cap never reached in production (0-42 sends) | Owner's own cap stays 300 until the owner chooses otherwise | yes | UNPROVEN |
| O5 | Geography and preferences kept (radius, state, remote only, types) | apply.mjs distance gates; remoteonly.mjs | V: apply.mjs references remoteonly.mjs | none | unit | live | "no distance" 13 unmeasured (verify 46692452587); remote-only: neither person has it chosen | Remote-only gate ends the round if the choice cannot be read twice (fail closed) | yes | UNPROVEN |
| O6 | Per-person isolation (RLS) | supabase policies, `app_uid()`, scope.server.ts OWN_TABLES | T: fc-sech.md, apx-sec.md | baseline + migrations | scope.test.ts, loadtest dbsec, tenancy.mjs | live | tenancy.yml is hand-dispatch only; no run id cited today | P1: owner login with `x-act-as` becomes any member | partly | PARTIAL |
| O7 | Never guess legal / sensitive answers; provenance kept | factgate.mjs, screening.mjs, options.mjs, knowledge.mjs | V: apply.mjs imports factgate, screening | none | heldout 200/200 (unit block), answerbench | live | 15 "question the record does not hold" stops on 1 Dec, none guessed | QA-D1, QA-D2 fixed in Apex (tested, not production proven); whether either reached a real application: APEX-FINAL-REPORT 15 | yes | UNPROVEN |
| O8 | SSN and DOB never typed | apply.mjs sensitive-field rules | T: sec.md | none | selftest, heldout | live | none (absence cannot be shown by a run) | QA-D3 residue: an SSN typed in free text would be kept in retained evidence | partly | PARTIAL |
| O9 | Never bypass CAPTCHA / human checks / login walls | humangate.mjs, ruleheld.mjs | V: apply.mjs imports both | `HOLD_SYSTEMS`, `HANDOFF_SYSTEMS` = ashby,bamboohr,jazzhr (V: apply.yml) | selftest, humangatebench | live | 7 SmartRecruiters DataDome and 6 iCIMS invisible checks stopped honestly (apply 46729012098) | Costs throughput by design | yes | PROVEN |
| O10 | Submission verification and receipt matching | reconcile.mjs, uncertain.mjs, mail pipeline | V: verify.yml runs reconcile.mjs, uncertain.mjs | none | mail-pipeline.e2e (7, e2e) | live | 33 employer-confirmed (verify 46663994183) | verify.yml is hand-dispatch only (no cron, not in watch.yml: V) ; uncertain.mjs has no test naming it | partly | PARTIAL |
| O11 | Zero mandatory cost; free AI only | provider pool (Gemini, Groq, OpenRouter free) | V: secrets in workflows | `PREMIUM_RESUMES` unset | n/a | live | B8: free allowance refuses most requests (17 of 21 when spent) | No per-person fair share of the allowance | yes | PROVEN |
| O12 | Public logs carry counts only | quiet.mjs, employer-xxxxx naming | T: sec.md, fc-sech.md | none | unit log checks | live | F7: verify.yml leaked the engine key to branch runs where QUICK_STATE_KEY was unset; fenced in Apex | Medium open: verify.yml gives branch runs the owner's read sign-in | partly | PARTIAL |
| O13 | Assisted mode (extension, "apply yourself") | extension/ 1.4.5, apply-yourself card | T: COMPLETION.md 1b' | none | panel tests | live | hand-offs recorded | Auto-resume after a cleared check not wired (A6); `loop()` dead code | partly | PARTIAL |
| O14 | Up to 30 approved people | forusers.mjs, members, access gate | V: apply.yml -> forusers.mjs | migration 20 `access_gate` (live) | e2e sizes to 30 (46672414775) | live | 2 real people; 30 only synthetic | Works at 30 only in synthetic tests | partly | UNPROVEN |

### 2.2 Maximum Performance (29-30 Nov; mx-* trackers)

| # | Requested | Implemented | Connected | Migrations / flags | Tests | Deployed | Production evidence | Defects / limits | Satisfies? | Class |
|---|---|---|---|---|---|---|---|---|---|---|
| M1 | Assessment lane (permitted tests only) | assessrun.mjs, assessagent.server.ts | V: assess.yml only (hand-dispatch; `ASSESS_LANE` = input) | assessments tables | assesstest.mjs (e2e); assesslane.e2e.mjs run by nothing; assess-permitted.e2e and assessments.e2e never run in CI | main | none | A19: off unless started by hand | partly | DISABLED |
| M2 | Catalogue growth, saving off by default | natcat.mjs, growth.mjs | V: natcat.yml; held in watch.yml `held_for_db_load` | `CATALOGUE_GROWTH` default **on** (V: natcat.yml 127) | loadtest natcat | main | natcat 46674976254 (NJ 232,930 -> 350,167) | Default is on, not off as the tracker said; job held | partly | INCORRECT |
| M3 | Outcome analytics | convert.mjs, cohort reports | V: convert.mjs imported by natcat.mjs only | none | unit | main | none (too few outcomes) | Report only | partly | UNPROVEN |
| M4 | Written answers checked for unsupported terms (B9) | prose.mjs standsUp / writtenSound | T: APEX-FINAL-REPORT B9 | none | unit, prose bench | live | none | fallbackaudit.mjs (old fallback in sent applications) never run (F-1) | partly | UNPROVEN |
| M5 | Speed: empty lanes stop early | peek.mjs | V: apply.yml runs peek.mjs | `PEEK_LANES` var | peekbench (e2e) | live | "19x fewer requests" is isolated only | lanes.mjs gate does not use the peek rule | partly | UNPROVEN |
| M6 | More applicant systems (mx-systems) | per-system code in apply.mjs, ukgflow.mjs, adpmyjobs.mjs | V: apply.mjs imports ukgflow; adp.yml via watch.yml | `UKG_ACCOUNTS` (ukg.yml dry-run only) | selftest fixtures | main | see 2.10 row 8 | A13-A15 | partly | PARTIAL |

### 2.3 Stress Test (30 Nov; st-* trackers)

| # | Requested | Implemented | Connected | Migrations / flags | Tests | Deployed | Production evidence | Defects / limits | Satisfies? | Class |
|---|---|---|---|---|---|---|---|---|---|---|
| S1 | Synthetic benchmark to 30 people | loadtest/e2e/bench.mjs, run.mjs | V: e2e.yml, loadtest.yml | inputs | e2e 46672414775 | main | none (synthetic by definition) | Works only in synthetic tests | yes (as a test) | UNPROVEN |
| S2 | Mock candidate journey | loadtest/e2e/mock.mjs, mock2.mjs | V: **no workflow runs either** | needs local template `cmp_tpl2` | mock2 85/85 by hand | main | none | Not in certification; 8 gated tests depend on them (3.7) | partly | DISCONNECTED |
| S3 | CMS source | natcat sources | T: st-catalog | none | - | main | CMS answers 403 (J10) | - | no | EXT |
| S4 | Resume modes C (ChatGPT sign-in) and D (own key) | resumemode.mjs | V: apply.mjs, pretailor.mjs import it | `PREMIUM_RESUMES` unset; set by no workflow (V) | unit | main | none | Mode C needs a partner trial (I30) | no | OWNER |

### 2.4 Recruiter Advantage (st-resume, fc-resume2, fc-resume3)

| # | Requested | Implemented | Connected | Migrations / flags | Tests | Deployed | Production evidence | Defects / limits | Satisfies? | Class |
|---|---|---|---|---|---|---|---|---|---|---|
| R1 | In-house-first tailoring | resumecraft, resumemode.mjs | V: apply.mjs | `RESUME_INHOUSE_FIRST` default on, passed by no workflow | resumecompare; slot 5 46593402455 (fictional pages) | live | Effect on real applications not measured (E1) | - | partly | UNPROVEN |
| R2 | DOCX | resume docx path | T: fc-resume3 | none | unit | live | none cited | - | yes | UNPROVEN |
| R3 | Exact resume version recorded per application | `resume_submissions`, resumesent.functions.ts | T: APEX-FINAL-REPORT E3 | `RESUME_SUBMISSIONS` feature-detect | panel tests | live | First real row not cited by a run id | resumesent.functions.ts has no test of its own | partly | UNPROVEN |
| R4 | Resume parser accuracy | resumeread.mjs | T: apx-rec | none | held-out 9/9 | live | none | resumeread.mjs named by no test file | yes | UNPROVEN |
| R5 | Resume A/B per person | - | - | - | - | - | none | Too few outcomes per person | no | MISSING |

### 2.5 Limitless Coverage (fc-monitor, fc-universal, fc-scale)

| # | Requested | Implemented | Connected | Migrations / flags | Tests | Deployed | Production evidence | Defects / limits | Satisfies? | Class |
|---|---|---|---|---|---|---|---|---|---|---|
| L1 | Employer monitor and root cause | monitor.mjs, rootcause.mjs, resolve.mjs, careersprobe.mjs | V: resolve.yml (cron lines exist; **held** in watch.yml `held_for_db_load`) | `SCALE_SHARDS` | loadtest discover | main | resolve 46675280583: 6,042 sites, 230 handed on; 51 employers / 25,817 openings verified | Held for a day of yield measurement | partly | DISABLED |
| L2 | Universal reader for unknown forms | agent.mjs, trialpool.mjs | V: apply.yml passes `AGENT_TRIAL_PEOPLE`, `AGENT_FALLBACK` | E4: owner-only unless "everyone" | agentbench | main | trial counts only | Owner-only by default | partly | PARTIAL |
| L3 | Scale switches | fairshare.mjs, backpressure, capacity | V: forusers.mjs imports fairshare | `FORUSERS_FAIR`, `FORUSERS_CAPACITY`, `FORUSERS_BACKPRESSURE` vars unset | scale.mjs, fair-share scenario | main | none | G9: dynamic runaway bound not built | partly | DISABLED |
| L4 | Opportunity expansion (WS15 / C6) | - | - | - | - | - | none | Not started | no | MISSING |

### 2.6 Absolute Autonomy (fc-answers, fc-prose, fc-mail, fc-int2, fc-setup2, fc-mock2)

| # | Requested | Implemented | Connected | Migrations / flags | Tests | Deployed | Production evidence | Defects / limits | Satisfies? | Class |
|---|---|---|---|---|---|---|---|---|---|---|
| AA1 | Answer intelligence: one-time answers reused | answerback.mjs, resolveall.mjs, knowledge.mjs | V: apply.mjs imports answerback, resolveall; answers.yml, audit.yml | resolve_passes | answerbench 159 held-out: 14 (1 wrong) -> 34 (0 wrong), synthetic | live | 0 postings released by engine answers (Final Activation 3.3) | Needs the owner's 11 one-time answers (B1) | partly | OWNER |
| AA2 | Resolve All | resolveall.mjs, panel | V as AA1 | - | panel tests | live | resolve pass restored | `releasableNow`, `unlockTable` exported, never called (V) | partly | UNPROVEN |
| AA3 | Old fallback audit in sent applications (slot b) | fallbackaudit.mjs | V: **no importer, no workflow** | - | none | main | none | Never run | no | DISCONNECTED |
| AA4 | Questions stored whole | apply.mjs label handling, stopwords.mjs | V: apply.mjs imports stopwords | - | stopbench | live | none | Old rows clear on the next visit | yes | UNPROVEN |
| AA5 | Parked with no question (B6) | - | - | - | - | - | 3 rows | Needs production split (slot P3) | no | MISSING |
| AA6 | New-user setup without the extension | setup.functions.ts, lifecycle | T: fc-setup2 | - | lifecycle.e2e (7, e2e), noextension.mjs | live | none with a real new member | setup.functions.ts has no own test | partly | UNPROVEN |

### 2.7 NJ Dominance (fc-njsrc, fc-njsrc2, fc-cov, fc-catconv)

| # | Requested | Implemented | Connected | Migrations / flags | Tests | Deployed | Production evidence | Defects / limits | Satisfies? | Class |
|---|---|---|---|---|---|---|---|---|---|---|
| N1 | NJ employer catalogue (target 1M records) | natcat.mjs, natcold | V: natcat.yml (held), natcold.yml (hand only) | `CATALOGUE_RELEASE`, merge off | restore 58/58 | main | 46674976254: NJ 350,167; yield 11 eligible per 1,000 added | 1M unreachable without paid data (I18) | partly | PARTIAL |
| N2 | NJ-first allocation | discover allocation | T: C11 | - | - | main | 94 of 143 added were NJ | - | yes | PROVEN |
| N3 | Website merges | merge code | T: C3 | merge off (owner: 11.3% false) | - | main | n/a | - | n/a | DISABLED |
| N4 | SEC source | natcat sources | T: C14 | needs a contact header | - | main | 403 | Contact address is the owner's (I17) | no | OWNER |
| N5 | NJ employers with no website (C10) | - | - | - | - | - | none | Open | no | MISSING |
| N6 | Newly verified boards read at once | quick.mjs back-read | V: quick.yml cron | `QUICK_BACKFILL_*` (code defaults; no workflow sets them) | discobench | main | Slot P1 not yet run | - | partly | UNPROVEN |

### 2.8 Database Efficiency (fc-dbeff)

| # | Requested | Implemented | Connected | Migrations / flags | Tests | Deployed | Production evidence | Defects / limits | Satisfies? | Class |
|---|---|---|---|---|---|---|---|---|---|---|
| DB1 | One sign-in per round; fewer reads | forusers.mjs session reuse | V: apply.yml | `AP_SESSION_REUSE` | loadtest dbe | live | measure 46592079484, apply 46592881316: 1 sign-in a round | - | yes | PROVEN |
| DB2 | Batched rank writes | fitwrite.mjs | V: measure.yml runs fitwrite.mjs | `FIT_RANK_WRITE` var; `FIT_RANK_BATCH` code default 50 (no workflow) | fitrank.test.sql | live | as DB1 | +34% WAL accepted (I7) | yes | PROVEN |
| DB3 | Heavy measure reads cut (G11) | - | measure.yml | - | - | - | 13.5 MB a run measured | Cuts not done | no | MISSING |

### 2.9 Production Resilience (fc-resilience, CI-AUDIT, DR, RESILIENCE)

| # | Requested | Implemented | Connected | Migrations / flags | Tests | Deployed | Production evidence | Defects / limits | Satisfies? | Class |
|---|---|---|---|---|---|---|---|---|---|---|
| PR1 | Database breaker and budgets | breaker.mjs, dblimits.mjs, budget.mjs | V: breaker.mjs run by 14 workflows; dblimits imported by forusers, budget | `AP_DB_LIMITS` (first env line everywhere) | outage.mjs (e2e) | live | Opened once (46622715523), crash A4 fixed (71f423b), closed all day 1 Dec, 0 database errors | - | yes | PROVEN |
| PR2 | Engine routes answer 503 when the database is down | src/routes/api | T: G5 | - | panel tests | live after publish | none | - | yes | UNPROVEN |
| PR3 | Off-site copy of rows (G13) | - | - | - | DR.md sample restore | - | none | Zero cost limits it | no | MISSING |
| PR4 | Held jobs restored | watch.yml | V: `held_for_db_load=" resolve.yml natcat.yml "` (line 313) | - | - | main | sweep, discover, crawl, indexes, nearby restored and measured (nearby 46705319592) | resolve, natcat still held on purpose | partly | PARTIAL |
| PR5 | tick.ts resilience step (G7) | - | - | - | - | - | none | Open | no | MISSING |

### 2.10 Overdrive: the 27 workstreams

| # | Requested | Implemented | Connected | Migrations / flags | Tests | Deployed | Production evidence | Defects / limits | Satisfies? | Class |
|---|---|---|---|---|---|---|---|---|---|---|
| W1 | Reconcile all operations | APEX-INVENTORY, APEX-HISTORY, this file | n/a | - | - | main | n/a | - | yes | PROVEN |
| W2 | Throughput recovery | claimpage.mjs (page past held rows) | V: apply.mjs imports claimpage; loop at apply.mjs ~17531 | `CLAIM_PAGES` (code default; no workflow sets it) | unit, selftest | live | 46729012098: other lane tried 24 (was "nothing waiting"); **0 sent** | Sends not recovered: T1-T4 in section 4 | partly | PARTIAL |
| W3 | Absolute Autonomy completion | see 2.6 | - | - | - | live | audit 46611453061 | AA3 | partly | PARTIAL |
| W4 | Database efficiency | see 2.8 | - | - | - | live | 46592079484 | DB3 | yes | PROVEN |
| W5 | Production resilience | see 2.9 | - | - | - | live | 46622715523 | PR3 | partly | PARTIAL |
| W6 | Elite resume intelligence | see 2.4 | - | - | - | live | 46593402455 (fictional) | R1 effect unmeasured | partly | UNPROVEN |
| W7 | Coverage and NJ dominance | see 2.5, 2.7 | - | - | - | main | 46674976254, 46675280583 | low yield | partly | PARTIAL |
| W8 | Platform expansion: ADP, Paylocity, UKG, iCIMS | adpmyjobs.mjs, ukgflow.mjs, Paylocity and iCIMS code in apply.mjs, icims.mjs | V: adp.yml and icims.yml from watch.yml; ukg.yml | `UKG_ACCOUNTS` only in ukg.yml; `ADP_MYJOBS_SAVE` code default on | selftest fixtures, selftest-ukg | main | 46729012098: UKG 7 stopped (signed-in only), iCIMS 6 (invisible check), Paylocity 2 ("how did you hear"), Pinpoint 2 (dropdowns) | Paylocity and Pinpoint are internal defects (THRU fixing); UKG needs I9; iCIMS external | partly | PARTIAL |
| W9 | Email intelligence; reconcile mail | mailreconcile.mjs, rejectaudit.mjs, `mail_reconcile`, `mail_refile` | V: mail.yml runs mailreconcile.mjs (audit input), cron for mail | migrations 20261202150000, 20261204150000 (live) | loadtest/e2e/mailreconcile.mjs, mailreconcile2.mjs (e2e) | live | mail 46723334373: 15 writes answered, then 2 planned again -> NOT DONE | Plan and database disagree on one case (3.9); fixed on brk/req, not yet on main | partly | INCORRECT |
| W10 | Recruiter visibility | visibility.server.ts, visibility.functions.ts | T: fc-mail2 row 10 | `PUBLIC_PORTFOLIO_PAGES` off | panel tests | live, off | none | `authorizeIntroduction` has **no UI by design**: it records an authorisation and no sender exists (I4) | partly | DISABLED |
| W11 | Certification and release management | certify.mjs, release.mjs, wfcheck.mjs | V: checks.yml, release.yml | - | scenarios 15/15 | main | release 2026-12-01-2630c383c903 | 17 gated tests outside certification (3.7) | partly | PARTIAL |
| W12 | Production endurance | endurance.yml (cron) | V: cron | - | - | main | rounds in FINAL-ACTIVATION-REPORT 3.1 | measures 0 sends | yes | PROVEN |
| W13 | Continuous improvement engine | improve.mjs (predates Overdrive) | V: stuck.yml only (hand-dispatch) | - | - | main | none | Not started as a workstream | no | MISSING |
| W14 | Conversion intelligence | convert.mjs | V: natcat.mjs only | - | unit | main | none | Not started as a workstream | no | MISSING |
| W15 | Opportunity expansion | - | - | - | - | - | none | C6 | no | MISSING |
| W16 | Maintenance registry | maintreg.mjs | V: summary.yml (cron), stuck.yml | `MAINT_SAVE` var default 0 | loadtest/ops/watch.mjs (e2e) | main | report only | Summary not saved | partly | DISABLED |
| W17 | Recruitment lifecycle | mailstage, booklink.mjs, assess | V: booklinks.yml hand-dispatch only | `BOOK_FROM_LINKS`, `BOOK_LINK_PROVIDERS` vars | panel tests | main | 0 interviews in 7 days | Follow-ups and introductions not sent (I3, I4) | partly | PARTIAL |
| W18 | Infrastructure portability | PORTABILITY.md | - | - | - | - | none | Design only | no | MISSING |
| W19 | Release registry and Lovable prompts | RELEASES.md, release.mjs, LOVABLE-*.md | V: release.yml | - | sync-scripts inventory test | main | 16 interface changes + migrations 19, 20 published (5869497) | - | yes | PROVEN |
| W20 | Backup and disaster recovery | rebuild.mjs, DR.md | V: rebuild.yml hand only | - | schema rebuild 2.3 s | main | none | No off-site rows (PR3) | partly | PARTIAL |
| W21 | Security and privacy review | fc-sech, apx-sec | T | S1-S4, S6, S10 published | dbsec, scope tests | live | 4ded796 live | S5 real address verification blocked; P1 open | partly | PARTIAL |
| W22 | Owner dashboard metrics | Companies panel | T: fc-dbeff row 12 | - | - | live | panel | Extended metrics not started (G12) | partly | PARTIAL |
| W23 | CI/CD reliability audit | CI-AUDIT.md, fetchpin.mjs, install retries | V: e2e.yml, apply.yml | - | - | main | browser-install retries seen working | G4 phones time limit, G6 Node 20 warning | partly | PARTIAL |
| W24 | Queue watchdog | watchdog.mjs, claimtrace.mjs | V: measure.yml, stuck.yml; claimtrace by verify.yml | `WATCHDOG_SAVE` var default 0 | ops/watch.mjs | main | verify 46692452587 ("claimable 204", over-counted; corrected in Apex) | trialScope vs claimVerdict still disagree on own-site `ats` values; save off | partly | PARTIAL |
| W25 | Integration certification process | certify.mjs, e2e.yml | V | - | - | main | 46672414775, 46673278506 | 17 of 40 gated tests never run (3.7) | partly | PARTIAL |
| W26 | New-user readiness | access gate, setup steps | T: registry release H | migration 20 live | mock2 85/85 by hand | live | none with a real new person | Works only in synthetic tests so far | partly | UNPROVEN |
| W27 | Telemetry and daily reporting | summary.yml, reporting.mjs | V: summary.yml cron | `MAINT_SAVE` 0 | ops/watch.mjs | main | report only | D12 daily report sources open | partly | PARTIAL |

### 2.11 Final Activation (FINAL-ACTIVATION-REPORT.md)

| # | Requested | Implemented | Connected | Migrations / flags | Tests | Deployed | Production evidence | Defects / limits | Satisfies? | Class |
|---|---|---|---|---|---|---|---|---|---|---|
| FA1 | Live build equals main | release.mjs marker | V: release.yml | - | - | live | verify 46692452587; marker 2630c383c903 | - | yes | PROVEN |
| FA2 | All migrations applied | supabase/migrations | Lovable | through 20261205120000 + 19, 20 | applied twice cleanly (isolated) | live | commit 5869497 | urgent_notices_live deliberately unapplied | yes | PROVEN |
| FA3 | Applications flowing | - | - | - | - | - | 0 of 21, then 0 of 24 | see section 4 P0 | no | REGRESSED |
| FA4 | Mailbox reconcile `--apply` | see W9 | - | - | - | live | 46723334373: NOT DONE | 3.9 | partly | INCORRECT |
| FA5 | "40 skipped tests run in e2e.yml" | - | - | - | - | - | 23 ran | Claim inaccurate: 17 never ran (3.7) | no | INCORRECT |
| FA6 | Urgent notices (D5, H3) | urgent notices code | T | migration unapplied by instruction (I14) | comms.e2e (8) | main, off | none | - | n/a | OWNER |

### 2.12 Apex (docs/APEX-FINAL-REPORT.md section 2; inventory ids)

Applying (A):

| # | Requested | Implemented | Connected | Migrations / flags | Tests | Deployed | Production evidence | Defects / limits | Satisfies? | Class |
|---|---|---|---|---|---|---|---|---|---|---|
| A1 | Sends resume after release B | claimpage.mjs | V (W2) | `CLAIM_PAGES` | unit | live | 46729012098: 24 tried, 0 sent | Lane starvation fixed; stops remain | partly | PARTIAL |
| A2 | Workday work history from the latest role | apply.mjs Workday history (2b6bdb0) | T: slot 6 | - | selftest | live | overnight slot 6 | Review of up to 97 past applications is the owner's (I8) | yes | UNPROVEN |
| A3 | Paylocity boxes not emptied | apply.mjs (1dbbcd6) | T: fc-thru3 | - | selftest | live | 46729012098: 2 Paylocity stopped at "how did you hear" | New internal defect on the same system (THRU) | partly | INCORRECT |
| A4 | Breaker refusal does not crash a lane | 71f423b | V (PR1) | - | outage.mjs | live | no uncaught breaker error in any lane since | - | yes | PROVEN |
| A5 | Human-check holds recovered | - | - | - | - | - | none | Open | no | MISSING |
| A6 | Resume after a check is cleared | humangate.mjs `checkCleared` | V: no caller in apply.mjs or extension/ (APEX-HISTORY F-3) | - | unit | main | none | Built, called by nothing | no | DISCONNECTED |
| A7 | Oracle / iCIMS email step with an invisible check | honest stop | T | - | - | live | 6 iCIMS stops (46729012098) | - | n/a | EXT |
| A8 | One employer, two spellings, two workers | employerKey (within a lane) | T: apx-ats | - | unit | live | none | Across lanes open | partly | PARTIAL |
| A9 | Login loop, wrong repeats | fix (fc-thru3) | T | - | selftest | live | none | - | yes | UNPROVEN |
| A10 | Distance measured | remoteByWords | T | - | unit | live | 13 still unmeasured (46692452587) | - | partly | PARTIAL |
| A11 | Requeue loops | framegone.mjs (iCIMS detached frame) | V: apply.mjs imports framegone | - | unit | live | none | Other loops open | partly | PARTIAL |
| A12 | Wait for an emailed code | apply.mjs ~6316 | V: `VCODE_STRICT` read by apply.mjs, **passed by no workflow** | `VCODE_STRICT` | unit | main | none | Cannot be switched on by a variable alone; owner decision I1 | no | DISCONNECTED |
| A13 | UKG applications | ukgflow.mjs | V: apply.mjs; `UKG_ACCOUNTS` only in ukg.yml | `UKG_ACCOUNTS` | selftest-ukg | main | 7 UKG stops "signed-in only" (46729012098) | Needs the authorised account test (I9) | no | OWNER |
| A14 | ADP "account already exists" | - | - | - | - | - | - | - | no | EXT |
| A15 | Systems with no applier (Dayforce, Paycom, ...) | - | - | - | - | - | ADP 142, UKG 83, Paylocity 39 employers seen (46675280583) | Open | no | MISSING |
| A16 | Ashby, BambooHR, JazzHR | held by name | V: apply.yml `HOLD_SYSTEMS` | `HOLD_SYSTEMS`, `HANDOFF_SYSTEMS` | - | live | 8/8 Ashby presses met reCAPTCHA | Owner setting (I33) | n/a | DISABLED |
| A17 | Own-site applications | apply.mjs trialScope | V: apply.yml `OWN_SITE_HOLD` "1" on schedule | `OWN_SITE_HOLD` | selftest | live, held | none | Deliberate hold (I34) | no | DISABLED |
| A18 | ADP myjobs routes | adpmyjobs.mjs | V: adp.yml from watch.yml | `ADP_MYJOBS_SAVE` default on | unit | main | per inventory | - | partly | UNPROVEN |
| A20 | Ashby "unconfirmed" receipt link | - | - | - | - | - | - | Open | no | MISSING |
| QA-D4 | Final button worded "Submit ›" goes through the gate | apply.mjs finalWords | T: apx-ats | - | heldout | live | none | A mid-form "Submit and Continue" may end as sent-unconfirmed | yes | UNPROVEN |
| QA-D5 | Confirmation words count as press evidence | pressEvidence | T | - | heldout | live | none | "Thanks for applying!", "We have received your application" still not read | partly | PARTIAL |
| AE | Retained submission evidence | formstate.mjs `keepable`, appevidence.ts, `application_evidence` | V: apply.mjs imports formstate; appevidence.functions.ts | migration 20261205120000 (live); `APPLICATION_EVIDENCE` feature-detect | evidence.test.sql, appevidence.test.ts | live | **2 rows kept** (first round on release 2) | QA-D3 residue: SSN-shaped free text | yes | PROVEN |

Answers (B), Discovery (C), Mail (D), Resume (E), Security (F), Infrastructure (G), Panel (H):

| # | Requested | Implemented | Connected | Migrations / flags | Tests | Deployed | Production evidence | Defects / limits | Satisfies? | Class |
|---|---|---|---|---|---|---|---|---|---|---|
| B1 | Owner's one-time answers | Resolve All ordered "frees most first" | T | - | - | live | 11 answers would free 46 | Waiting for the owner (I15) | no | OWNER |
| B2 | Misclassified question rows | stopwords.mjs | V | - | stopbench | live | none | - | yes | UNPROVEN |
| B3 | Form intelligence (aria, ambiguity) | apply.mjs | T: apx-ans | - | selftest | live | Pinpoint dropdowns unchosen (46729012098) | Dropdown defect (THRU) | partly | PARTIAL |
| B5 | Repeated answer failures | QA-D1, QA-D2 fixes (screening.mjs, factgate.mjs) | V | - | heldout | live | none | - | partly | UNPROVEN |
| B7 | Answer save over the time limit | migration 17 | T | migration 17 (live) | - | live | no save refused 1 Dec | - | yes | PROVEN |
| B8 | Free AI allowance | provider pool, `MODEL_PACE`, `MODEL_POOL_PER_DAY` vars | V: vars in workflows | unset | - | live | 17 of 21 refused when spent | Per-person fair share not built | no | EXT |
| C5 | Failed employers back off | discoknow.dueForLook | T | - | unit | main | none | - | yes | UNPROVEN |
| C7 | iCIMS search | icims.mjs | V: icims.yml | - | none names icims.mjs | main | refuses runners | - | no | EXT |
| C9 | Settle without a browser | careersprobe.mjs | V: resolve, monitor, rootcause import it | - | unit | main | slots Q2-Q5 not run | - | partly | UNPROVEN |
| C12 | OpenStreetMap nearby | nearby.mjs | V: watch.yml (restored) | - | - | main | 46705319592: 2 database calls, map answered 502 | Licence decision I21 | partly | UNPROVEN |
| C13 | Web archive index | crawl | V: watch.yml | `COMMONCRAWL` | - | main | 1,927 boards | - | yes | PROVEN |
| C15 | Job boards (LinkedIn, Indeed ...) | never automated | - | rule | - | - | - | By rule | n/a | EXT |
| C16 | Board copies per person at 30 people | - | - | - | - | - | - | Open (I28) | no | MISSING |
| D1 | Status reading | classify.server.ts, mailstatus.ts, mailtransition.ts | T: apx-rec | - | held-out H6 71/75 | live | 33 employer-confirmed | "You have cancelled the job alert" read as a closed position (not fixed) | partly | INCORRECT |
| D3 | Mailbox catch-up cursor | mailcatchup.mjs | V: mail.yml | - | - | live | not confirmed by a cited run | RESILIENCE.md was stale | partly | UNPROVEN |
| D6 | Strict emailed-code path | as A12 | - | - | - | - | - | - | no | DISCONNECTED |
| D7 | Follow-ups after silence | drafts only | T: fc-mail2 | no sender | - | main | none | I3 | no | OWNER |
| D8 | Introductions | `authorizeIntroduction` (visibility.functions.ts:77) | V: server function exists; no UI calls it, by design | - | visibility tests | live | none | Records an authorisation only; no sender exists (I4) | no | OWNER |
| D10 | Rejection across two applications at one employer | flagged, not filed | T | - | mailreconcile2 twins case | live | - | Open | no | MISSING |
| D11 | Auto-reply and calling | switches | T | person's switches off | - | live | none | - | n/a | DISABLED |
| D12 | Daily report sources | - | - | - | - | - | - | Open | no | MISSING |
| E4 | Quality / outcome analytics with intervals | convert.mjs cohorts | V (W14) | - | unit | main | too few to tell | - | partly | UNPROVEN |
| F1 | Access requests verified by email | access gate (limits, reference) | T: apx-sec | migration 20 (live) | panel tests | live | none | Real address verification impossible: no mail path on Lovable Cloud | partly | EXT |
| F2 | Engine key cannot unseal | 4ded796 | T | `SEAL_UNSEAL_KEY` unset | seal-rotation.e2e (scenario) | live | published | - | yes | UNPROVEN |
| F7 | Branch runs fenced from production secrets | wfcheck.mjs, workflow conditions | V: checks.yml runs wfcheck | - | wfcheck | main | - | Medium open: verify.yml gives branch runs the owner's read sign-in | partly | PARTIAL |
| G3 | Claims at 30 workers | loadtest | T: apx-sec | - | every posting once at 2/8/16/30 | main | none (2 real people) | Synthetic only | yes | UNPROVEN |
| G4 | phones.yml time limit | - | - | - | - | - | - | Open | no | MISSING |
| G8 | Watchdog summaries saved | watchdog.mjs | V | `WATCHDOG_SAVE` 0 | - | main | - | Off | no | DISABLED |
| G12 | Owner dashboard | - | - | - | - | - | - | Open | no | MISSING |
| G14 | Portability | design | - | - | - | - | - | - | no | MISSING |
| G15 | GitHub scheduler misses | watch.yml catch-up | V | - | - | main | misses observed | Outside | partly | EXT |
| H1 | Panel rollout published | Lovable | - | - | panel tests 1066 | live | 5869497: 16 interface changes | - | yes | PROVEN |
| H4 | Gmail connect after S2 | - | - | - | - | live | owner check on the live site not recorded | - | partly | OWNER |
| H7 | Auto-resume in the extension | as A6 | - | - | - | - | - | - | no | DISCONNECTED |
| H8 | Journeys re-run on the published panel | scripts (apx-ux) | - | - | - | - | not run since the publish | - | no | MISSING |

### 2.13 Competitive Dominance (docs/COMPETITIVE-MATRIX.md, 25 capabilities)

Only the rows where the matrix says inferior, partial or unproven; the other rows are covered above.

| # | Requested | Implemented | Connected | Migrations / flags | Tests | Deployed | Production evidence | Defects / limits | Satisfies? | Class |
|---|---|---|---|---|---|---|---|---|---|---|
| CM8 | Review the filled form before it is sent | review queue for postings only | T | - | panel | live | none | No per-application preview | partly | PARTIAL |
| CM11 | Person sees retained form answers | appevidence.functions.ts + Lovable step 1 | V | migration 18 | appevidence.test.ts | live | 2 rows | - | yes | PROVEN |
| CM13 | Interview scheduling replies | scheduling, calendar.server | T | switches | comms.e2e | live | 0 interviews in 7 days | Unproven on a real interview | partly | UNPROVEN |
| CM15 | Recruiter outreach | visibility page only | V (D8) | off | - | live | none | Sender not built (I4) | no | OWNER |
| CM17 | Per-person analytics / resume A/B | - | - | - | - | - | - | R5 | no | MISSING |
| CM22 | Mobile app or installable web app | responsive web | T | - | - | live | - | No manifest | partly | PARTIAL |
| CM23 | Self-service export and deletion request | `exportMyData` (myexport.ts), removeMember | T: apx-ux | - | myexport.test | live (UI published in the 16) | none | Deletion is owner-performed | partly | UNPROVEN |
| CM24 | LinkedIn profile optimisation | - | - | - | - | - | - | Out of scope by rule | no | MISSING |

### 2.14 Universal Performance Equality (docs/APEX-EQUALITY-AUDIT.md)

| # | Requested | Implemented | Connected | Migrations / flags | Tests | Deployed | Production evidence | Defects / limits | Satisfies? | Class |
|---|---|---|---|---|---|---|---|---|---|---|
| E1 | Same cap rule for owner and members | migration 19: no number = no personal limit | T: apx-perf | `daily_cap_optional` (live) | dailycap.sh | live | none (cap never reached) | - | yes | UNPROVEN |
| E2 | Middle (review) band sent for everyone or no one | apply.mjs 17176 | V: `SEND_REVIEW !== "false" && ... && !process.env.AP_ACT_AS` | `SEND_REVIEW` (no workflow sets it) | - | live | - | **Owner only**: members' review band waits for their yes | no | INCORRECT |
| E3 | Owner not always first | fairshare.mjs `fairOrder` | V: forusers.mjs; apply.yml passes `vars.FORUSERS_FAIR \|\| ''` | `FORUSERS_FAIR` unset | fair-share scenario | main, off | - | Owner runs first by default | no | DISABLED |
| E4 | Universal reader for everyone | trialpool.mjs | V: apply.yml `AGENT_TRIAL_PEOPLE` | owner unless "everyone" | agentbench | main | - | Owner-only default | no | INCORRECT |
| E5 | Hand runs respect autopilot equally | apply.mjs ~16608 | T | `RESPECT_AUTOPILOT` | - | live | - | Kept by design (consent) | n/a | PARTIAL |
| P1 | Owner cannot read members' private rows | `app_uid()` honours `x-act-as` for the owner | V: mailreconcile.mjs, rejectaudit.mjs send `x-act-as` from `AP_ACT_AS`; forusers sets it | scoped credentials not built | dbsec | live | - | The engine depends on it; owner decision (scoped engine credentials) | no | OWNER |
| P2 | Archive not owner-readable | archive.sql `is_app_owner()` | T | `ARCHIVE_*` vars | archive.test.sql | main | - | Same remedy as P1 | no | OWNER |

### 2.15 Adaptive Application Capacity (apx-perf.md)

| # | Requested | Implemented | Connected | Migrations / flags | Tests | Deployed | Production evidence | Defects / limits | Satisfies? | Class |
|---|---|---|---|---|---|---|---|---|---|---|
| AC1 | Optional personal cap | migration 19; panel control | Lovable published | migration 19 | dailycap.sh | live | none | Owner's stays 300 until chosen | yes | UNPROVEN |
| AC2 | Runaway circuit (600 presses an hour) | in apply.mjs / formstate.mjs (no separate module) | T: apx-perf | constant 600 | unit | live | never reached | Static bound; dynamic bound not built | partly | PARTIAL |
| AC3 | Capacity adapts to load | `FORUSERS_CAPACITY`, `FORUSERS_BACKPRESSURE` | V: vars read in apply.yml | unset | scale.mjs | main, off | none | - | no | DISABLED |
| AC4 | Model pacing across lanes | `MODEL_PACE` | V: var in workflows | unset | - | main | none | Not built across lanes | no | PARTIAL |

### 2.16 Absolute Dominance and Breakthrough (in progress on brk/* branches)

No tracker or document named "Absolute Dominance" exists in docs/ (grep: no hit); its requirements are
those of Breakthrough below, said plainly rather than inferred.

| # | Requested | Implemented | Connected | Migrations / flags | Tests | Deployed | Production evidence | Defects / limits | Satisfies? | Class |
|---|---|---|---|---|---|---|---|---|---|---|
| BT1 | Applications sent again | claimpage (live) + THRU fixes (branch) | V for claimpage | - | - | partly live | 46729012098: 24 tried, 0 sent | Paylocity "how did you hear" and Pinpoint dropdowns: internal, THRU (brk/thru) | no | PARTIAL |
| BT2 | Master requirements audit | this file | n/a | - | - | brk/req | n/a | - | yes | UNPROVEN |
| BT3 | The 17 never-run tests wired into e2e.yml | loadtest/e2e/paneltests.mjs + one e2e.yml step: 10 of 17 | V: e2e.yml step | `E2E_MIGRATIONS=1` | 10/10 pass isolated | brk/req | n/a | mock-mail (7) not wired (3.7) | partly | PARTIAL |
| BT4 | Mailbox reconciliation read-back says DONE | mailreconcile.mjs fix (brk/req) | - | no migration | mailreconcile2.mjs case | brk/req | 46723334373 NOT DONE before the fix | Needs one production re-run after merge | partly | INCORRECT |
| BT5 | Security items | agent SEC (brk/sec) | - | - | - | branch | - | see the SEC hand-back | partly | PARTIAL |

## 3. Hidden gaps (each verified by grep or trace on 8be7ddd unless marked T)

### 3.1 Dead or unused exports and modules

- Exported, used nowhere (13, APEX-HISTORY 3.2, spot-checked): `resolveall.releasableNow`,
  `resolveall.unlockTable`, `benchforms.unseenWrong`, `boardroute.DIRECT_VIAS`, `employerintel.LAYERS`,
  `growth.CODEC_RATIO`, `monitor.pickForBrowser`, `natcat.WEIGHED`, `outbound.typedIn`,
  `prose.__compose`, `signinretry.SIGNIN_WAITS`, `standing.standingDemand`, `sysread.answerText`.
- `humangate.checkCleared`: built, no caller in apply.mjs or extension/ (A6).
- Root modules imported by nothing and run by no workflow: `fallbackaudit.mjs`, `assesslane.e2e.mjs`,
  `archivebench.mjs` (by-hand benchmark).
- `extension/background.js` `loop()` / `applyToJob()`: dead; `running` is never set true.
- `authorizeIntroduction` (src/lib/visibility.functions.ts:77 -> visibility.server.ts:186): **no UI by
  design**. It records an authorisation; no sender exists; owner decision I4. Not a defect.

### 3.2 Switches: every one that gates intended behaviour, its default, and who sets it

Method: `grep -ohE "process\.env\.[A-Z0-9_]+" *.mjs` gives 353 distinct names; workflows define 183 env
names and read 32 repository variables and 17 secrets. About 250 names read by code are set by no
workflow; most are `*_IMPORT_ONLY` test guards, runner variables, test inputs or tuning constants on
code defaults. The ones that block or change intended behaviour:

| Switch | Read by | Default | Set by a workflow? | Effect |
|---|---|---|---|---|
| `VCODE_STRICT` | apply.mjs | off | **no** | Emailed-code wait unreachable (A12, I1) |
| `SEND_REVIEW` | apply.mjs 17176 | on, owner only | **no** | E2 owner-only review band |
| `CLAIM_PAGES` | apply.mjs 381, claimpage.mjs | code default | **no** | Paging depth cannot be tuned by a variable |
| `SYSTEM_WALLS` | apply.mjs, humangate.mjs, srevidence.mjs | off | **no** | Off everywhere (I6, decided) |
| `PREMIUM_RESUMES` | resumemode.mjs | off | **no** | Mode D off (I30) |
| `ADP_MYJOBS_SAVE` | adpmyjobs.mjs | on | **no** | ADP myjobs saves by default |
| `APPLICATION_EVIDENCE`, `RESUME_SUBMISSIONS` | apply.mjs | feature-detect | no | Kill switches only |
| `SELFID_DECLINE_UNCHOSEN` | apply.mjs | code default | no | Owner decision "choose decline" lives in code only |
| `PER_EMPLOYER_DAILY` | apply.mjs | code default | no | Per-employer daily limit is a constant |
| `QUICK_BACKFILL_*` | quick.mjs | code defaults | no (input `backfill_since` only) | Back-read bounds |
| `FORUSERS_FAIR` | fairshare.mjs, forusers.mjs | off | apply.yml `vars.FORUSERS_FAIR \|\| ''` (variable unset) | E3 owner first |
| `FORUSERS_CAPACITY`, `FORUSERS_BACKPRESSURE`, `SCALE_SHARDS`, `MODEL_PACE`, `MODEL_POOL_PER_DAY` | forusers.mjs and others | off | variables unset | Scale switches off (G9) |
| `AGENT_TRIAL_PEOPLE`, `AGENT_FALLBACK`, `AGENT_MAX_MODEL_CALLS` | agent.mjs, trialpool.mjs | owner only | apply.yml | E4 |
| `WATCHDOG_SAVE` | watchdog.mjs | 0 | measure.yml `vars.WATCHDOG_SAVE \|\| '0'` | Summaries not saved (G8) |
| `MAINT_SAVE` | maintreg.mjs | 0 | summary.yml | Registry not saved |
| `CATALOGUE_GROWTH` | natcat.yml shell | **on** | natcat.yml `(vars.CATALOGUE_GROWTH \|\| 'on')` | Growth saves by default; trackers said off |
| `OWN_SITE_HOLD` | apply.mjs | "1" on schedule | apply.yml, verify.yml | Own-site applications held (I34) |
| `HOLD_SYSTEMS`, `HANDOFF_SYSTEMS` | apply.mjs, claimtrace.mjs | ashby,bamboohr,jazzhr | apply.yml, verify.yml | Three systems never tried (I33) |
| `UKG_ACCOUNTS` | apply.mjs, ukgflow.mjs | off | ukg.yml dry-run only | UKG account creation off (I9) |
| `ASSESS_LANE` | assessrun.mjs | off | assess.yml input | Assessment lane by hand only |
| `RESPECT_AUTOPILOT` | apply.mjs, lanes.mjs | true on schedule | apply.yml | E5 |
| `PEEK_LANES`, `FIT_RANK_WRITE`, `LOCAL_AI_*`, `BOARD_*`, `BOOK_*`, `CANDIDATE_INTEL`, `DISCOVER_SAVE`, `ARCHIVE_*`, `RESTORE_*`, `AP_DB_*`, `ZIPRECRUITER` | various | per workflow | repository variables | Not re-checked one by one; values live in repository settings, which REQ cannot read |
| `SEAL_UNSEAL_KEY` | panel | unset | secret | Unseal refused (I12) |
| `PUBLIC_PORTFOLIO_PAGES` | visibility.server.ts | off | panel host | I2 |

Codex should confirm the live values of the repository variables; this audit can only state code and
workflow defaults.

### 3.3 Hardcoded limits

- Lane window: 30 rows a page (40 x shards), now paged up to `CLAIM_PAGES` (apply.mjs ~17531).
- apply.mjs 17335: queue shape read `limit=3000`.
- Runaway circuit: 600 presses an hour (static).
- `coalesce(c.daily_cap, 50)` in the older SQL functions was replaced by migration 19; Codex should
  grep later migrations for any remaining `50`.
- Model answers and labels: labels were cut to 60/70/90 characters (fixed in Apex, B4); `p_rule` and
  `classify_why` are cut to 200 in `mail_reconcile`.
- natcat front-page checks 12,000 a run (I23); natcat max 400 on the clock.
- e2e certification scenarios run at 5 people by default; 30 people takes about 3.5 hours.

### 3.4 Owner-only differences

E2 (review band, apply.mjs 17176), E3 (owner first, forusers.mjs; `FORUSERS_FAIR` off), E4 (reader
trial), E5 (hand runs), P1 (`x-act-as`), P2 (archive). See 2.14. E2 and E3 are the two remaining
capability differences; P1 is the remaining privacy difference.

### 3.5 Workflows never scheduled or dispatched by another workflow

Verified by `grep -c cron:` and by the name's presence in watch.yml: hand-dispatch only are
answers, assess, block, booklinks, cleanup, crumbs, deps, holdfail, localai, natcold, rebuild, seal,
setting, storagebench, stuck, tenancy, titles, universal, **verify**, plus the CI ones (checks on push,
e2e, loadtest, release). Consequences: reconcile.mjs and uncertain.mjs (in verify.yml), improve.mjs
(stuck.yml), tenancy.mjs and booklinks run only when a person starts them. Held in watch.yml:
resolve.yml, natcat.yml.

### 3.6 Suppressed errors on writes that matter

apply.mjs has 661 `.catch(() => {})` / `.catch(() => null)`; most are page interactions. Writes whose
failure is swallowed (line numbers on 8be7ddd):

- 17862: `patchJob(job.id, { status: "queued", attempts: ..., help_reason: null, last_error })`: a
  failed requeue leaves the posting in its previous state with no log line.
- 17604, 17614, 17640, 17722: `patchJob(..., { status: "skipped", skip_reason })`: a failed skip leaves
  the row queued; it is read again every round (cost, not a wrong send).
- 11358, 14806, 14996, 17955: `recordUnknowns(...)`: a failed write loses the question the person must
  answer, so the posting stops again next round with nothing shown to the person.
- 11488, 11504: tailored resume save: a failed save means the exact text sent is not on the row
  (`resume_submissions` is the separate record).
- 16573: `post(row)`.
- 11682, 11822: apply_url / ats / posted_at corrections.

None is in the submit path (submitgate.mjs has no swallowed write). Recommended: count and log each
(counts only) so the watchdog can see them.

### 3.7 Features proven only in synthetic tests; tests that never run

- 30 people at once, claims at 30 workers, new-member journey, interview scheduling, the assessment
  lane, the cap being reached, fair share: synthetic only.
- 17 of the 40 env-gated panel tests run in no workflow on main: journey.e2e (6), assessments.e2e (3)
  (gate: `E2E_REST_URL` + `E2E_JWT_SECRET` + `E2E_DB`; no driver existed), mock-mail.e2e (7) (gate
  `E2E_MOCK=1`, driver loadtest/e2e/mock.mjs), assess-permitted.e2e (1) (gate `E2E_MOCK2=1`, driver
  mock2.mjs). **On brk/req, 10 of the 17 are wired**: a new driver, loadtest/e2e/paneltests.mjs, and one
  added e2e.yml step run assessments (3), assess-permitted (1) and journey (6) on the e2e stack with
  every migration; a skipped test fails the step. Found while wiring: journey.e2e assumes a database
  with no owner yet, so the driver removes the stack's synthetic owner before it (the test is unchanged).
  **mock-mail.e2e (7) is still not run**: it needs mock.mjs (five candidates applied through the engine,
  the Gmail stand-in answering from the driver's own process), and mock.mjs creates its database from
  the local-only template `cmp_tpl2`. Continuation: in e2e.yml build `cmp_tpl2` as the "Queue watchdog"
  step builds `ops_tpl` (rebuild.mjs sql + loadtest/supabase-shim.sql + migrations >= 20261128060000 and
  < 20261129110000), then add a step `node loadtest/e2e/mock.mjs` (ports via `E2E_*`, `GMAIL_STUB_PORT`);
  run it once on a branch before relying on it.
- `loadtest/heldout/defects.mjs` runs in no CI job (by design: it reproduces open defects).
- Modules no test names: APEX-HISTORY section 4 (18 root modules, 13 panel modules; `uncertain.mjs`
  and `workauth.functions.ts` are the safety-relevant ones).

### 3.8 Stale or inaccurate documentation claims

| Claim | Where | Fact |
|---|---|---|
| "40 skipped tests run in e2e.yml" | FINAL-ACTIVATION-REPORT section 2; Apex rules | 23 run; 17 do not |
| Catalogue growth "off by default" | APEX-INVENTORY C4, mx-catalog row 7, natcat.yml header | on by default |
| "Restored: sweep, natcat, resolve" | Apex rules | natcat and resolve are still in `held_for_db_load` |
| sec.md row 6 extension loop "blocked (owner decision)" | sec.md | The loop cannot start (dead code) |
| RESILIENCE.md "reconcile / catch-up not built" | RESILIENCE.md | Both run (verify.yml, mail.yml); docs corrected in Apex per the report (T) |
| fc-int2.md "Nothing here is live" | fc-int2.md | Merged in release D |
| "Mailbox reconcile ready, idempotent (tested twice, identical)" | APEX-FINAL-REPORT D2 | Production 46723334373: not idempotent in one case (3.9) |
| COMPETITIVE-MATRIX row 9 "owner 300/day" as the cap rule | COMPETITIVE-MATRIX | Cap is optional since migration 19 |
| Inventory B9 "not started" | APEX-INVENTORY | Already on main (standsUp / writtenSound) |

### 3.9 Mailbox reconciliation: why "rejection filed" was planned again

Production run mail 46723334373 answered 15 writes (13 moved, 2 filed) and the following report
planned 2 `mail_reconcile` writes. A write the database answers "filed" is not itself planned again
(after it the message is a rejection under its application, and the plan's `write` test is false).
The shape that does leave writes behind, reproduced on
an isolated database with fictional mail (loadtest/e2e/mailreconcile2.mjs, case "two"): **one
application with two rejection messages on file as something else.** Only the newest may move the
status, so the plan left the older one out entirely (it "lost" the one-move-an-application choice).
Once the first run had moved the status, the older message's ruling became "already rejected", it was
no longer a losing move, and the next plan asked for it to be filed: answered "rejection filed" by the
run after. Before the fix the isolated run showed exactly production's pattern (first `--apply` 8
writes, second `--apply` 1 more "rejection filed", second apply not identical). So the 2 writes the
production report still planned are most likely 2 such older messages (not the 2 already answered
"filed"); production data was not read to confirm which messages they are.

Fix (brk/req, mailreconcile.mjs `planSettled`, no migration, no change to the database function): the
plan is carried forward on a copy of the rows as its own writes leave them and planned again until
nothing more is planned (4 rounds at most); the follow-on writes are counted in the report's "writes
with --apply" line and written in the same run, after the first round's. After the fix: first
`--apply` 10 planned, 10 answered; second `--apply` plans 0 and changes nothing; read-back DONE.
In production, the next `--apply` on main will answer the 2 outstanding writes and its read-back
should then say DONE (coordinator slot; not run by REQ).

## 4. Prioritised remediation queue

**P0: throughput (0 sent on 1 Dec)**

| # | Item | Exact continuation |
|---|---|---|
| T1 | Paylocity "how did you hear" unanswered (2 of 24) | Agent THRU, brk/thru: answer from the posting's discovery source (owner decision already given). Certify with the Paylocity selftest fixture; then one apply round on main and read the "other" lane's last line |
| T2 | Pinpoint dropdowns not chosen (2 of 24) | THRU: fixture reproducing the dropdown, fix, `SELFTEST_ONLY=<pinpoint fixture>`; same production check |
| T3 | Owner's 11 one-time answers free 46 postings | Owner answers in Resolve All (I15); then verify.yml watchdog should show "missing candidate information" fall from 265 |
| T4 | UKG: 7 of 24 and 11 queued need a signed-in account | Owner authorises the single controlled test (I9); coordinator runs ukg.yml dry-run, then enables `UKG_ACCOUNTS` for rounds |
| T5 | SmartRecruiters 104 queued, set out by the system-wide rule; 7 of 24 met DataDome | Owner decision X1 (evidence only; no bypass). Nothing to build |
| T6 | Own-site hold | Coordinator: a hand-started rehearsal without submit showing outbound protection, then lift `OWN_SITE_HOLD` (I34) |
| T7 | natcat and resolve held | After a day of measured yield: remove them from `held_for_db_load` (watch.yml 313); decide `CATALOGUE_GROWTH` first |
| T8 | trialScope vs claimVerdict disagree | Make claimtrace.mjs `claimVerdict` import the same own-site test apply.mjs uses; unit block comparing both on the `ats` values jobposting, unknown, other, custom, site, employer_site |

**P1: security and privacy**

| # | Item | Exact continuation |
|---|---|---|
| S1 | P1 `x-act-as` and verify.yml giving branch runs the owner's read sign-in | Owner decision: scoped least-privilege engine credentials. Design: a service role limited to engine RPCs; remove `x-act-as` from `app_uid()` for interactive sessions |
| S2 | QA-D3 residue: SSN-shaped free text kept in evidence | formstate.mjs `keepable`: test values, not just labels, against SSN / DOB shapes; add the cases from loadtest/heldout/defects.mjs to heldout.mjs |
| S3 | S5 real address verification | Blocked on a mail path (Lovable Cloud) |
| S4 | The 9 signed-in security checks on the published panel | Re-run after the publish (scripts in apx-sec.md) |

**P2: correctness**

| # | Item | Exact continuation |
|---|---|---|
| C1 | Mailbox reconciliation not idempotent in one case | Merge the brk/req fix; coordinator re-runs `mail.yml audit=mailreconcile-apply confirm=apply-mail-reconcile` on main; read-back must say DONE |
| C2 | E2 owner-only review band | Make it a per-person switch read from the person's settings (needs a Lovable control); until then document it |
| C3 | E3 owner first | Set repository variable `FORUSERS_FAIR=1` (coordinator, after one fair-share scenario pass on main) |
| C4 | E4 reader trial owner-only | Default `AGENT_TRIAL_PEOPLE` to everyone behind the same budget |
| C5 | "You have cancelled the job alert" read as a closed position | classify.server.ts: exclude job-alert wording from position_closed; add to the H6 held-out set |
| C6 | QA-D5 residue: two confirmation phrasings | pressEvidence: add "Thanks for applying", "We have received your application"; heldout cases |
| C7 | 7 tests still outside certification (mock-mail) | Merge brk/req (wires 10); then 3.7's continuation for mock.mjs; cite per-file counts in the certification line |
| C8 | `VCODE_STRICT` unreachable | If the owner says yes (I1): add `VCODE_STRICT: ${{ vars.VCODE_STRICT \|\| '' }}` to apply.yml's two apply steps |
| C9 | Swallowed writes (3.6) | Replace with a counted catch; print counts in the lane's last line |
| C10 | `CATALOGUE_GROWTH` default | Decide; change natcat.yml 127 to `\|\| 'off'` or correct the documents |

**P3: the rest**

A5, A6/H7 (wire `checkCleared`), A8 across lanes, A11 remainder, A15, A20, AA3 (run fallbackaudit.mjs
once, read-only, as a coordinator slot), AA5/B6 (slot P3 `audit.yml only=answers`), C6, C10, C16, D10,
D12, DB3/G11, G4, G6, G7, G12, G13, G14, W13, W14, W18, H8 (re-run journeys on the published panel),
remove or use the 13 dead exports, tests for `uncertain.mjs` and `workauth.functions.ts`, put
verify.yml on a schedule (it carries reconcile.mjs and uncertain.mjs).

## 5. Remaining owner decisions (APEX-DECISIONS.md, updated)

Still genuinely the owner's (14 + 1 new):

| # | Decision | State now |
|---|---|---|
| I15 | The one-time answers (11 free 46 postings) | open; the largest single unblock |
| X1 | SmartRecruiters system-wide rule (104 queued) | open |
| I8 | Review up to 97 Workday applications | open; nothing resent |
| I9 | The single controlled UKG account test | open; 7 of the 24 tried on 46729012098 were UKG |
| I29 | Member 2's autopilot | the member's own switch |
| I14 | Urgent notices switch-on | unapplied by instruction |
| I1 | `VCODE_STRICT` | open; also needs the apply.yml line (C8) |
| I3 | Follow-ups after silence | open; no sender |
| I4 | Introduction sender | open; `authorizeIntroduction` records only, no UI by design |
| I30 | ChatGPT partner trial; mode D | open |
| I17 | SEC contact address | open |
| I22 | County demand across people | open |
| I21 | OpenStreetMap licence | open (nearby runs weekly as before the hold) |
| I18 | NJ catalogue target | open |
| new | Scoped engine credentials (P1, verify.yml Medium) | open; the one Medium security finding |
| new | The owner's own daily cap ("Unlimited" or a number) | control published in the 16 interface changes; stays 300 until chosen |
| new | E2: should the review band be sent for members too | open |
| new | `CATALOGUE_GROWTH` default before natcat returns to the clock | open |

Answered and binding (not to be asked again): merges off; in-house-first; batched ranking; mailbox
reconciliation approved; portfolios opt-in only; iCIMS partnership to be investigated; access requests
need email verification (blocked); self-ID decline; "how did you hear" = the discovery source; Common
Crawl within its terms; cap 300/day for the owner; Ashby / BambooHR / JazzHR held.

Outside parties: iCIMS (refuses runners), UKG and Ashby human checks, ADP existing account, the free
AI allowance, CMS and SEC refusals, GitHub's scheduler, Lovable Cloud mail path, USAJOBS key (I32),
platform sitemaps (I26), trusted runner network (I27).

## 6. Scorecard (18 categories; evidence only, no percentages)

The owner's verdict, which the evidence below supports: **security improved but a Critical remained;
autonomy partial; throughput unsuccessful (0 sent on 1 Dec); readiness incomplete; dominance not
demonstrated.** "Breakthrough corrected" names the branch where the work is not yet on main; the
coordinator fills the final commit and run ids.

Breakthrough facts used below:

- **CRITICAL `lov_finding_78e9fe5431274fd8`**: `POST /api/public/email/outreach` took caller-controlled
  to / cc / subject / body under the shared engine key. Sends were suspended on main `7ca6c63` at 20:35
  UTC, before the 20:41 scheduled run. Fix on branch `brk/out` `fa35ca9` (src/lib/outreachgate.ts + test):
  a note is bound to one SENT application of the person, once per application; employer and subject are
  derived on the server; the recipient must be on the site it was found on, and that site must be the
  posting's, on file, or named after the employer, never a mailbox provider or a hiring-system host; the
  text carries no foreign address or link; PDF only; a separate `OUTREACH_SEND_KEY` is required (unset =
  no sends); refusals are recorded. checks 46740107022 and e2e 46740157408 were running at this writing.
  **Not yet published; a clean deep rescan is still needed.** It was the only route taking a
  caller-supplied recipient (summary / moments / dial send to the person's own mailbox; replies go to the
  thread's sender). Historical: 20 notes in 30 days (17 owner, 3 member), consistent with the scheduled
  job; stored recipients not yet reviewed row by row; engine-key rotation is an owner decision.
- **Throughput root cause, production** (apply 46729012098, on `10f9c45`): the lane-paging fix works
  (other lane tried 24, before 0); 0 sent; stops: 7 SmartRecruiters DataDome (external), 7 UKG signed-in
  only (owner: UKG account creation off), 6 iCIMS invisible check (external), 2 Paylocity "how did you
  hear" rejected (internal, THRU), 2 Pinpoint self-ID dropdowns not operated (internal, THRU; 22 Pinpoint
  queued). "Fresh" rounds take only the 48-hour fast lane, so "nothing waiting" there is correct.
- Agent SEC (`brk/sec`): classification of 64 advisories, redaction of free text in retained evidence,
  first step of scoped engine credentials. Agent THRU (`brk/thru`): Pinpoint and Paylocity fixes. Agent
  REQ (`brk/req`): this audit, 10 never-run tests wired, mailbox reconciliation settling in one run.

| # | Category | Originally requested | Apex accomplished | Remained deficient | Breakthrough corrected | Measured before -> after | Production evidence | Remaining limits | Exact next steps |
|---|---|---|---|---|---|---|---|---|---|
| 1 | Security | Per-person isolation; no secrets in public logs; outbound protection; access by approval | Evidence privacy fix shipped before any row (58e7cf5); branch runs fenced (F7); access gate (migration 20); deep audit "no High or Critical open" | **That audit missed a Critical**: the outreach route sent to caller-supplied recipients under the shared key; P1 `x-act-as`; verify.yml Medium; SSN-shaped free text kept | Sends suspended on main 7ca6c63; gate on brk/out fa35ca9 (not on main, not published); SEC: redaction and scoped-credential first step (brk/sec) | Routes taking a caller-supplied recipient: 1 -> 0 sending (suspended) | none for the fix (checks 46740107022, e2e 46740157408 are isolated) | Not published; no clean rescan; 20 historical notes' recipients not reviewed row by row; engine key not rotated | Merge brk/out after its runs pass; publish; deep rescan; review the 20 stored recipients; owner decides key rotation and scoped credentials |
| 2 | Absolute autonomy | Apply with no person in the loop except genuine consent or knowledge | Answer intelligence (held-out 14 -> 34 from the record, 0 wrong, synthetic); Resolve All ordered by what frees most | 265 "missing candidate information"; 0 postings released by engine answers; auto-resume after a cleared check not wired | THRU: two internal stop classes (brk/thru) | Interventions on 46729012098: 24 of 24 tried stopped (20 external or owner-gated, 4 internal) | apply 46729012098; verify 46692452587 | Owner's 11 one-time answers; A5, A6; taxonomy in section 8 | Owner answers (I15); merge THRU; wire `checkCleared` |
| 3 | Application throughput | Applications sent every round up to the cap | Lane starvation fixed (claimpage.mjs) | **0 sent on 1 Dec** | Root cause split per system (above); Paylocity, Pinpoint fixes on brk/thru | Other lane tried 0 -> 24; sent 0 -> 0 | apply 46729012098 | SmartRecruiters 104 held by rule; UKG needs an account; iCIMS external; own-site hold | Section 4 P0 T1-T8 |
| 4 | Application quality | Truthful, complete, correct forms | QA-D1, QA-D2 fixed; labels whole; resume parser fix; QA-D4 gate | "How did you hear" rejected on Paylocity; Pinpoint dropdowns; job-alert mail misread | THRU fixes (branch) | Held-out safeguards 200 of 200; H6 mail set 71 of 75 | 33 employer-confirmed in 7 days (verify 46663994183) | No per-application preview; Workday history review (I8) | Merge THRU; C5, C6 in section 4 |
| 5 | Computational power utilization | Use the free runners and free models fully | Peek lanes; 1 sign-in a round; batched ranks | Scale and pacing switches off (section 7); free model allowance spent (17 of 21 refused) | none | Requests for an empty lane: 19x fewer (isolated only) | measure 46592079484 | Shared free allowance; runner limits | Section 7: certify then set `FORUSERS_FAIR`, `MODEL_PACE` |
| 6 | Processing speed | Fast rounds; no wasted browser installs | Peek before install; careersprobe settles without a browser | Measure reads 13.5 MB a run; 5k-10k browser path unmeasured end to end | none | Schema rebuild 2.3 s (isolated) | apply 46592881316 | G11 cuts not done | Slots Q2-Q5; DB3 |
| 7 | System intelligence | Understand any form and question | aria references, ambiguity rule, stopwords, universal reader trial | Reader trial owner-only; `AGENT_FALLBACK` variable unset | none | Held-out answers 14 -> 34 (synthetic) | none for the new answers | Free models refuse when spent | C4; decide `AGENT_FALLBACK` |
| 8 | Resume intelligence | Best truthful resume per posting | In-house first; exact version recorded; parser fix | Effect on real outcomes unmeasured; no per-person A/B | none | Comparison passed on fictional pages | slot 5 46593402455 (fictional) | Too few outcomes to tell | Read outcomes by cohort when enough mature |
| 9 | Employer discovery | Find every eligible employer, NJ first | Catalogue read (NJ 232,930 -> 350,167); 51 employers / 25,817 openings verified; back-read of new boards | natcat and resolve held from the clock; yield 11 eligible per 1,000 added | none | as left | natcat 46674976254; resolve 46675280583 | SEC, CMS refuse; 1M target unreachable free | T7; slot P1 back-read; I17, I18 |
| 10 | Recruitment platform coverage | Every major applicant system | Greenhouse, Lever, Workday, SmartRecruiters, Paylocity, eightfold, Pinpoint lanes; ADP myjobs | UKG signed-in only; iCIMS refuses; Ashby, BambooHR, JazzHR held; Dayforce, Paycom none | Pinpoint, Paylocity fixes (brk/thru) | Of 24 tried: 0 completed on any system | apply 46729012098 | Human checks are never bypassed | I9; A15; iCIMS partnership investigation |
| 11 | Recruiter intelligence | Mail read, statuses kept, recruiters reached | Status reading measured; reconcile approved and run | Reconcile read-back NOT DONE; introductions and follow-ups have no sender | REQ: reconcile settles in one run (brk/req) | Second `--apply` writes 1 -> 0 (isolated) | mail 46723334373 (15 writes; NOT DONE) | Outreach suspended (Critical) | C1 re-run on main; I3, I4 |
| 12 | Continuous improvement | The engine learns from failures | improve.mjs, convert.mjs exist | Not started as workstreams (W13, W14); stuck.yml hand-only | none | none | none | - | Schedule stuck.yml or fold improve.mjs into summary.yml |
| 13 | Universal user equality | Owner and members treated alike | Optional cap for everyone (migration 19) | E2 review band owner-only; E3 owner first; E4 trial owner-only; P1 | SEC first step on scoped credentials (branch) | Cap rule differences 1 -> 0; capability differences 5 -> 3 open (E2, E3, E4) | none | E5 kept by design | C2, C3, C4; S1 |
| 14 | Unlimited capacity | No artificial ceiling | Optional personal cap; runaway circuit 600 an hour | Capacity never exercised: 0 sent; scale switches off | none | none | none (cap never reached) | Supply and answers bound it, not the cap | Throughput first |
| 15 | Infrastructure reliability | Survive database and scheduler trouble | Breaker proven; install retries; 0 database errors on 1 Dec | No off-site rows; verify.yml hand-only; GitHub scheduler misses | none | Crashes from breaker refusals 1 -> 0 | canary 46622715523 | Zero cost limits backups | PR3 decision; schedule verify.yml |
| 16 | User experience | A new person can set up and follow everything | 16 interface changes published (5869497); export; evidence view | Journeys not re-run on the published panel; no installable app | REQ: journey, assessments tests now run in e2e (brk/req) | Gated panel tests run in CI 23 -> 33 of 40 (after merge) | none | mock-mail 7 still not run | H8; 3.7 continuation |
| 17 | Final product readiness | Certified, published, proven | Certification 15 of 15 scenarios; unit 1176; live marker matches main | A Critical found after "no Critical open"; 0 sent; 17 tests outside certification; read-back NOT DONE | Each addressed on a branch; none published yet | see rows 1, 3, 11, 16 | 46673278506 (isolated certification) | Readiness incomplete | Merge, certify, publish, rescan, then one production round and one mail read-back |
| 18 | Competitive superiority | Better than every rival on evidence | Matrix of 25 capabilities with sources | Inferior on volume, review-before-send, outreach, mobile, analytics; superior only on safety and price | none | none | 42 sent / 33 confirmed in 7 days before the stall (verify 46663994183) | **Not demonstrated** while 0 are sent | Throughput first; then measure against the matrix again |

## 7. Built but under-used (utilization)

Each verified by grep on `8be7ddd` (workflow line or code line named). "Needs" = what turning it on
takes: owner decision / certification / nothing.

| Capability | Switch and where | State | Needs |
|---|---|---|---|
| Model pacing | `MODEL_PACE: ${{ vars.MODEL_PACE \|\| '' }}` apply.yml 523 | off (variable unset, as far as defaults show) | certification (one e2e ai-quota scenario with it on), then the variable |
| Fair order between people | `FORUSERS_FAIR` apply.yml 345, 593 | off | certification (fair-share scenario), then the variable; resolves E3 |
| Capacity and backpressure | `FORUSERS_CAPACITY`, `FORUSERS_BACKPRESSURE` apply.yml 346-347, measure.yml 68-69 | off | certification |
| Shards | `SCALE_SHARDS \|\| '1'` apply.yml 279 | 1 | certification at the target size |
| Emailed-code wait | `VCODE_STRICT` read by apply.mjs; in no workflow | unreachable | owner decision I1 **and** an apply.yml env line |
| UKG account creation | `UKG_ACCOUNTS` only in ukg.yml | off for rounds | owner decision I9 |
| System-wide walls | `SYSTEM_WALLS` apply.mjs, humangate.mjs; in no workflow | off | decided off (I6); nothing |
| Watchdog summaries | `WATCHDOG_SAVE \|\| '0'` measure.yml 288 | off | nothing (a variable); the panel's queue watch stays empty until then |
| Maintenance registry | `MAINT_SAVE \|\| '0'` summary.yml 123 | off | nothing (a variable) |
| Universal reader fall-back | `AGENT_FALLBACK: ${{ vars.AGENT_FALLBACK }}` apply.yml 496; `AGENT_TRIAL_PEOPLE` | variable-dependent; owner-only people | certification; equality fix C4 |
| Local model first | `LOCAL_AI_FIRST`, `LOCAL_AI_URL`, `LOCAL_AI_MODEL` apply.yml 493 | unset | infrastructure (a model host): none exists at zero cost |
| Catalogue growth | `CATALOGUE_GROWTH \|\| 'on'` natcat.yml 127 | on, but natcat is held | owner or coordinator: decide the default, then restore natcat |
| natcat, resolve on the clock | watch.yml 313 `held_for_db_load` | held | coordinator, after a day of measured yield |
| Resumes prepared ahead | pretailor.mjs, tailor.yml 81 (cron) | **on** | nothing; listed because it is the one "ahead" capability that runs |
| Peek lanes | `vars.PEEK_LANES != '0'` apply.yml 332 | **on** | nothing |
| Candidate intelligence | `CANDIDATE_INTEL \|\| '1'` apply.yml 239 | **on** | nothing |
| Batched rank writes | `FIT_RANK_WRITE \|\| '1'` measure.yml 236 | **on** | nothing |
| Wider boards | `BOARD_WIDER` apply.yml 500, major-boards.yml 69 | variable-dependent | not checked |
| Discovery saving | `DISCOVER_SAVE` discover.yml 98 | variable-dependent | not checked |
| Archive packs | `ARCHIVE_PACKS \|\| '0'` storage.yml 167 | off | certification (storage bench) |
| Interview booking from links | `vars.BOOK_FROM_LINKS == '1'` booklinks.yml 44; hand-dispatch only | off | owner decision (acts in the person's name) and a schedule |
| Assessment lane | `ASSESS_LANE` assess.yml input | by hand only | owner decision per person (written permission) |
| Own-site applications | `OWN_SITE_HOLD` "1" apply.yml | held | coordinator rehearsal (I34) |
| Ashby, BambooHR, JazzHR | `HOLD_SYSTEMS` apply.yml | held | owner setting (I33); human checks are never bypassed |
| Premium resume modes | `PREMIUM_RESUMES` resumemode.mjs; in no workflow | off | owner (I30); optional spend |
| Portfolio pages | `PUBLIC_PORTFOLIO_PAGES` visibility.server.ts | off | owner (I2), per-person opt-in kept |
| Outreach notes | suspended on main 7ca6c63; `OUTREACH_SEND_KEY` on brk/out | off | merge, publish, rescan, then the owner sets the key |
| Auto-resume after a cleared check | humangate.mjs `checkCleared`, no caller | disconnected | engineering (A6) |
| Old-fallback audit | fallbackaudit.mjs, no workflow | never run | one read-only coordinator slot |

## 8. Intervention taxonomy (autonomy)

Every `help_reason` the applier writes when a posting goes to the person (grep of `help_reason` /
reason literals in apply.mjs, agent.mjs, ukgflow.mjs, humangate.mjs; the count is the number of code
sites writing it, not a production rate). failclass.mjs classifies discovery failures (`ours`,
`irrelevant`, `unclassified`, network codes), not applications, so it is not the source here.
Production counts are quoted where a run gives them.

| help_reason (code sites) | What it means | Class | Production today |
|---|---|---|---|
| `incomplete` (7) with a question the record does not hold | A required answer is missing and may not be guessed | **missing candidate knowledge** | 15 of 21 (first round); "missing candidate information 265" (verify 46692452587) |
| `incomplete` where the question was cut short or mislabelled | Our own truncation or a wrong label match | **question misread** | fixed at the root in Apex (B4, B2); old rows clear on the next visit |
| `incomplete` where a control was not operated (dropdown, self-ID, "how did you hear") | The field was understood and not filled | **form parsing** | 2 Pinpoint + 2 Paylocity (46729012098); THRU |
| `no_form` (4) | No application form found on the page | **form parsing** (or missing integration for an unknown system) | not split in a cited run |
| `error` (21) | An exception or an unexpected page | **software defect** until shown otherwise | "programming defect 32" (verify 46692452587); 1 on 1 Dec's first round |
| `unconfirmed` (7) | Submit was or may have been pressed; no receipt yet | **external** (awaiting the employer's receipt); never resent | "held: Submit was or may have been pressed 32" |
| `captcha` (12), `human_check` (3) | A human check | **external** | 7 SmartRecruiters DataDome + 6 iCIMS (46729012098); "genuine human check 30" |
| `login` (10), `registered` (3), `security_questions` (2), `recovery_off` (1) | A portal account, its sign-in or its recovery | **external** where the portal refuses; **genuine consent** where an account must be created in the person's name (UKG: 7) | 7 UKG "signed-in only"; 2 portal sign-ins (first round) |
| `email_verification` (9) | A code sent to the person's mailbox | **missing integration** (the strict code wait is built and unreachable: `VCODE_STRICT`) and **genuine consent** (mailbox reading, I1) | not counted in a cited run |
| `owner_signin` (1) | The engine's own sign-in failed | **software defect / infrastructure** | 0 on 1 Dec |
| `assessment` (2) | The employer asks for a test | **genuine consent** (written permission per test) | lane off |
| `apply_yourself` (1) | Job-board posting that is never automated | **missing integration by rule** (LinkedIn, Indeed and the like are never automated) | hand-off list |
| `refused` (1) | The employer or portal refused the application | **external** | not counted |
| `dry_run` (4) | A rehearsal without submit | not an intervention | - |
| Held before opening: system-wide rule, own-site hold, held systems | Never reaches needs_help; stays queued or set out | **external** (SmartRecruiters 104) or **genuine consent / owner setting** (own-site, Ashby, BambooHR, JazzHR) | queue of 168: SmartRecruiters 104 |

Reading: on 1 Dec the engine's own defects accounted for 4 of the 24 stops in the timed round; 13 were
human checks (external), 7 need the owner's authorisation (UKG). Missing candidate knowledge is the
largest standing class (265) and only the person can clear it.

## 9. Operation Breakthrough: consolidated handover (1 Dec 2026, 4:50 PM ET)

Six states are kept apart: code exists, connected, configured, tested
(isolated), deployed (on main, or published by Lovable), production proven
(with a run id).

### 9.1 Completed and on main (release A, `69d5e95`)

Certified on that exact commit: checks 46746109593 (Node 20 and 22),
loadtest 46746115045, and e2e 46746120492 with the stop-at-submit,
cap-at-submit, start-stop and killed-mid-submit scenarios (4 of 4).

| Item | State | Evidence |
|---|---|---|
| Critical `lov_finding_78e9fe5431274fd8`: outreach sends suspended | on main, effective at once | 7ca6c63, 20:35 UTC, before the 20:41 scheduled run |
| The fix: `src/lib/outreachgate.ts` + route + a separate `OUTREACH_SEND_KEY` | on main, tested; **not published**; rescan pending | brk/out: checks 46740107022, e2e 46740157408 |
| 64 database advisor findings classified; 12 search paths pinned (migration #21) | on main; the migration is not applied | docs/SECURITY-ADVISORIES.md; loadtest/advisories.test.sql |
| Identifiers inside free-text evidence redacted (also when shown) | on main, tested | formstate.mjs `redactInside`; appevidence.ts |
| Mailbox reconciliation: two rejections for one application now settle in one run | on main, tested in isolation; **not re-run in production** | mailreconcile.mjs `planSettled`; e2e 46740403682 |
| 10 of the 17 never-run panel tests wired into e2e.yml | on main | loadtest/e2e/paneltests.mjs |
| This audit (sections 1–8) | on main | — |

### 9.2 Certified in part, not on main (release B, branch `brk/int2`, `cda897d`)

Release A plus the throughput fixes. checks 46747262579 passed. e2e
46747268787 was still running at the deadline. **Ship to main only if that
e2e passes** (fast-forward `cda897d`); otherwise it stays on the branch.

- **Pinpoint:** pick-one lists drawn over hidden selects are now read and
  operated (`drawnpick.mjs`).
- **Decline answers:** a decline on file is never read as a "No". Before,
  it could select "I am not a veteran".
- **Paylocity:** "how did you hear" is answered with the posting's actual
  source, or left for the person (`paylocity.mjs`).
- **Still open:** Pinpoint's `application[process_information]` item
  (likely a consent box) is not handled, so a Pinpoint application may
  still stop one item short.

### 9.3 Production proven today

- **The lane fix works.** apply 46729012098 (timed): the "other" lane tried
  24 postings; before the fix it tried 0. Owner's "queued: claimable" fell
  from 204 (verify 46692452587) to 19 (verify 46743168142).
- **Submission evidence:** 2 rows kept on real presses (apply 46725771216,
  46729012098).
- **Lovable's publish:** live marker `2026-12-01-02799868df06` (verify
  46743168142), with the 16 interface changes and migrations #19 and #20.
  Main is newer (release A), so the live build is "behind" until the next
  publish.
- **Applications sent on 1 Dec: 0.** The owner's 173 queued and parked
  postings stand as follows (verify 46743168142):

  | Held by | Count | Whose |
  |---|---|---|
  | Missing candidate information (the one-time answers) | 377 | the owner's |
  | SmartRecruiters employers resting after real human checks | 94 | external |
  | Set out by a rule | 68 | owner settings (Ashby / JazzHR hold) |
  | Programming defect | 55 | **internal: the largest remaining class**; the first item for the next session is to break this class down by note |
  | Genuine human check | 42 | external |
  | Submit pressed, unconfirmed | 33 | never resent |
  | Claimable | 19 | — |
  | Authentication | 17 | — |
  | UKG signed-in only | 12 | owner decision |

### 9.4 Outstanding, in priority order (for Opus or Codex)

1. **Publish and rescan.**
   - Lovable: publish main; apply migration #21 with the prompt in
     brk-sec.md; run the deep scan again.
   - Sends stay off until the owner sets `OUTREACH_SEND_KEY` in both the
     panel and GitHub.
   - Review the 20 stored outreach recipients of the last 30 days row by
     row. Rotate `ENGINE_API_KEY` if anything is unexplained.
2. **Throughput.**
   - Ship release B if its e2e passes.
   - Break down the 55 "programming defect" holds.
   - Pinpoint's consent item.
   - UKG account creation: the one authorized test, then the switch.
   - The owner's one-time answers (377 postings wait on candidate
     information).
3. **Scoped engine credentials.** Design in docs/ENGINE-CREDENTIALS.md;
   locally tested draft in docs/drafts/ (40 of 40 identity answers
   unchanged when nothing is provisioned). Not shipped: about 60 scripts
   read the owner sign-in, and the change rewrites the two functions every
   row rule calls. Until then the owner's login can act as any member
   (P1).
4. **Equality residue.** The review band is sent for the owner only (E2).
   The owner runs first unless `FORUSERS_FAIR` is set (E3). `MODEL_PACE`
   is off.
5. **Mailbox.** Re-run `mail.yml audit=mailreconcile-apply
   confirm=apply-mail-reconcile` once on main; expect about 2 "rejection
   filed" and a read-back of DONE.
6. **Real-user acceptance on the live site**, as owner and as a member, on
   mobile and desktop. Not done: the site is unreachable from the build
   machine.
   - Journey scripts are in apx-ux.md; the 9 signed-in security checks are
     in apx-sec.md §5.
   - "Unlimited" persisting, and chosen limits being preserved, are tested
     in isolation only (`loadtest/dailycap.sh`).
7. **Tests.** The 7 mock-mail tests need the `cmp_tpl2` template in CI;
   steps are in brk-req.md.
8. **Sections 3, 4 and 7** list every other gap: disconnected code,
   unreachable switches, the `CATALOGUE_GROWTH` default, verify.yml
   unscheduled, swallowed writes.

### 9.5 Acceptance statement

- **Not ready to expand access.**
- A Critical finding is fixed in code but not yet published or rescanned.
- Throughput is restored up to the form (postings are claimed), but no
  application was confirmed sent today.
- The requirement counts in section 2 stand: 20 of 167 are fully proven in
  production.

## 10. Final Execution Closure and the security supplement (2 Dec 2026)

Release: branch `cl/int`, certified head `d7adbe9`. It contains main `5832f19` plus the Zero Blockers integration and four new branches:

- **cl/rel:** closed-loop form read-back, the legal guard and holds-report fixes.
- **cl/ans:** answer coverage.
- **cl/sec:** engine login, trusted evidence and the audits.
- **cl/acc:** logins held until approval.

Certification of `d7adbe9` covers checks, loadtest and e2e with every scenario and every migration. Its results are recorded in 10.6.

Status words: built / isolated (tested off production) / on main / published / proven in production.

### 10.1 Closed loop: a settled answer is never proof the form holds it

**Built, isolated:**

- **Read-back.** `formverify.mjs` reads every field back from every frame after each screen: native lists, react-select and drawn lists, radio groups, tick boxes, text, dates and phone numbers. It also reads custom drop-downs on every adapter, including Workday prompts and Oracle lists.
- **Repair.** A field that lost its value is re-entered once, by another way, and read again.
- **Hard gate.** `beforeFinalSubmit` runs `formReadBack` before `begin_submit`, before the press mark and before the outbound and human-check checks. If a required field is empty, or an entered answer did not stay, nothing is pressed or recorded: the posting becomes needs_help/incomplete with each item named.
  - Every press goes through it. `begin_submit` is called in one place only (unit check).
  - `assessrun.mjs` bypassed the gate; it is now gated.
- **Two shared root causes fixed:**
  - A required native list was read as answered from a neighbouring list (the e2e 46764767219 press).
  - React-select's prefixed `select__single-value` was not recognised. This caused production's "country country country phone" on every Greenhouse stop.
- **Evidence:**
  - Selftest "readback": fin/int sent a form with an empty required list; cl/rel parks it. Greenhouse phone country: fin/int stops as production did; cl/rel sends it once.
  - e2e scenario `released-unfilled`: 10 postings released with an unfillable prior-employment box. 0 were pressed and 0 received; all 10 were needs_help naming the question. The 10 ordinary postings were each sent once, every one read back before Submit.

### 10.2 Legal guard (a legally significant guess removed)

- **Found by agent ANS's parity probe.** The applier's last resort answered "Yes" to "Have you ever worked for X?". `defaultYesNo` took the employer's first word and searched the whole resume for it: "Fixture Labs" matched the person "Sam Fixture", and "Example Freight" matched an email address.
- **Fix: `legalguard.mjs`.** Prior employment, sponsorship, citizenship, work authorization, criminal, clearance, termination, restrictive agreements, conflict and self-identification are never answered by a default, by a resume word search or by a list's first line.
- **Proof.** Selftest "answering": fin/int answers "Yes" and cl/rel leaves the question to the person (70 of 70 pass). fin/int's Workday work-experience fixture had passed only on that guess.

### 10.3 Answer coverage (agent ANS)

- **Written questions.** The 12 written questions filed as errors are now inside the pass. They are answered from the person's own resume lines, released once only, and only when nothing was sent.
- **Other citizenship** is answered from the `other_citizenship` statement, and only where the citizenship on file is the one asked about.
- **Held-out set: 53 cases, 18 resolved, 0 wrong (0 legally significant).**
  - With `ZB_FIELD_RELEASE=1`: 24 resolved.
  - ENG's held-out set: 18/18. heldout.mjs: 200/200.
- **The 27 unresolved cases of the original 37:**
  - 18 are the person's own facts.
  - 9 are withheld by design.
  - 0 are avoidable intelligence failures.
- **Applier side.** The applier now reads `review_marks.at`, so the strict group prior-employment wording is filled (e2e: 3/3 "No").
- **Still withheld:** the new family wordings, which failed e2e 46774755476 (released, not filled), and profile-field releases (`ZB_FIELD_RELEASE`, off). The `resolve-all-release` scenario tests the latter.

### 10.4 The 39 programming defects (holds report, audit run 46776117059 on main, read-only)

The watchdog reported 55. 32 more were reclassified as external: the portal's own unseen check (Eightfold 18, Oracle 8, iCIMS 6).

| Class | Count | State |
|---|---|---|
| A. Workday "No submit button … no buttons; 0 boxes", plus 1 Eightfold | 12 | **fixed, isolated** (`blankscreen.mjs`: wait, reload once, wait; selftest "workday late": fin/int fails as in production, cl/rel sends once) |
| A'. Workday "only Settings/English/address buttons" | 2 | open (not reproduced) |
| B. "Gave up after 420 s" | 5 | Workday 3 **fixed** (`phasecap.mjs`: sign-in bounded at 180 s; give-ups name the step); Greenhouse 1 and Paylocity 1 open (the step marker will name them) |
| C. Greenhouse custom Yes/No and multi-select questions (one employer) | 7 | covered by the gate; questions named for the person; production cause not reproduced |
| D. "Never reached a form" | 4 | Workday 2 fixed by the same wait-and-reload (no fixture); Greenhouse 2 open |
| E. Oracle | 3 | 1 covered by the gate (unproven on Oracle's markup); 2 open |
| F. Other | 4 | 1 covered by the gate; SuccessFactors registration 2 open; iCIMS detached frame 1 already handled |

- **iCIMS "Please Enable Cookies"** is not caused by the browser. A cross-site frame's cookies are kept, as in Chrome. The next step is one rehearsal on an iCIMS posting that prints the outbound guard's per-host tally.
- **Not built:** degree and end-date filling, state/country and first/middle-name fixtures. The gate names any of them that are left empty.

### 10.5 Security supplement (deep scan of 6c993ac: three Critical findings, one retained Warning)

| Finding | Fix | State |
|---|---|---|
| C1. Pre-approval account creation (`access/request.ts`) | `accesshold.server.ts`. A login made by the access door is held (Auth ban) from creation until approval, and held again if the owner denies or revokes it. `decideMember` applies the change at once; the scheduled tick's `syncHolds` catches every other path and every login made before the fix. The owner, logins with no request row and bans made elsewhere are never touched. | built, vitest 8/8 (mocked Auth), checks pass. **Email ownership is still unproven: owner decision I11 (needs an Auth mail path).** |
| C2. Fabricated confirmation emails (`emails`, `sync_job_from_email`) | Migration #24 `20261209100000_trusted_evidence.sql`, `ap_trusted_writer()`. A member's own API session cannot insert mail or change its content or filing. The status trigger runs only for trusted writers, so a replay moves nothing. | built; `loadtest/trusted-evidence.test.sql`: 19 fabrications allowed on fin/int, 19 refused on cl/sec; a legitimate receipt still confirms |
| C3. Scores and queue (`jobs`, `route_scored_job`) | A member cannot write `applied_at`, `submitted_at`, `confirmed_at`, `confirm_state`, `send_hold`, `submit_confidence`, `user_id`, or move status into or out of applying/applied/interview/offer/rejected. `route_scored_job` routes only postings waiting on their score. | built, same test. The panel's only status write ("skip") still works. Owner and member capabilities stay equal because the engine does the trusted writes for everyone. |
| Booking Warning (retained) | Migration #22 is live; Lovable verified the exploit is refused. #24 lets a member only stop or cancel, never set the time or the press. BK001 is kept. | built |
| Systemic audit | Inventory of every privileged trigger and function that reads member-writable columns; see `docs/completion/cl-sec.md`. | done |

Other Priority 5 items:

- **Engine login.** The engine-login scenario failed because the probe's answer was masked by the runner's log filter. It now travels on fd 3. e2e passes engine-login, start-stop, resolve-all and held-fact.
- **Portal password.**
  - Window: 27 Nov 02:41 UTC to 1 Dec 22:48 UTC.
  - A member could read it back in Settings.
  - No evidence it was ever logged.
  - It is now never the panel password, in any round.
- **Read-only audits** (`secaudit.yml`, main only):
  - `check=portal`: run **before** the password rotation;
  - `check=outreach`: the 20 historical messages;
  - `check=provenance`;
  - `check=booking`.

### 10.6 Certification of the exact release candidate

Release candidate `d7adbe9`, isolated and synthetic. Nothing here is proven in production.

- **checks 46794841648: success.** Applier on Node 20 and Node 22, the full fixture selftest, window and panel.
- **loadtest 46794844858: success.** Includes `trusted-evidence.test.sql` (19 of 19 fabrications refused) and `booking-steps.test.sql`.
- **e2e 46794848024: success, 16 of 16 scenarios passed, with every migration applied:**
  - ai-quota, signin-refused, session-expired, start-stop, key rotation, backup-restore, fair-share, repeated rounds
  - stop-at-submit, cap-at-submit, uncertain-after-submit, killed-mid-submit, signal-at-submit
  - held-fact, resolve-all, released-unfilled (0 pressed, 10 read back)
- **The engine-login scenario** passed on cl/sec with the same code: e2e 46772602611 and 46776428334.
- **ZB_FIELD_RELEASE stays off.** Scenario `resolve-all-release` (cl/rel 649eb16, not in this release; e2e 46796594850) shows that with the switch on, a residence question is released but the applier does not enter it. The read-back gate held all 5, and nothing was sent. Continuation: make the applier enter profile-field answers (`applierAnswer` → `fieldAnswer`), then re-run that scenario.

### 10.7 Production accounting (Priority 6)

- **The two applications the counter reported** are real Oracle submissions. Round 46576443947, lane `apply (oracle)`, about 04:40 UTC on 1 Dec, which was 11:40 PM ET on 30 Nov.
  - Oracle's own check showed no required field open.
  - The final Submit was pressed once each and the outcome was "applied".
  - They are not duplicates or miscounts. Employer receipts have not yet been matched in the logs.
- **The counter's day.** `applications_today()` counts from `date_trunc('day', now())`, the UTC day, while the panel shows New York time. Between 7 PM and midnight ET the panel's "today" is the next day. This is a display defect; the fix is to count by the person's time zone.
- **"of 300".** This is the owner's stored `search_config.daily_cap = 300`, the owner's own setting. NULL means no personal limit, and the code has no limit of its own. It was not changed.

### 10.8 Remaining, with reasons

- **Facts only the person can give:**
  - prior employment, about 208 postings;
  - sponsorship, about 51;
  - citizenship, about 14;
  - addresses without a confirmed row, 10;
  - the one-time checklist in `docs/ONE-TIME-CHECKLIST.md`.
- **Owner decisions:**
  - email-ownership proof for access requests (I11);
  - UKG and ADP signed-in boards (20 postings);
  - Ashby and JazzHR handed over at Submit (47).
- **Open defects:**
  - holds classes A', B (2), D (Greenhouse 2), E (2) and F (SuccessFactors 2);
  - degree, end dates, state/country and names;
  - iCIMS rehearsal;
  - the counter's time zone.
- **Not proven in production:** everything in sections 10.1 to 10.5, until it is merged, published and measured.

### 10.9 Production evidence after deployment (main 40da407, 2 Dec 2026, read-only unless stated)

**Security audits** (`secaudit.yml` runs 46806562160, 46806603716, 46806685807, 46806770812):

- **Portal password.**
  - Members' portal accounts holding the owner's panel password: 0 (one approved member, 0 accounts).
  - The owner's own accounts holding it: 17 of 162 (9 before the window, 8 inside). These are the owner's own; the risk is reuse at 17 employer portals.
  - Rotation is due: change the panel password, end other sessions, update `APPLYPILOT_PASSWORD`, then change or reset those 17.
- **Outreach.**
  - 20 notes recorded as sent, all to the employer's own site for the sender's own application.
  - 14 are authorized by today's rules. 6 were sent for applications never submitted: an accuracy defect, not an exposure. Today's rules refuse them.
  - Attachments were not stored, so they cannot be checked.
  - No third-party recipient, so no rotation is needed for outreach.
- **Provenance** (signs, not proof; nothing changed).
  - Member: 7 receipts, 0 signs.
  - Owner: 226 receipts. 17 are older than their application, 11 are confirmed without a receipt, and 24 are marked sent with no press record, likely by hand or from before press marking existed. These are for the owner to review.
- **Booking.** No request is in state "requested", so this run proves nothing. Lovable's live regression after #22 is the evidence.

**Answer backlog** (`audit.yml only=answers` run 46807497146):

- 428 answer-blocked owner postings. That was 377 at the start of Zero Blockers; new rounds have parked more since. The member has 0.
- 996 questions, 389 unique, 280 unique underlying facts.
- Next pass releases 1; 416 stay blocked, and 11 are misfiled.

| Class | Postings |
|---|---|
| Prior employment at this employer | 229 |
| Our faulty parsing | 124 |
| One-off | 72 |
| Several conditions in one question | 42 |
| Sponsorship | 60 |
| On record, not taken | 16 |
| A relative at the employer | 16 |
| Previous employer's address | 11 |
| Citizenship | 10 |
| Standing, not authorized | 9 |
| Work authorization | 7 |
| Restrictive | 7 |
| Age | 6 |
| Self-ID | 5 |
| Conflict | 4 |
| Withheld profile fields | 3 |

- **Why the prior-employment postings stay blocked:**
  - 250 wait on the complete-history statement, which is not confirmed.
  - 137 use a wording the deduction does not read (withheld until the applier fills it; e2e).
- **Why the parsing postings stay blocked:** 117 have a wording cut short, with no whole wording on record (our defect).
- **Estimated effect of the person's confirmations:**
  - the complete-history statement alone frees 47;
  - sponsorship 10;
  - all five facts together 60.

**Resolve All** (repository_dispatch resolve, run 46809686346, writes):

- 428 postings read. 996 questions, of which 23 were settled.
- **1 posting released** (1 of 1 releasable).
- 281 items left for the person.

**Production outcome to measure next:** whether the released posting is attempted and sent in the next rounds, and how the gate and blank-screen fixes change the Workday and Greenhouse stop classes. This is not yet measured.

### 10.10 The three largest remaining blockers, by postings

1. **Prior employment: 229 postings.** It needs the person's complete-history statement (owner action, about 47 postings alone), plus the applier filling the family wordings before they may be released (137).
2. **Our parsing: 124 postings.** Stored notes cut question wordings short, so the pass cannot match them. Continuation: record each required item's whole label (cl/rel noted the older check names items from a cut-down label), then requeue those postings once, so the next visit stores the whole wording.
3. **Sponsorship: 60 postings.** This is the person's own answer, given once.

## 11. Renaissance (2 Dec 2026, branch `ren/sys`): what is in effect, verified again

Method: every row of section 2 recorded PROVEN (19 of the 164 rows that carry a class), and the rows this
operation touched, checked from the code, the workflow that starts it, and the newest run on main in GitHub's
record (read 18:35 UTC, 2 Dec; no production workflow was started). The whole trace is `docs/SYSTEM-MAP.md`.
A row is PROVEN here only where a run on record shows the behaviour itself.

**One finding changes how every row reads.** GitHub's record of runs is being deleted at about 28 hours
(SYSTEM-MAP B1: run 46576443947 of 1 Dec 04:40 UTC, cited in section 9, answers 404; the oldest run on record
is 1 Dec 14:44 UTC). So a "production evidence" cell older than a day can no longer be read by anybody. Those
cells are not wrong; they are unverifiable. What deletes the runs is not established (nothing in the repository
does; `cleanup.yml` last ran on 25 Nov). Until it stops, evidence has to be kept where it survives: the
database (the alarm's day-by-day line, section 11.3) and this document.

### 11.1 Reclassifications

| Row | Was | Now | Why (evidence) |
|---|---|---|---|
| N2 NJ-first allocation | PROVEN | DISABLED | lives in `natcat.mjs`; `natcat.yml` has been in `held_for_db_load` since 1 Dec and has one run on record (46674976254, by hand, 23 seconds). Restored on this branch, pending its measured run |
| W12 Production endurance | PROVEN | UNPROVEN | `endurance.yml` has only GitHub's own timer (Sunday 07:43 UTC), is not on the clock, and has no run on record; the audit's own section 3.5 shows that timer fires rarely |
| FA1 Live build equals main | PROVEN | UNPROVEN | last checked by `verify.yml` 46743168142 (1 Dec 20:55); main has moved twice since (`d7adbe9`, `5534e6f`). A `verify.yml` run settles it |
| FA2 All migrations applied | PROVEN | PARTIAL | true to #22 (Lovable `5869497`); #23 and #24 are on main and not applied (by instruction, section 10.5); #25 (`20261210100000_person_day`) is new on this branch |
| AA2 Resolve All | UNPROVEN | UNPROVEN (was disconnected from any timer) | `answers.yml` ran once on record (46809686346, the button). On this branch the clock starts it every 6 hours; not in effect until merged |
| PR4 Held jobs restored | PARTIAL | PARTIAL | five of seven restored on main; the last two restored on this branch, each its own commit, each to be merged only after one measured run (SYSTEM-MAP section 9) |
| L1 Employer monitor and root cause | DISABLED | DISABLED | `resolve.yml` held; as PR4 |
| W27 Telemetry and daily reporting | PARTIAL | PARTIAL | `MAINT_SAVE` still 0; the day's counts are now kept by the alarm whatever that switch says (on this branch) |
| W16, W24, G8 | DISABLED | DISABLED | `MAINT_SAVE`, `WATCHDOG_SAVE` are repository variables, still 0: the owner's |
| 3.5 "audit.yml on a timer" | wired | REGRESSED (fixed on this branch) | the timed audit fails in seconds whenever a round is running (46846733530, 2 Dec 09:00), which is most hours, and mails the owner each time. On this branch it waits for a gap |
| 3.1 "modules nothing invokes" (pre-flight P3-B) | 11 | 3 were truly uninvoked | eight are imported by `unit.mjs` and run on every push; `archivebench`, `fallbackaudit`, `lifecycleaudit` (and `assesslane.e2e`, by a runner) are wired on this branch, and a unit check keeps it so |

### 11.2 The 19 PROVEN rows, one by one

| Row | Today | Evidence read today |
|---|---|---|
| O3 STOP honoured | PROVEN | round 46933481608 (17:29 UTC): "Autopilot is off — nothing will be applied to" in each lane of the person whose switch is off |
| O11 Free AI only | PROVEN | same round: "every free model is at its limit; nothing more is asked of them for 5 min" (no paid path is taken) |
| DB1, W4 One sign-in a round | PROVEN | same round: every child "0 sign-in(s), 0 refresh(es)"; 80 calls, p95 132 to 153 ms, 0 of 5xx |
| PR1 Breaker and budgets | PROVEN | clock 46933465743: "breaker: closed: the database answers (898 ms)"; the gate ran first in the round |
| W19 Release registry | PROVEN | release 46806559197 (2 Dec 03:59, push, success) |
| C13 Web archive index | PROVEN | crawl 46931271716 (2 Dec 17:04, started by the clock, success) |
| O2 Never twice, O9 Never bypass a human check, A4, B7, DB2 | PROVEN, not read again today | wiring verified in code (`submitgate.mjs`, `humangate.mjs`, `fitwrite.mjs` in `measure.yml`); the cited runs are from 1 Dec and are at or past the 28-hour edge |
| H1, CM11 | PROVEN, not verifiable from here | the panel's own (Lovable's publish `5869497`; two evidence rows) |
| W1 | n/a | a document, not a behaviour |
| N2, W12, FA1, FA2 | reclassified | 11.1 |

### 11.3 Counts (the 164 classed rows of section 2)

| Class | Section 2 as written | After 11.1 |
|---|---|---|
| PROVEN | 19 | 15 (7 read again today from a run on record; 5 by wiring only; 2 the panel's; 1 not a behaviour) |
| UNPROVEN | 36 | 38 |
| PARTIAL | 38 | 39 |
| DISABLED | 12 | 13 |
| DISCONNECTED | 6 | 6 |
| MISSING | 23 | 23 |
| INCORRECT | 9 | 9 |
| REGRESSED | 1 | 1 (plus the timed audit, 11.1, fixed on this branch) |
| EXT | 8 | 8 |
| OWNER (awaiting user) | 12 | 12 |

Too few rows were re-read to say more than this: of 19 rows called proven, 7 could be shown from a run that
still exists. That is a statement about the evidence, not about the code.

### 11.4 Section 10 against today

| Item | Today |
|---|---|
| 10.5 Migrations #23, #24 | on main, not applied. Verified in isolation on the production structure in both orders, each twice; #24 alone installs nothing. Owner and member compared under #24 (`loadtest/capability-equality.test.sql`): equal service; the owner's own session can still write what a member's cannot (SYSTEM-MAP section 7) |
| 10.7 Production accounting | "today" by the person's own zone: built (migration #25), isolated test, not applied. Provenance signs: explained from code, breakdown added, the audit's one-page read fixed; not yet run in production |
| 10.9 Production evidence | the run ids of 2 Dec 04:00 to 04:30 UTC are past the 28-hour edge by 3 Dec 09:00 UTC |
| 10.10 Blockers | unchanged; the owner has confirmed sponsorship (rounds now hold 3 facts, not 4) |

### 11.5 Built on this branch, by the completeness standard

| Change | Implemented | Integrated | Configured | Realistically tested | Backlog recovery | Regression check |
|---|---|---|---|---|---|---|
| The pass on the clock; main-only turns; hold reasons; backup wake seen | yes | watch.yml, answers.yml | nothing to set | the clock's own script run with a stand-in GitHub (5 cases); not in production | n/a | unit (4 checks) |
| Restore resolve, natcat | yes (2 commits) | watch.yml | - | **needs its measured run each** | n/a | unit (hold list) |
| Production alarm, kept history | yes | health.yml | none (uses `panel_summary`, already live) | isolated stack end to end (`loadtest/ops/watch.mjs`, 21 requests for 2 people); not in production | first run reads 30 days back | unit (6 checks), e2e ops step |
| cleanup.yml guard | yes | - | - | its own script with a stand-in | n/a | unit |
| Today by the person's zone | yes | migration #25 | **Lovable must apply** | isolated SQL test; applied twice | n/a | loadtest.yml step |
| Provenance breakdown, paged audit | yes | secaudit.mjs | - | unit only; **needs one production read** | n/a | unit (2 checks) |
| Uninvoked modules | yes | audit.yml, e2e.yml, storagebench.yml, unit | - | assesslane 21 of 21 isolated; archivebench run locally | n/a | unit (2 checks) |
| Timed audit waits | yes | audit.yml | - | shell syntax only | n/a | wfcheck |
| watch.yml length limit | yes | wfcheck.mjs | - | the failing file reproduced the failure on GitHub twice; the fix pushed clean twice | n/a | unit, wfcheck |

## 12. Renaissance: production after deployment (2 Dec 2026, main `b58088e`)

- **Gate hotfix in effect.** After `048d197`, `quick`, `tailor`, `health`, `tick` and `answers` ran green on
  main (22:06 UTC) and `checks` passed on the hotfix. The next hourly application round had not yet run when
  this was written; its result is the first thing to read.
- **Answers audit 46976333790 (read-only, 21:37 to 22:06 UTC).**
  - 516 answer-blocked owner postings (428 on 2 Dec morning; rounds keep parking). 1,290 questions, 461 unique.
  - By the layer at fault (items / postings): recognition 457 / 311; the person 561 / 373; read-back 155 / 115;
    answer 54 / 44; fill 25 / 22; release 2 / 2.
  - Prior employment no reader recognises: 53 distinct wordings on 150 postings. By the gate they fail: more
    is asked after the question 64; a word outside how, when and in which capacity 44; the employer is not
    named 29; outside what the complete-history statement covers 14.
  - One-off: 73 distinct on 91 postings. Several conditions in one: 32 distinct on 44 postings.
  - The 145 masked wordings are kept in `loadtest/heldout/production/wordings-2026-12-02.txt` (employer and
    names masked by the audit) as the source for the production-derived benchmark.
- **Resolve All (answers run at 22:06 UTC, writes).** 516 postings read; 1,290 questions, **26 settled; 1
  posting released**; 324 items left for the person. **Unchanged in effect from before the release:** the
  release fixed agreement and entry, not recognition, and the person's one-time answers are still open.
- **Not yet read:** the holds audit (day-by-day history), a production round on the release.
- **Largest remaining levers, by postings:** the person's answers (373); recognition of wordings (311, of
  which prior employment 150); read-back stops (115: required fields named empty at the gate, to be traced
  per control).

## 13. Assurance (2 Dec 2026, branch `asr/life`, read 22:35 to 23:20 UTC)

Every row of section 2 (167 rows; section 11 counted the 164 it could class) and every item added since, in
exactly one class. The classes, used exactly:

- **proven in production**: seen in a production run that is still on GitHub's record; the run is named.
- **deployed unproven**: on main and reached by a starter; no production run on record shows the behaviour itself.
- **certified awaiting deployment**: passes its isolated certification and waits for Lovable (publish or a
  migration) or for the merge of the branch named.
- **requires the owner**: a decision, a setting, a secret or an answer only the owner or the person can give.
- **externally blocked**: another party's rule or system, or the zero-cost rule.
- **unfinished**: with the exact next step.

How to read it. A row is "proven" only from a run read during this operation or named in section 11.2; where
that was wiring only, it says so. Rows not touched by this operation keep section 2's finding and are classed
from it: that is a statement about the evidence on record, not a fresh investigation of each. No production
workflow was started for this section. Synthetic results are never called production.

### 13.1 Counts

| Class | Section 2 rows (167) | Added since (23) | All (190) |
|---|---|---|---|
| proven in production | 25 | 6 | 31 |
| deployed unproven | 39 | 7 | 46 |
| certified awaiting deployment | 8 | 7 | 15 |
| requires the owner | 28 | 2 | 30 |
| externally blocked | 13 | 0 | 13 |
| unfinished, with its exact step | 54 | 1 | 55 |

Of the 167: 25 proven is not "25 of 167 work". 39 more are on main and simply have no run on record that shows
them, in a record that holds one day (row L1). The 54 unfinished are the true remainder of code work; 12 of them
are another row's step ("as W2", "as S2", "as O13").

### 13.2 Every row of section 2

| Row | Requirement | Section 2 | Class now | Evidence, or the exact step |
|---|---|---|---|---|
| O1 | Apply unattended on employer sites for each approved person | PARTIAL | requires the owner | 0 sent on 2 Dec (round 46983934974 (2 Dec 22:20 UTC, main `3332970`): "0 of 300 sent today"); the largest hold is the person's one-time answers (373 postings: 3 facts, 4 statements, 2 consents). Recognition and read-back are W2 |
| O2 | Never send the same application twice; never resend an uncertain one | PROVEN | proven in production | as section 11.2 (wiring; `submitgate.mjs`); round 46983934974 (2 Dec 22:20 UTC, main `3332970`): "submit gate: 0 pressed (each written down before the press)" |
| O3 | STOP (autopilot off) honoured at once | PROVEN | proven in production | section 11.2; alarm run 46981440858: the second person "autopilot off; tried 0 in 0 round(s)" |
| O4 | Daily cap per person | UNPROVEN | deployed unproven | no day has reached a cap since it became optional; isolated `capability-equality` engine step "is granted the press" |
| O5 | Geography and preferences kept (radius, state, remote only, types) | UNPROVEN | proven in production | round 46983934974 (2 Dec 22:20 UTC, main `3332970`): "queue within 28 mi" by system with 0 beyond; "skipped because" names the radius ("37 mi away (limit 25)") and "outside the United States": the person's rules are applied, not overridden |
| O6 | Per-person isolation (RLS) | PARTIAL | certified awaiting deployment | migrations #23 and #24 (certified here twice in order: identical schema, functions, policies, triggers); then the engine login is the owner's to provision |
| O7 | Never guess legal / sensitive answers; provenance kept | UNPROVEN | deployed unproven | safeguard on main (`c74cfc0`, `legalguard.mjs`); round 46983934974 (2 Dec 22:20 UTC, main `3332970`) shows facts held, not guessed ("default facts held for the person's confirmation: 3"); no sent form read back today |
| O8 | SSN and DOB never typed | PARTIAL | unfinished | step: in `evidence.mjs`, strike a 9-digit SSN shape from free-text values before `application_evidence` is written; unit check with three shapes |
| O9 | Never bypass CAPTCHA / human checks / login walls | PROVEN | proven in production | section 11.2; round 46983934974 (2 Dec 22:20 UTC, main `3332970`): "employers whose portal asked for a human check three times in three days, resting: 8" |
| O10 | Submission verification and receipt matching | PARTIAL | unfinished | step: `verify.yml` has no timer and fails while the published panel differs from main; after Lovable publishes, add `verify.yml|24|-|9` to the clock's list (one line) and read its first run |
| O11 | Zero mandatory cost; free AI only | PROVEN | proven in production | section 11.2; tailor 46981460775: "every free model is at its limit; nothing more is asked of them" |
| O12 | Public logs carry counts only | PARTIAL | unfinished | step: `verify.yml` lines 69 to 88 pass `secrets.APPLYPILOT_EMAIL` to branch runs (read-only fence only); give them the `github.ref == 'refs/heads/main' && ... || ''` form `health.yml` uses, and move certification reads to the isolated stack |
| O13 | Assisted mode (extension, "apply yourself") | PARTIAL | unfinished | step: A6 / H7 (the extension's resume after a cleared check is called by nothing): wire `loop()` or delete it; Lovable publishes the zip |
| O14 | Up to 30 approved people | UNPROVEN | deployed unproven | isolated to 30 people (e2e 46955364373); production has 2 |
| M1 | Assessment lane (permitted tests only) | DISABLED | deployed unproven | by hand only, by design (permission per test: `assessagent.server.ts` stance and evidence; vitest `assess-permitted.e2e`, `assessagent` pass here); `assess.yml` has no run on record |
| M2 | Catalogue growth, saving off by default | INCORRECT | deployed unproven | the tracker's claim was wrong (saving is on by default); natcat restored to the clock after measured run 46947960724; what it saved was not read here |
| M3 | Outcome analytics | UNPROVEN | deployed unproven | `outcomes.mjs` feeds `audit.yml` (daily), `effectiveness.mjs` and `cohorts.mjs` only in `verify.yml` (by hand): no production figure today |
| M4 | Written answers checked for unsupported terms (B9) | UNPROVEN | deployed unproven | on main; tailor 46981460775 shows the same check on resumes ("unsupported unit(s)"); written answers not read today |
| M5 | Speed: empty lanes stop early | UNPROVEN | proven in production | round 46983934974 (2 Dec 22:20 UTC, main `3332970`), lane oracle: "verdict: 0 sent of 0 tried - nothing was waiting in this lane" in a 564-line log |
| M6 | More applicant systems (mx-systems) | PARTIAL | unfinished | step: A13 (owner), A14 (external), A15 (no applier: Dayforce, Paycom): agent EXE's continuation table |
| S1 | Synthetic benchmark to 30 people | UNPROVEN | deployed unproven | synthetic only, by definition (e2e 46955364373) |
| S2 | Mock candidate journey | DISCONNECTED | unfinished | step: the 7 mock-mail tests into `e2e.yml` through `loadtest/paneltests.mjs` (agent EXE owns the file) |
| S3 | CMS source | EXT | externally blocked | the source's own terms |
| S4 | Resume modes C (ChatGPT sign-in) and D (own key) | OWNER | requires the owner | the person's own sign-in or key |
| R1 | In-house-first tailoring | UNPROVEN | proven in production | tailor 46981460775 (2 Dec 22:06): "tried 30 ... modelAsked 7, keptInHouse 6, inHouse 23": the in-house page first, the model asked only where it fails a check. What was attached at send is row L13 below (the tailored page was replaced by the person's own) |
| R2 | DOCX | UNPROVEN | deployed unproven | on main; no DOCX upload read in a round today |
| R3 | Exact resume version recorded per application | UNPROVEN | deployed unproven | on main; the record kept "own, none passed" for every application read today (row L13) |
| R4 | Resume parser accuracy | UNPROVEN | deployed unproven | isolated benchmark only |
| R5 | Resume A/B per person | MISSING | unfinished | step: not buildable on today's data (too few outcomes a person); when `cohorts.mjs` shows 30 outcomes an arm for one person, add the comparison there |
| L1 | Employer monitor and root cause | DISABLED | proven in production | resolve restored to the clock after measured run 46955471179 (452 calls, 0 of 5xx, 28 careers systems found); clock 46981395354 lists it "not due" |
| L2 | Universal reader for unknown forms | PARTIAL | requires the owner | the fall-back reader is a trial in the owner's round (`AGENT_TRIAL_PEOPLE`): the owner's decision to widen |
| L3 | Scale switches | DISABLED | unfinished | step: G9 dynamic runaway bound (`scale.mjs`), then the switches |
| L4 | Opportunity expansion (WS15 / C6) | MISSING | unfinished | step: not started (C6) |
| AA1 | Answer intelligence: one-time answers reused | OWNER | requires the owner | the eight confirmations |
| AA2 | Resolve All | UNPROVEN | proven in production | answers 46981508487 (2 Dec 22:06): 1,290 questions, 26 settled, 1 released (section 12). The clock's own start of it is wired and seen deferring ("answers.yml: waits, an application round is running", clock 46981395354); a clock-started pass is not yet on record |
| AA3 | Old fallback audit in sent applications (slot b) | DISCONNECTED | deployed unproven | wired into the daily `audit.yml` (ren/sys); the timed audit now waits for a gap; no timed run on the release yet |
| AA4 | Questions stored whole | UNPROVEN | deployed unproven | on main (three cut sites removed); no parked note read back today |
| AA5 | Parked with no question (B6) | MISSING | unfinished | step: needs the production split of postings parked with no question (`audit.yml only=holds`), then a fixture per cause |
| AA6 | New-user setup without the extension | UNPROVEN | deployed unproven | isolated `fresh-person` scenario; no new person in production |
| N1 | NJ employer catalogue (target 1M records) | PARTIAL | externally blocked | a million records is not reachable without paid data (I18) |
| N2 | NJ-first allocation | PROVEN | deployed unproven | natcat back on the clock (run 46947960724); its allocation lines were not read here |
| N3 | Website merges | DISABLED | requires the owner | kept disabled by the owner's decision (11.3% false merges) |
| N4 | SEC source | OWNER | requires the owner | I-list |
| N5 | NJ employers with no website (C10) | MISSING | unfinished | step: open (C10): employers with no website need a second identity key in `catalogue.mjs` |
| N6 | Newly verified boards read at once | UNPROVEN | deployed unproven | quick 46981449273 success; the hand-on of a newly verified board not read |
| DB1 | One sign-in per round; fewer reads | PROVEN | proven in production | alarm run 46981440858: "0 sign-in(s), 0 refresh(es)" a child; 18 calls, p95 345 ms, 0 of 5xx |
| DB2 | Batched rank writes | PROVEN | proven in production | section 11.2 (wiring); measure 46982141844 success |
| DB3 | Heavy measure reads cut (G11) | MISSING | unfinished | step: each lane still reads the same rows (round 46983934974 (2 Dec 22:20 UTC, main `3332970`)); move the queue summary to `panel_summary` or one read a round (agent EXE) |
| PR1 | Database breaker and budgets | PROVEN | proven in production | clock 46981395354: "breaker: closed: the database answers"; tailor 46981460775: "gate: tailor.yml may run" |
| PR2 | Engine routes answer 503 when the database is down | UNPROVEN | deployed unproven | no outage since |
| PR3 | Off-site copy of rows (G13) | MISSING | externally blocked | an off-site copy of rows needs storage outside the zero-cost rule |
| PR4 | Held jobs restored | PARTIAL | proven in production | clock 46981395354: all 28 jobs listed, none held; `held_for_db_load` is empty on main; natcat 46947960724, resolve 46955471179, indexes 46972476511, nearby 46972484764, crawl 46931271716 ran |
| PR5 | tick.ts resilience step (G7) | MISSING | unfinished | step: `tick.ts` (the coordinator's file): answer 503 with `Retry-After` when the breaker is open |
| W1 | Reconcile all operations | PROVEN | proven in production | a document (this audit) |
| W2 | Throughput recovery | PARTIAL | unfinished | step: recognition (311 postings; 150 prior employment) and read-back (115) per section 12: agents REC and EXE; production wordings in `loadtest/heldout/production/wordings-2026-12-02.txt` |
| W3 | Absolute Autonomy completion | PARTIAL | deployed unproven | as AA3 |
| W4 | Database efficiency | PROVEN | proven in production | as DB1 |
| W5 | Production resilience | PARTIAL | externally blocked | as PR3 |
| W6 | Elite resume intelligence | UNPROVEN | certified awaiting deployment | the tailored page never reached an employer from 30 Nov to 2 Dec (row L13); fixed on `asr/life`; outcome by resume version is measurable only after it |
| W7 | Coverage and NJ dominance | PARTIAL | unfinished | step: low yield; read natcat and resolve logs for verified-per-read, then the cold sources (`natcold.yml`, by hand) |
| W8 | Platform expansion: ADP, Paylocity, UKG, iCIMS | PARTIAL | unfinished | step: Paylocity and Pinpoint defects (agent EXE); UKG is the owner's (A13); iCIMS external |
| W9 | Email intelligence; reconcile mail | INCORRECT | deployed unproven | `b1ce014` on main (settles in one `--apply`); needs one production read: `mail.yml audit=mailaudit`, then the reconcile read-back |
| W10 | Recruiter visibility | DISABLED | requires the owner | opt-in only (owner decision); no sender while `OUTREACH_SEND_KEY` is unset |
| W11 | Certification and release management | PARTIAL | unfinished | step: 7 of the 17 gated tests still outside certification (mock-mail): as S2 |
| W12 | Production endurance | PROVEN | deployed unproven | `endurance.yml` has only GitHub's own Sunday timer and no run on record; step if wanted on the clock: one line `endurance.yml|168|-` |
| W13 | Continuous improvement engine | MISSING | unfinished | step: `improve.mjs` runs only in `stuck.yml` (by hand) and saves nothing (`MAINT_SAVE` 0): put `stuck.yml|24|-` on the clock once the owner sets `MAINT_SAVE` |
| W14 | Conversion intelligence | MISSING | unfinished | step: not started; depends on M3 figures |
| W15 | Opportunity expansion | MISSING | unfinished | step: not started (C6) |
| W16 | Maintenance registry | DISABLED | requires the owner | `MAINT_SAVE` is a repository variable, 0 |
| W17 | Recruitment lifecycle | PARTIAL | requires the owner | receipts, statuses, scheduling records and assessments records run each look (clock 46981395354: "read 11, stored 10, drafted 1, sent 0, booked 0"); follow-ups and introductions send only with `OUTREACH_SEND_KEY`, booking only with the person's `book_from_links` |
| W18 | Infrastructure portability | MISSING | unfinished | step: design only (`docs/PORTABILITY.md`) |
| W19 | Release registry and Lovable prompts | PROVEN | proven in production | release 46974272708 (2 Dec 21:26, push, success) |
| W20 | Backup and disaster recovery | PARTIAL | externally blocked | as PR3 |
| W21 | Security and privacy review | PARTIAL | certified awaiting deployment | #23 and #24, then the deep scan of the published release; S5 is F1 (external) |
| W22 | Owner dashboard metrics | PARTIAL | unfinished | step: G12 (Lovable UI over `panel_summary.body.days`, which the alarm now keeps) |
| W23 | CI/CD reliability audit | PARTIAL | unfinished | step: G6: `actions/checkout@v4` and `setup-node@v4` are forced onto Node 24 with a warning in every run; move to the v5 actions in one commit, wfcheck first |
| W24 | Queue watchdog | PARTIAL | unfinished | step: `trialpool.mjs trialScope` and `claimVerdict` disagree on own-site `ats` values: one shared function, unit check; saving is the owner's (`WATCHDOG_SAVE`) |
| W25 | Integration certification process | PARTIAL | unfinished | step: as W11 |
| W26 | New-user readiness | UNPROVEN | deployed unproven | isolated only |
| W27 | Telemetry and daily reporting | PARTIAL | proven in production | alarm run 46981440858: "history: kept (11 day(s) in panel_summary.body.days)"; summary.yml daily. Limit: D12 |
| FA1 | Live build equals main | PROVEN | certified awaiting deployment | main has moved past the published panel; Lovable publishes, then `verify.yml` (request 5) |
| FA2 | All migrations applied | PROVEN | certified awaiting deployment | #23, #24, #25 and #26 on this branch's rollout document, certified in order twice; not applied |
| FA3 | Applications flowing | REGRESSED | requires the owner | 0 sent on 2 Dec; alarm issue #1 "production alarm (low-sending)" opened 22:07 UTC by run 46981440858; as O1 |
| FA4 | Mailbox reconcile `--apply` | INCORRECT | deployed unproven | as W9 |
| FA5 | "40 skipped tests run in e2e.yml" | INCORRECT | unfinished | step: as W11 (10 of 17 wired by `b1ce014`) |
| FA6 | Urgent notices (D5, H3) | OWNER | requires the owner | never apply `20261201150000` |
| A1 | Sends resume after release B | PARTIAL | unfinished | step: as W2 |
| A2 | Workday work history from the latest role | UNPROVEN | deployed unproven | on main; `edublock.mjs` certified; not read in a round |
| A3 | Paylocity boxes not emptied | INCORRECT | unfinished | step: agent EXE (Paylocity) |
| A4 | Breaker refusal does not crash a lane | PROVEN | proven in production | section 11.2 |
| A5 | Human-check holds recovered | MISSING | unfinished | step: open: a hold after a human check is released only by the three-day rest (round 46983934974 (2 Dec 22:20 UTC, main `3332970`): 8 resting) |
| A6 | Resume after a check is cleared | DISCONNECTED | unfinished | step: as O13 |
| A7 | Oracle / iCIMS email step with an invisible check | EXT | externally blocked | the portal's own unseen check |
| A8 | One employer, two spellings, two workers | PARTIAL | unfinished | step: across lanes open: `employerfamily.mjs` key into `lanes.mjs` partition |
| A9 | Login loop, wrong repeats | UNPROVEN | deployed unproven | `signinretry.mjs` on main; no long round on record |
| A10 | Distance measured | PARTIAL | unfinished | step: round 46983934974 (2 Dec 22:20 UTC, main `3332970`) still skips "workday / location not placed yet: 196" and 12 queued unmeasured: trace `placing.mjs` / `wdplaces.mjs` in `measure.yml` for those rows (`audit.yml only=holds`) |
| A11 | Requeue loops | PARTIAL | unfinished | step: other loops open: read `requeueStaleParked` counts in three consecutive rounds |
| A12 | Wait for an emailed code | DISCONNECTED | requires the owner | owner decision I1 |
| A13 | UKG applications | OWNER | requires the owner | accounts decision |
| A14 | ADP "account already exists" | EXT | externally blocked | ADP's own account rule |
| A15 | Systems with no applier (Dayforce, Paycom, ...) | MISSING | unfinished | step: no applier; each needs a fixture first |
| A16 | Ashby, BambooHR, JazzHR | DISABLED | requires the owner | `HOLD_SYSTEMS: ashby,bamboohr,jazzhr` (round 46983934974 (2 Dec 22:20 UTC, main `3332970`)): the owner's setting (I33) |
| A17 | Own-site applications | DISABLED | requires the owner | deliberate hold (I34) |
| A18 | ADP myjobs routes | UNPROVEN | deployed unproven | on main |
| A20 | Ashby "unconfirmed" receipt link | MISSING | unfinished | step: open |
| QA-D4 | Final button worded "Submit ›" goes through the gate | UNPROVEN | deployed unproven | on main |
| QA-D5 | Confirmation words count as press evidence | PARTIAL | unfinished | step: add the two phrasings to `formverify.mjs` with fixtures |
| AE | Retained submission evidence | PROVEN | proven in production | as recorded (the panel's evidence rows); not read again |
| B1 | Owner's one-time answers | OWNER | requires the owner | as AA1 |
| B2 | Misclassified question rows | UNPROVEN | deployed unproven | on main |
| B3 | Form intelligence (aria, ambiguity) | PARTIAL | unfinished | step: agent EXE (dropdown) |
| B5 | Repeated answer failures | UNPROVEN | deployed unproven | on main |
| B7 | Answer save over the time limit | PROVEN | proven in production | section 11.2 |
| B8 | Free AI allowance | EXT | externally blocked | the providers' free allowances |
| C5 | Failed employers back off | UNPROVEN | deployed unproven | on main |
| C7 | iCIMS search | EXT | externally blocked | iCIMS |
| C9 | Settle without a browser | UNPROVEN | deployed unproven | on main |
| C12 | OpenStreetMap nearby | UNPROVEN | deployed unproven | nearby 46972484764 success; its yield not read |
| C13 | Web archive index | PROVEN | proven in production | crawl 46931271716 |
| C15 | Job boards (LinkedIn, Indeed ...) | EXT | externally blocked | boards that take signed-in accounts only; never automated by rule |
| C16 | Board copies per person at 30 people | MISSING | unfinished | step: open (I28) |
| D1 | Status reading | INCORRECT | certified awaiting deployment | fixed on `asr/life`: a cancelled job alert, saved search or search agent is not a withdrawn position (3 of 5 wordings were read as one; `classify-alert-cancel.test.ts`, 11 of 11; 205 classifier tests pass). Panel code: needs Lovable's publish |
| D3 | Mailbox catch-up cursor | UNPROVEN | proven in production | mail 46977018738 (2 Dec 21:41): "listed 6, already on file 5, read 1 ... cursor saved 0 time(s)" for each of 2 people: the cursor is kept. "11 h behind" there is the age of the newest message, reworded on this branch |
| D6 | Strict emailed-code path | DISCONNECTED | unfinished | step: the strict emailed-code path is built and called by nothing (as A12): connect in `vcode.mjs` after I1 |
| D7 | Follow-ups after silence | OWNER | requires the owner | sending needs `OUTREACH_SEND_KEY`; eligibility now needs a confirmed send (this branch) |
| D8 | Introductions | OWNER | requires the owner | as W10 |
| D10 | Rejection across two applications at one employer | MISSING | unfinished | step: open: `spreadReceipts` handles receipts, not rejections, across two applications at one employer |
| D11 | Auto-reply and calling | DISABLED | requires the owner | the person's switches (clock 46981395354: "calls":"off") |
| D12 | Daily report sources | MISSING | unfinished | step: open |
| E4 | Quality / outcome analytics with intervals | UNPROVEN | deployed unproven | on main; no interval figure today |
| F1 | Access requests verified by email | EXT | externally blocked | no mail path on Lovable Cloud; public sign-up off |
| F2 | Engine key cannot unseal | UNPROVEN | deployed unproven | `SEAL_UNSEAL_KEY` unset; isolated test |
| F7 | Branch runs fenced from production secrets | PARTIAL | unfinished | step: as O12 |
| G3 | Claims at 30 workers | UNPROVEN | deployed unproven | isolated to 30; production has 2 |
| G4 | phones.yml time limit | MISSING | certified awaiting deployment | on `asr/life`: the limit raised from 15 to 30 minutes; with two people the job ended at 12, 14 and 14 of its 15 minutes on 2 Dec (runs 46933491073, 46873049454, 46819415203) |
| G8 | Watchdog summaries saved | DISABLED | requires the owner | `WATCHDOG_SAVE` 0 |
| G12 | Owner dashboard | MISSING | unfinished | step: as W22 |
| G14 | Portability | MISSING | unfinished | step: as W18 |
| G15 | GitHub scheduler misses | EXT | externally blocked | GitHub's timer; the clock is the answer |
| H1 | Panel rollout published | PROVEN | proven in production | as recorded (Lovable `5869497`); not verifiable from here |
| H4 | Gmail connect after S2 | OWNER | requires the owner | the person connects Gmail |
| H7 | Auto-resume in the extension | DISCONNECTED | unfinished | step: as O13 |
| H8 | Journeys re-run on the published panel | MISSING | unfinished | step: run `loadtest/paneltests.mjs` against the published panel after Lovable publishes |
| CM8 | Review the filled form before it is sent | PARTIAL | unfinished | step: Lovable UI over `application_evidence` before the press: not built |
| CM11 | Person sees retained form answers | PROVEN | proven in production | as recorded |
| CM13 | Interview scheduling replies | UNPROVEN | deployed unproven | drafts each look ("drafted 1"); offered times now in the person's own zone (this branch, awaiting publish); no interview on record |
| CM15 | Recruiter outreach | OWNER | requires the owner | as W10 |
| CM17 | Per-person analytics / resume A/B | MISSING | unfinished | step: as R5 |
| CM22 | Mobile app or installable web app | PARTIAL | unfinished | step: Lovable: add a web manifest |
| CM23 | Self-service export and deletion request | UNPROVEN | deployed unproven | on main |
| CM24 | LinkedIn profile optimisation | MISSING | externally blocked | out of scope by rule (LinkedIn is never automated) |
| E1 | Same cap rule for owner and members | UNPROVEN | deployed unproven | isolated: `capability-equality` 7 of 7 engine steps for a member as for the owner |
| E2 | Middle (review) band sent for everyone or no one | INCORRECT | unfinished | built and tested on `asr/life`, not in effect: (1) the owner decides members get the switch; (2) agent EXE applies the one-condition hunk in `apply.mjs` (tracker); (3) Lovable applies #26 and adds the two radio buttons (prompt in `docs/LOVABLE-DEPLOY-ASSURANCE.md`) |
| E3 | Owner not always first | DISABLED | requires the owner | fair order is a repository variable |
| E4 | Universal reader for everyone | INCORRECT | requires the owner | as L2 |
| E5 | Hand runs respect autopilot equally | PARTIAL | requires the owner | kept by design: a run by hand is the owner's own decision about the owner's own applications; a member's autopilot is always read |
| P1 | Owner cannot read members' private rows | OWNER | requires the owner | engine login |
| P2 | Archive not owner-readable | OWNER | requires the owner | I-list |
| AC1 | Optional personal cap | UNPROVEN | deployed unproven | on main; the owner's stored cap is 300 and was not changed |
| AC2 | Runaway circuit (600 presses an hour) | PARTIAL | unfinished | step: as L3 |
| AC3 | Capacity adapts to load | DISABLED | requires the owner | a repository variable |
| AC4 | Model pacing across lanes | PARTIAL | unfinished | step: `modelpace.mjs` across lanes: not built |
| BT1 | Applications sent again | PARTIAL | unfinished | step: as W2 and W8 |
| BT2 | Master requirements audit | UNPROVEN | proven in production | this document, through section 13 |
| BT3 | The 17 never-run tests wired into e2e.yml | PARTIAL | unfinished | step: as S2 |
| BT4 | Mailbox reconciliation read-back says DONE | INCORRECT | deployed unproven | as W9 |
| BT5 | Security items | PARTIAL | certified awaiting deployment | #23, #24; the items of section 13.4 |

### 13.3 Added since section 2 (the breaks of `docs/SYSTEM-MAP.md` and this operation)

| Row | Item | Class | Evidence, or the exact step |
|---|---|---|---|
| L1 | B1 Run history deleted | requires the owner | three readings of the oldest run on record: 27.9 h old (18:35 UTC), 24.3 h (22:47), 24.0 h (23:13); 613, 533, 517 runs. The one survivor is the cleanup run of 25 Nov 21:58, from before the edge existed. `verify.yml`'s only run (1 Dec 20:55) is gone, so it is not "newest of each workflow kept". Consistent with a retention period of one day applying to runs made after it was set. This session's token is refused the settings (`actions/permissions/*`, hooks, keys, collaborators, audit log: 403 by the session's proxy). The owner reads Settings, Actions, General, "Artifact and log retention"; or the coordinator: `gh api repos/succincc/amiable-intro-spot/actions/permissions/artifact-and-log-retention` |
| L2 | B2 A workflow GitHub could not read | proven in production | main never affected; `wfcheck.mjs` refuses one; 55 files, 0 with problems |
| L3 | B3 Timed audit waits for a gap | deployed unproven | on main; no timed audit run since the release |
| L4 | B4 A job's turn is main's runs only | deployed unproven | on main; branch runs of checks, e2e and loadtest ran all evening and no clock job was put off (clock 46981395354 lists each job's own age); not shown by a counter-case |
| L5 | B5 Backup wake seen | proven in production | clock 46981395354: "backup clock: the panel woke the clock (its token works)"; tick runs 46981525030, 46985877943, 46989969480 |
| L6 | B6 Provenance audit paged, with breakdown | deployed unproven | request 1 |
| L7 | B7 Zero sent called "well" | proven in production | the alarm said it: run 46981440858 "SIGNS low-sending", issue #1 opened 22:07 UTC |
| L8 | B8 "Nothing was waiting" beside a full queue | proven in production | true by rule, section 13.3; the alarm's "last 3 rounds all empty: no" |
| L9 | B9 Assessment lane test wired | deployed unproven | isolated by nature (e2e 46955364373) |
| L10 | B10 Interview times in the person's own zone | certified awaiting deployment | `asr/life`: `calendar.server.ts timesToOffer` and `redraft.server.ts` read `scheduling_prefs` (the profile has no timezone column); test in `calendar-standin.test.ts`; needs Lovable's publish |
| L11 | B11 One login for everybody | requires the owner | `ENGINE_EMAIL` empty in run 46981440858; #23 then the owner's provisioning |
| L12 | B12 (new) Slower jobs started again when their run leaves GitHub's record | certified awaiting deployment | `indexes.yml` (every 720 h) and `nearby.yml` (72 h) were "never run; started" at 21:15 UTC (clock 46972368176) and will be again each day while runs are deleted at a day. `asr/life`: the clock keeps its own note (`clocknote.mjs`, one issue's body); its own look script run with stand-ins: indexes "not due", nearby started and noted. First production sign after merge: the clock's line "no run on record; the clock's note" after 3 Dec 21:16 UTC |
| L13 | B13 (new) The tailored resume never reached an employer | certified awaiting deployment | pdfjs 6 needs Node 22; the applier runs on Node 20, where every read-back threw ("Promise.withResolvers is not a function"), was counted as about ten problems with the resume, and the person's own resume went instead. Rounds 46945373165, 46958440993, 46966428578, 46983934974: 50 of 50 read-backs failed, 0 passed, 38 sent as "own". Since `05d5d38` (30 Nov). Reproduced on Node 20.20.2; fixed in `resumeverify.mjs` on `asr/life` (unit; `resume-readback.test.ts` in the panel job, Node 20, with the method taken away first). Proof after merge: each lane's line "resume reader: pdfjs reads a file on v20…" and a round's "resume read back (pdfjs): passes; sent: chosen" |
| L14 | Production alarm | proven in production | run 46981440858: 2 people counted, 28 of 28 clock jobs read, history kept, one issue opened |
| L15 | Gate hotfix `048d197` | proven in production | round 46983934974: job "gate" success on `3332970`, ten lanes ran |
| L16 | Resolve All on the clock | deployed unproven | the clock defers to a round as designed (46981395354); no clock-started pass on record yet |
| L17 | #25 "today" is the person's own day | certified awaiting deployment | not applied; step 4 of `docs/LOVABLE-DEPLOY-ASSURANCE.md` |
| L18 | Follow-up notes need a confirmed send | certified awaiting deployment | `asr/life`: `outreachgate.ts sendConfirmed` (press on record, receipt, or by hand), the route, `outreach.mjs`, `secaudit.mjs`; 6 vitest and 2 unit checks. Sending stays off. May lower sending of notes once sending is on: a note for an application marked applied with none of the three is refused; restored by the receipt arriving or the person's "I applied" |
| L19 | A quiet mailbox is not "behind" | certified awaiting deployment | `asr/life`: `mailcatchup.mjs age`; mail 46977018738 printed "11 h behind" for a mailbox with nothing unread |
| L20 | The alarm dates GitHub's run record | certified awaiting deployment | `asr/life`: `prodalarm.mjs recordLine`, one line an hour, not a sign |
| L21 | Backup token expiry said before it expires | unfinished | step: in `tick.ts` (the coordinator's file), after the dispatch: `const exp = res.headers.get("github-authentication-token-expiration"); if (exp) out.token_days = Math.floor((Date.parse(exp) - Date.now()) / 86_400_000);` and, in a NEW step of `watch.yml` (the look's script is at 19,980 of its 20,000 characters), one issue "ApplyNow: the backup clock's token expires in N days" under 14. Today a refused token is said (B5); a token about to expire is not |
| L22 | Mail classification accuracy in production | deployed unproven | request 2; isolated 71 of 75, status-moving 42 of 42 |
| L23 | Cleanup guard | deployed unproven | on main; `cleanup.yml` not run since 25 Nov |

### 13.4 Supply, by rule (round 46983934974, 2 Dec 22:20 UTC, main `3332970`; counts as the round printed them)

The one person with autopilot on. Nothing here overrides a radius, a preference or a hold: it says where the
postings are.

| Where | Postings | Whose rule |
|---|---|---|
| Queued, to be tried | 334 (workday 106, smartrecruiters 102, greenhouse 101, own site 9, paylocity 7, eightfold 3, lever 2, jobvite 2, icims 1, adp 1); 320 measured within reach, 14 not yet measured; 317 of the 320 posted within 30 days | none: these are the supply |
| Held for the person's yes (review band) | 7 | the person's bar |
| Waiting on the person or a fix (`needs_help`) | 756 (workday 330, ashby 134, greenhouse 104, smartrecruiters 37, eightfold 22, jazzhr 18, adp 17, oracle 17, lever 12, bamboohr 10, pinpoint 10, own site 10, successfactors 9, paylocity 8, icims 6, others) | the person's unanswered one-time questions first (section 12: 373 postings), then recognition and read-back |
| Set aside (`skipped`; the first 1,000 read) | location not placed yet 196; outside the United States 103; beyond the 25 mi radius 81 (and by distance: 37 mi 26, 34 mi 22, 299 mi 13, 302 mi 10); score below the review line 67; no usable location 17 | the person's radius and country; the engine's own for "not placed yet" (row A10) |
| Never saved (discovery's filter) | title not relevant 852; posted more than 30 days ago 833; excluded title 288; remote while remote work is off 183; outside the US 139; wrong state 60; over 25 mi 59 | the person's titles, freshness, remote choice and place |
| Resting | 8 employers (a human check three times in three days); 3 boards (signed-in accounts only); ADP 6 set out for the person's own sign-in; Ashby 2 handed over unopened | the access rules; `HOLD_SYSTEMS: ashby,bamboohr,jazzhr` (the owner's) |
| Already applied to (same role, employer, place) | 292 | duplicate prevention |

So a lane that says "nothing was waiting" (oracle, ashby, own site this round) is right for that lane: its
postings are in the rows above, each under a rule. In the lanes that had postings the round tried them: lane
workday@0of3 opened 13 and sent 0 (11 set out for the person: 7 "the portal refused to move past this screen",
3 "no submit button found after filling 0 fields", 1 left for another site; 2 with no outcome line in the log); the round ended "0 of 300
sent today". That is execution and answers (agents EXE and REC), not supply: 334 postings were there to try.
The second person has autopilot off: 7,378 queued, none tried, by their own switch (alarm run 46981440858).

### 13.5 Lifecycle, stage by stage (newest run on main)

| Stage | Connected and scheduled? | Newest run on main | Finding |
|---|---|---|---|
| Continuous discovery | yes: 28 clock jobs, none held | clock 46981395354 (22:05); quick 46981449273; discover 46985839809; sweep 46953618291; indexes 46972476511; nearby 46972484764; crawl 46931271716; natcat 46947960724; resolve 46955471179 | L12: indexes and nearby would run daily, not every 30 and 3 days (fixed on `asr/life`) |
| Resume tailoring | written: yes (hourly). Attached at send: **no** | tailor 46981460775 (tried 30, in-house 23, model asked 7) | **L13**: the tailored page was replaced by the person's own on every application since 30 Nov (fixed on `asr/life`) |
| Submission confirmation, receipt matching | in every round (`submitgate`: "0 pressed (each written down before the press)"); `verify.yml` by hand only | round 46983934974 | provenance signs need request 1; O10 |
| Mail ingestion | yes, each look and hourly | clock 46981395354 ("read 11, stored 10, people 2 of 2"); mail 46977018738 | "11 h behind" was a quiet mailbox (L19) |
| Employer-response classification | yes, at ingestion | counts only in logs | request 2; D1 fixed on `asr/life` |
| Authorized correspondence | drafts: yes ("drafted 1"); sending: off on purpose | outreach 46935026873 | L18: a note needs a confirmed send |
| Interview scheduling | per person, off by default (`book_from_links`); guard: migration #22 | tick "booked 0"; `booklinks.yml` no run | L10 (zone); booking guard live check: request 4 |
| Assessments | records each look; the lane by hand, permission per test | `assess.yml` no run | vitest `assess-permitted.e2e`, `assessagent`, `assessment` pass (43 tests with scheduling and correspondence gates) |
| Recruiter intelligence | `employerintel.mjs` in `resolve.mjs` (on the clock) and `rootcause.mjs`; `employerhistory.mjs` in the applier and the pass; `employerprep.mjs` in `apply.yml`; visibility opt-in | resolve 46955471179 | connected; nothing to send without the key |
| Offer tracking | classified at ingestion, `sync_job_from_email` moves the posting, `journey.server.ts` shows interview and offer to the person | none on record (0 offers) | connected; unproven for want of an offer |
| Continuous improvement | `refixed.mjs` each round ("offered once more: 37", "Requeued 126", round 46983934974); `outcomes.mjs` in the daily audit; `effectiveness.mjs`, `cohorts.mjs` only in `verify.yml` (by hand); `improve.mjs` only in `stuck.yml` (by hand) | summary 46864378423 | W13: outcome feedback changes nothing automatically and saves nothing (`MAINT_SAVE` 0) |

### 13.6 Owner-only branches (SYSTEM-MAP section 6), each settled

| Branch | Kind | State |
|---|---|---|
| `SEND_REVIEW`: the owner's held band sent unasked, a member's held | a capability | built equal on `asr/life` (`reviewband.mjs`, migration #26, `capability-equality` 7 of 7 and 7 of 7), **not in effect**: row E2's three steps |
| Autopilot always read for a member; for the owner only in a timed round | a safeguard, stricter for members | kept: a member cannot start a run by hand, so there is no member capability to equalize (row E5) |
| The fall-back reader's trial; the UKG controlled test | trial scope | kept: both off in timed rounds; widening is the owner's (rows L2, A13) |
| `setting.mjs`: the owner's own search | admin | kept: each person changes their own in the panel |
| The shared catalogue built once, in the owner's round (`ONE_LIST`, `sysprobe.mjs`, `catsummary.mjs`, `review.mjs`, `crumbs.mjs`, `provisionreport.mjs`) | shared data and reports | kept by design: members read the same catalogue |
| Every round signs in with the owner's login | a dependency | row L11: #23, then the owner provisions the engine login |

### 13.7 Material security concerns, each with its state

| # | Concern | State |
|---|---|---|
| 1 | No separate engine identity: every round runs on the owner's login | open; #23 on main, not applied; then the owner's provisioning (`cl-sec.md`, "Activation") |
| 2 | A member's own session can fabricate confirmations and move queue state (deep scan C2, C3) | open in production until #24; certified here: `trusted-evidence` 24 checks, `sec-isolation` 23, `capability-equality` (a member's own session does 0 of 4 engine steps) |
| 3 | The owner's own panel session does 3 of 4 engine steps | open until the engine login is listed and the owner's branch leaves `ap_trusted_writer` (a draft, not applied) |
| 4 | The owner's panel password in 17 portal accounts | open; the owner's rotation (`cl-sec.md`) |
| 5 | Email ownership unproven at an access request | externally blocked (no mail path on Lovable Cloud); held logins grant nothing until approval |
| 6 | The last deep scan predates the release | open; step 7 of `docs/LOVABLE-DEPLOY-ASSURANCE.md` |
| 7 | `verify.yml` gives a branch run the owner's read sign-in (rows O12, F7) | open; exact step in row O12 |
| 8 | Follow-up notes for applications never sent (6 on record) | closed in code on `asr/life` (row L18); sending is off |
| 9 | Run history deleted after a day: no audit trail older than that | open; the owner's (row L1) |
| 10 | Public logs | counts only in every run read here; employers as employer-xxxxx |
| 11 | `OUTREACH_SEND_KEY`, `SEAL_UNSEAL_KEY`; `20261201150000_urgent_notices_live` | unset; never applied; excluded from every build here |

### 13.8 Migrations #23, #24, #25 (and #26) in order, twice

On the production structure (local Postgres 16, template `cmp_tpl2`), every migration from 20261129110000 on
(52 files, without 20261201150000), applied in file order, then all of them again: no error in either pass;
columns, function bodies, policies and triggers hash the same after the second pass as after the first. On the
result: `sec-isolation` 23 ok, `engine-identity` 36 ok (run after `sec-isolation`, as `loadtest.yml` runs it),
`trusted-evidence` 24 ok, `person-day` 4 ok, `capability-equality` passes. On GitHub: loadtest 46990754116
(`5f04abf`), success, including the documented rollout order twice.

### 13.9 Production reads requested (the coordinator; main only; one at a time; none was started by this operation)

| # | Workflow | Inputs | Why | Reads / writes | About |
|---|---|---|---|---|---|
| 1 | `secaudit.yml` | `check=provenance` | the paged read and the breakdown of the three signs (17 / 11 / 24 may be overstated) | reads `emails` and `jobs`, every page, each person; writes nothing | 2 to 4 min |
| 2 | `mail.yml` | `audit=mailaudit` | the first production figure for classification | reads only | 5 min |
| 3 | `secaudit.yml` | `check=outreach` | the six notes judged by the confirmed-send rule (after `asr/life` is on main; before it, by the status alone) | reads `outreach`, `jobs`, `companies`; writes nothing | 2 min |
| 4 | `secaudit.yml` | `check=booking` | migration #22 live | two refused writes on one booking request (needs one in state requested; otherwise "too few to tell") | 1 min |
| 5 | `verify.yml` | none | "live build equals main" after Lovable publishes; the scorecard, effectiveness and cohorts figures | reads only | about 15 min |
| 6 | `apply.yml` (the next timed round, not a dispatch) | - | after `asr/life` is on main: read "resume read back (pdfjs): passes; sent: chosen" (L13) and the clock's "no run on record; the clock's note" after 3 Dec 21:16 UTC (L12) | none beyond the round's own | - |

### 13.10 After Lovable's deployment and the deep scan of `0949b97` (3 Dec 2026, about 23:30 to 00:30 UTC)

On the coordinator's word, not read by this operation: Lovable published the Review interface (live marker
`2026-12-02-0e36a008d465`) and applied #23, #24 and #25, in that order. So, in 13.2 and 13.3: FA2 is applied
to #25 (#26 and #27 wait); O6, W21, BT5 and L17 are deployed; concerns 1 and 2 of 13.7 are closed as far as the
database goes (the engine login is still the owner's to provision). FA1 still needs `verify.yml` (request 5).

The scan of `0949b97` reported six findings. Each was tried on the effective state: the production structure with
every migration to #25, as a real member session through the API (session user `authenticator`, role
`authenticated`, the member's id in the token): `loadtest/scan-closure.test.sql`.

| # | Finding | Verdict | Evidence on main + #23 to #25 | Fix (branch `asr/life`) | Test |
|---|---|---|---|---|---|
| 1 | Critical: a member-controlled `jobs.score` queues an application | **partly genuine** | accepted: a member's own session set a score on a posting waiting on its score and `route_scored_job` queued it; also set a rank, added a posting already scored, and took a score off (6 of 6 tries accepted). #24 had closed only the posting set aside for its place. It crossed no other person, no cap and no Submit guard, and a person may queue their own posting by hand; what was wrong is that a score of the person's own making ordered the claim, opened the fast lane and stood on record as the scorer's | #27: `score`, `score_reason`, `scored_at`, `fit_rank` are a trusted writer's only (`jobs_score_trusted_guard`); `route_scored_job` routes only for one. The panel's "score now" runs on the server for the active person (`engine.functions.ts`, `activeperson.server.ts`) | scan-closure: 6 refused; the engine's score still queues, the server's still holds for a yes; the person still adds, queues and sets aside by hand |
| 2 | Critical: a self-reported assessment completion resumes an application | **genuine** | `markAssessment` (on the person's own session) moved the application from waiting on its assessment to queued on the person's word. And wider than reported: a member's own session could write any column of an assessment: the employer's permissions, the permission evidence, "the provider's page shows it complete", who completed it, that the application was resumed, the link (11 of 12 tries accepted; setting the executor to the agent was already refused by the table's own check) | `markAssessment` marks the person's step only; `resumeReported` (the scheduled agent, the server's client) resumes on the provider's own page or mail in the invitation's own conversation, never one pressed or held; #27 `assessments_trusted_guard`: a member's own session records no assessment and changes only its own word on one ("done" by the person, or not needed) | scan-closure: 12 refused, the person's "done" and "not needed" kept, the application did not move; vitest `assess-deadlines` (2 tests: the word moves nothing; evidence resumes 2 of 6, never the pressed, the held, the person's own reply or a reminder) |
| 3 | Critical (retained): fabricated confirmations through `public.emails` | **stale**: closed by #24 | refused, in the database's own words: insert "42501: mail is recorded from the mailbox only"; refile "42501: a message's content and filing come from the mailbox and the engine only"; evidence insert "42501: submission evidence is recorded by the engine only". The scanner read the policy (`own_rows`, for all) and not the BEFORE triggers | #27 says it as row level security too: restrictive `trusted_insert` on `emails` and `application_evidence` (insert by a trusted writer only). Updates stay with the triggers: a policy cannot compare a row's columns before and after | scan-closure "evidence" (3 of 3); `trusted-evidence.test.sql` unchanged in what it refuses |
| 4 | Critical (retained): routing manipulated through `public.jobs` | **stale** for what was sent or is being sent (closed by #24); the remainder is finding 1 | refused: sent put back in the queue, a confirmation set by hand, the press cleared ("42501: when and how an application was sent is the engine's record"); marked sent by hand, the claim taken by hand ("42501: only the engine sends, and only mail moves an outcome"). Kept on purpose: the person queues, sets aside and adds their own unsent postings | finding 1's fix. Column-level REVOKE was not used: the engine signs in through the same API role as a member, so a column taken from that role is taken from the engine; identity (`ap_trusted_writer()`), not role, tells them apart | scan-closure "evidence" (5 of 5) |
| 5 | Warning: `callingStatus` may disclose calling details to revoked members | **genuine**, narrow | the function read `call_keys` with the server's key after checking only that somebody is signed in; row level security (active member) was stepped around. A revoked login is held at sign-in, so the window is a token not yet expired (an hour at most) | `activeperson.server.ts serverClientFor`: the server's client only after the database says, as the signed-in person, that they are active; else "This account is not active." | vitest `activeperson` (5 tests, one scanning every server function file); scan-closure: a revoked member reads and saves no calling settings through the API (row level security) |
| 6 | Warning: `saveCallingKeys` may let revoked members change calling settings | **genuine**, narrow | as 5, for the write (and `clearCallingKeys`, not reported) | as 5; mail sync and the scorer go through the same helper | as 5 |

Every table these functions touch already requires an active member in its row level security (all person tables
were read: none lacks it). No other server function scoped the server's client to the signed-in person by hand;
a test now refuses one that would.

Can it lower sending? Two ways, both stated: (a) an application waiting on an assessment is no longer queued again
the moment the person says "done": it waits for the provider's page or the employer's mail, or the person sends it
back from the application ("try again"); (b) between applying #27 and publishing the panel, a member's "Run
scoring" button is refused (the engine's own scoring in `measure.yml` is untouched): publish first. REFIXED: none
applies (nothing parked is unparked).

A re-scan is needed after publish and #27 (`docs/LOVABLE-DEPLOY-ASSURANCE.md`, "Scan closure", step D).

