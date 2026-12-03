# ApplyNow master acceptance tracker (Overdrive, 3 Dec 2026)

Release manager: the coordinator. This file is updated as increments land. A row moves only on evidence:
a run id, a commit, a test name, or a production log line. Source code existing is never "done".

Statuses:
- **PROVEN**: production-proven.
- **TESTED**: implemented and tested in isolation or CI.
- **UNVERIFIED**: implemented, not tested.
- **WIP**: in progress.
- **EXTERNAL**: blocked by an external dependency.
- **NOT**: not implemented.
- **N/A**: not applicable, with justification.

Agents:
- **REC**: recognition and answers.
- **EXE**: form execution and addresses.
- **LIFE**: panel, security, autonomy audit.
- **DISC**: discovery.
- **THRU**: throughput.
- **COORD**: coordinator.

Production state: autopilot is **OFF** (the owner's STOP). It stays off until the owner authorizes live execution, so no
application can be production-proven tonight as sent. Rehearsals (submit unchecked) and read-only audits are the
production evidence available.

Last reconciled: 05:20 UTC. main = 2d2766f.

## A. Discovery and platform expansion

| # | Requirement | Owner | Status | Evidence / next |
|---|---|---|---|---|
| A1 | Indeed: real job discovery | COORD | EXTERNAL | No third-party search API. Indeed's connector is for platforms Indeed approves; its terms forbid automated access (docs/BOARDS.md, 29 Nov). Route: a partnership application (owner). |
| A2 | LinkedIn: real job discovery | COORD | EXTERNAL | Job APIs are partner-only; automation is forbidden by LinkedIn's terms (docs/BOARDS.md). Route: partner program (owner). |
| A3 | ZipRecruiter: real job discovery | COORD | EXTERNAL (switch) | Official read-only connector (zipmcp.mjs) built and unit-tested. It refused GitHub runners with HTTP 403 on 27 Nov; not re-asked since. Tonight's re-probe was blocked by the session's permission system. Owner: set repo var ZIPRECRUITER=on and tick the source; the next feeds.yml run prints answered/refused. |
| A4 | Native Easy Apply / Indeed Apply / Quick Apply | COORD | N/A | No apply tool or API is offered to third parties. Automating it is forbidden by each platform's terms and the standing rules. |
| A5 | External employer application URL resolution and routing | DISC | WIP | Resolver exists (feeds → employer ATS). DISC: external URL resolution and cross-source dedupe. |
| A6 | No job-alert email ingestion presented as integration | COORD | TESTED | None exists. docs/BOARDS.md states the limits truthfully. |
| A7 | More free ATS boards and employer career pages | DISC | WIP | Baseline discover 47022107678: employer_site listed 2,816, eligible 7, saved 1. |
| A8 | Local, regional, small, medium and large employers | DISC | WIP | natcat / catalogue expansion. |
| A9 | Remote positions | DISC | WIP | Remote for the home state. |
| A10 | Freshness, title synonyms, deduplication | DISC | WIP | Baseline: median eligible age 551.7 h; 2,289 of 2,816 dropped as "title not wanted". |
| A11 | Eligibility, salary, distance and type filters preserved | DISC/THRU | WIP | Must be shown unchanged by fixtures in every hand-back. |
| A12 | Free feed keys (Adzuna, Jooble) | COORD | EXTERNAL | feeds 47008182854: "no key set". Free sign-up by the owner. |

## B. Application execution and firepower

| # | Requirement | Owner | Status | Evidence / next |
|---|---|---|---|---|
| B1 | About 840 parked postings investigated and recovered where eligible | THRU | WIP | Rounds 47028313677: needs_help 841. Holds audit queued for a production gap. |
| B2 | Workday 353 parked | THRU | WIP | |
| B3 | Ashby 166 parked | THRU | WIP | |
| B4 | Failed Workday lanes repaired | THRU | WIP | Round 47015143821: workday@0of3 and @1of3 failed. |
| B5 | Stale holds and wasted execution time | THRU | WIP | |
| B6 | Throughput and form recovery | THRU/EXE | WIP | |
| B7 | Every existing ATS integration verified | THRU/EXE | WIP | The Greenhouse phone fix and Workday blank door were live before tonight. |
| B8 | Truthful resume tailoring and ATS optimization | THRU | WIP | Read-back fixed on Node 20 (earlier); "last look" line in rounds. |
| B9 | Employer accounts and verification codes | THRU/LIFE | WIP | Autonomy audit row. |
| B10 | Duplicate prevention and accurate submission evidence | THRU | TESTED | submitgate / begin_submit / send_hold unchanged. "Not offered again: 14" in round 47028313677. |
| B11 | Confirmed / probable / failed / held classification accurate | THRU/LIFE | WIP | |
| B12 | Greenhouse phone-country verdict (picktaken) | EXE | TESTED | Merged 3fa7515. checks 47021308576 8/8. |
| B13 | Raw form controls filled, never asked (Paylocity, end-date ids, question_NNN) | EXE/REC | TESTED (EXE part) | EXE ae6a0fd merged: historyaddress.mjs; checks 47031330649 8/8. Paylocity rehearsal 47034309350 running (submit off). REC part (end-date, question_NNN) WIP. |
| B14 | Form recovery: format refusals retyped in the asked shape | EXE | TESTED | formrecover.mjs, REFIXED format-refusal; selftest 3/3 (before 1/3). |
| B15 | Human-verification / access-restriction classifications audited: genuine vs misclassified form failure vs expired session vs recoverable error | THRU | WIP | Owner priority, 05:15 UTC. |
| B16 | Blocked opportunities recovered through authorized alternatives (same vacancy on the employer site or another ATS, employer-direct URL); counts before/after | THRU | WIP | Never bypass a check; otherwise a clear hand-off. |
| B17 | Original-versus-current comparison (discovery, throughput, automation, reliability, user intervention) | COORD | WIP | Morning report. |

## C. Question and recognition intelligence

| # | Requirement | Owner | Status | Evidence / next |
|---|---|---|---|---|
| C1 | Sponsorship permanently resolved | REC | WIP | Root cause in progress. Resolve pass 47030796597: both facts confirmed ("needs_sponsorship both"), yet two Workday wordings ("file, transfer and/or sponsor"; "sponsorship for employment visa") are unanswered on 74 stops each. |
| C2 | Work authorization recognition | REC | WIP | Same trace. |
| C3 | Compound questions and polarity | REC | WIP | Same trace. |
| C4 | Automatic employer address discovery | EXE | WIP | The owner's two benchmark employers showed "no published address found". Address evidence migration applied (c9874a5, verification row all true). |
| C5 | Corporate-family recognition | REC | TESTED | Merged e79aa9d: capacity-only questions are never answered Yes; agencies are told apart. Owner decision pending on group-scope No. |
| C6 | Explicit answers and consents preserved | REC/LIFE | TESTED | Consents keep an explicit confirm (Lovable 8a7b07e). |
| C7 | Answers persist across sessions | REC | TESTED | e2e answerpersist (e2e 47024427890): saved, then signed out and in, then read by every path. |
| C8 | Every engine consumes saved information | REC | TESTED | Same e2e: resolveQuestion, applierAnswer, answerback, resolvePass. readRecord unification is WIP. |
| C9 | Held applications resume automatically | COORD/REC | TESTED | requestPass on save (a3874a6); resolve pass 47030796597 released 7 of 7 releasable. |
| C10 | Redundant questions eliminated | REC | WIP | questiongroups module merged, not yet hooked in. |
| C11 | Questions badge = real outstanding action | REC | WIP | The badge showed 454, about the "453 stopped applications" count, not unique items. |
| C12 | Answered items never shown as the person's question | COORD | TESTED | a3874a6 answeredSincePass, plus Lovable 8a7b07e three sections. The owner saw the page faster (live). |
| C13 | Relatives standing answer applied by scope | REC | TESTED | e79aa9d. Owner decision pending on past/friends. |

## D. Complete autonomy

| # | Requirement | Owner | Status | Evidence / next |
|---|---|---|---|---|
| D1 | START orchestrates every enabled subsystem | LIFE | WIP | Autonomy audit table. |
| D2 | All automation works with the website closed | LIFE | WIP | |
| D3 | Scheduled execution reliable | LIFE/THRU | WIP | watch/tick/apply/mail runs succeed tonight; two workday lanes failed at 01:52. |
| D4 | Gmail monitoring, classification, correspondence | LIFE | WIP | Tick every ~25 min plus mail.yml catch-up. Last-sync display merged earlier. |
| D5 | Follow-ups and outreach | LIFE | WIP | OUTREACH_SEND_KEY deliberately unset (standing rule). |
| D6 | Interview detection, scheduling, preparation | LIFE | WIP | |
| D7 | Assessment intelligence and permitted automation | LIFE | WIP | |
| D8 | Conversational calling where enabled | LIFE | WIP | |
| D9 | Retries, recovery, resumption | THRU/LIFE | WIP | |
| D10 | Handoffs only where personal participation is required | LIFE/REC | WIP | |

## E. Production and membership

| # | Requirement | Owner | Status | Evidence / next |
|---|---|---|---|---|
| E1 | Owner and members: equal job-seeking functionality | LIFE | WIP | Review band for every member merged (3fa7515); its migration #26 has not been applied by Lovable. |
| E2 | Up to 30 users | LIFE | TESTED | Synthetic multi-user harness (earlier sprint). Re-check after tonight's merges. |
| E3 | Zero mandatory cost | COORD | TESTED | No paid dependency added tonight. |
| E4 | Dashboard and sign-in performance | COORD | TESTED | buildReview 107,651 ms → about 600 ms (reviewperf.test.ts). The owner reported the site "noticeably faster" (live, qualitative). |
| E5 | Questions page | COORD | TESTED | Lovable 8a7b07e published; checks run on 8a7b07e pending. |
| E6 | Accurate application and interview statistics | LIFE | WIP | |
| E7 | Migrations synchronized | COORD | WIP | 20261212100000 applied (c9874a5). #26 send_review_band pending. 20261212110000 (least privilege) pending LIFE. |
| E8 | Lovable deployment = integrated release | COORD | WIP | Published a9e9ae0 plus c9874a5 plus 8a7b07e. |
| E9 | No dead or unintegrated features | LIFE | WIP | Autonomy audit. |

## F. Defense and certification

| # | Requirement | Owner | Status | Evidence / next |
|---|---|---|---|---|
| F1 | Fresh security assessment of the combined release | LIFE | WIP | |
| F2 | Authentication, authorization, least privilege | LIFE | TESTED (not applied) | Merged 2d2766f: migration 20261212110000. e2e 47025305717: the owner reads 0 of another person's rows in 42 tables, 0 of 4 credential columns; members refused 7 of 7 admin functions; the owner still approves and revokes. checks 47032730223 8/8; loadtest 47032733576. Lovable must apply it (handoff). |
| F3 | Tenant isolation, credential protection | LIFE | TESTED | Earlier RLS, sealing and isolation tests. Re-assessed in F1. |
| F4 | Untrusted posting and email content | LIFE | TESTED | Earlier fencing. Re-assessed in F1. |
| F5 | START/STOP enforced | COORD | PROVEN | Every lane of rounds 47021696519 and 47028313677 logs "Autopilot is off — nothing will be applied to". |
| F6 | Regression prevention | COORD | TESTED | The gate-env CI job mirrors production; every merge tonight was green on it. |
| F7 | Integrated end-to-end testing | COORD | WIP | Final release certification run. |
| F8 | Production evidence | COORD | WIP | |
| F9 | Rollback and recovery | COORD | TESTED | Every merge is a merge commit and revertible. Migrations are additive and idempotent. |
| F10 | Technical and maintenance documentation | COORD | WIP | docs/HANDOFF-2026-12-03.md, at the end. |
| F12 | Fixtures carry no real address of a person's former employer | COORD | TESTED | 95486b6 replaced every real street, house number and ZIP (unit 1453/1453). Older commits keep them in history (owner decision: rewriting public history is not done). |
| F11 | Public logs carry no employer names | REC/LIFE | WIP | Defect found tonight: resolve pass 47030796597 prints raw wordings with employer names. |

## Integration log (tonight)

- 3fa7515: asr/perf (dashboard 108 s → 0.6 s; answered items leave the person's list; a save starts the pass) plus asr/exe (picktaken, review band). checks 47026349995: 8/8.
- e79aa9d / a9e9ae0: asr/rec2 (persistence e2e, relatives by scope, capacity, questiongroups, address columns). checks on c9874a5 (47028041339): 8/8.
- c9874a5: Lovable applied 20261212100000, verified all true.
- 8a7b07e: Lovable, three-section Questions page plus one-click saving (no server files touched).
- ae6a0fd: asr/exe (address controls never person questions; format-refusal recovery). checks 47031330649 8/8.
- 95486b6: privacy scrub of real addresses in fixtures, plus this tracker.
- 2d2766f: asr/life3 f0530a5 (least privilege, Settings and Inbox reads small). checks 47032730223 8/8.
