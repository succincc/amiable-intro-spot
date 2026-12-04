# ApplyNow: final functional acceptance and beta readiness (4 Dec 2026)

- **Branch:** `beta-acceptance`, from released main `ed565756`. Nothing on it is merged or published.
- **Rollback point:** `release/beta-1` (`70121677`).

**Evidence classes:**
- **PROD-RO:** production read-only (workflow logs, report-only runs).
- **PROD-SEND:** a real submission.
- **BROWSER:** a real browser.
- **LOCAL-DB:** real Postgres.
- **SIM:** fixtures or simulation.
- **UNIT:** tests.
- **CODE:** code review only.

## Corrections made on this branch
| # | Defect found | Correction | Retest |
|---|---|---|---|
| C1 | START did not recover a stop. A member not read in the last run (new, or back after STOP) had a board's first read take only the last 3 days, and on boards others read meanwhile the postings were already "seen". A 14-day stop recovered 3 days; a new member's first START got 3 days, not 30. | `quick.mjs` catch-up: each of their boards is read whole once, and every listed posting inside the window (since a day before they left, capped at 30 days) is judged for them alone. Duplicates are blocked by unique (person, address) and their held list, and saving stays within their per-run share. | UNIT 1,595/1,595 |
| C2 | Excessive yellow: the attention colour `#fcd34d` appeared in 70+ places. | A soft peach-coral `#f5a97f` that suits the navy theme (contrast 9.4:1). | tsc; vitest 1,413; build OK |
| C3 | Bring Your Own AI gave no guidance on where to get a key and showed every setting at once. | Each provider gets a direct link to its key page, one-line steps and a cost line (OpenAI and Anthropic are charged per use, and a ChatGPT or Claude subscription does not include API access). Spending limit, workloads and usage fold under "More options". Free models remain the default. | tsc; vitest; build |
| C4 | The S&P 1500 import had never run; its "monthly" schedule was missing. | Monthly schedule added (the 3rd, 07:41 UTC). | wfcheck |
| C5 | No zero-cost board MCP discovery. | `boardmcp.mjs`: Dice and JobGet/Snagajob official MCP search, called directly with no model. It yields employer names that feed the employer-direct engine, at most 6 searches a board a run, **off until `DICE=on` / `JOBGET=on`**. | UNIT; live read-only probe |
| C6 | The MCP client was tied to one endpoint, and tool errors were opaque. | `zipmcp.mjs open({ endpoint })`; tool errors carry the tool's own words. | UNIT; probe |

## Checklist
| Item | Status | What was tested (class) | Remaining |
|---|---|---|---|
| **1 Application execution** | PARTIAL | Every lane on fixture sites, e2e 47407273374 (SIM). History: 30 days to 30 Nov, 243 sent, 169 receipts matched; 7 days: Greenhouse 46/69, Workday 134/351, Oracle 13/27 (PROD-SEND, old main). The 4 Dec Greenhouse/Oracle "broken adapter" alert is stale telemetry: 35 of 35 rounds in its window attempted nothing (PROD-RO). | The post-release real canary is the owner's (one Greenhouse application, owner only). |
| Round cadence and START latency | PASS | Apply rounds median 50 minutes apart (34 in 23 h, PROD-RO). START dispatches a forced round (watch "backfill"); a first application is possible within about 5–15 minutes when eligible jobs are queued (CODE plus PROD-RO run timings). | Measured live at the canary. |
| **2 Hot/warm/cold catalogues** | PASS (counts) | natcat 47385765704 (PROD-RO): 3,424,045 cold; 24,992 shortlisted; 10,636 unique on the shared list; 4,649 verified careers pages; 1,179 hiring in 30 days; monitored NJ 136 and remote 1,371; eligible 1,623. Resolver 355 a run, a full pass every 17 days. | Rotation, not "everything hourly". |
| **3 S&P 500/400/600** | PARTIAL | Report-only run 47417964409 (PROD-RO): S&P 500 read 500/500, S&P 400 381/400, S&P 600 535/600. All 1,416 already on file; 37 started from a guessed address. | The list reader misses 84 rows (S&P 400/600 table format). Monthly schedule added (C4). |
| **4 START, new and returning** | PASS on branch | C1 (UNIT). New member: 30-day window (`FRESH_DAYS = 30`). Returning: catch-up. Interrupted runs: a claim over 90 minutes old is re-offered and never resent (CODE, existing). | Release C1. |
| **5 Discovery sources** | PASS / external | Feeds (Remotive, Jobicy, RemoteOK, Himalayas, WWR, Working Nomads; Adzuna and Jooble need free keys), ATS readers, natcat, quick. **ZipRecruiter is not live**: the variable is unset in production, and its MCP answers 403 (Cloudflare) from GitHub runners. **Indeed:** 401, sign-in required, Claude-only. **Dice:** works, 5 listings with no sign-in. **JobGet/Snagajob:** works, 10 listings with no sign-in, apply links on the board. LinkedIn and Monster have no candidate-side product. | Terms for automated use are unconfirmed for Dice, JobGet and ZipRecruiter (their docs could not be read here). The owner reads them, then switches each on. |
| **6 Gmail sync** | PASS (≤30 min) | Mailbox read every ~25 minutes (`"mail":"done"` 13:57 to 17:44 in watch logs, PROD-RO). Overlap is blocked by a single-statement claim (CODE). Mail pipeline e2e 7/7 (SIM). | 10 minutes not adopted: the database is billed per awake hour (tick.ts), so it's the owner's cost decision. |
| **7 Résumé tailoring** | PARTIAL | Modes: original / smart / connected / premium. Premium uses the member's **own OpenAI or Anthropic key** (`resumemode.mjs`). Read-back verification refuses unsupported claims. | No new 95–99% alignment benchmark was built; requires measured postings. |
| **8 View Résumé** | PARTIAL | Each application keeps the exact submitted text, its SHA-256 and the file's hash (`resume_submissions`), shown in job detail (CODE). | The exact PDF/DOCX bytes are not kept. Since migration #29 the engine may only *read* a member's storage, so keeping members' files needs the engine-login cut-over or an owner-approved storage rule. |
| **9 Question Zero continuation** | PARTIAL | Every question on a stopped page is captured together ("Stopped before clicking: q1; q2; …"). Answering releases the posting through Resolve All. Replay: 583 parked, 0 wrong answers (PROD-RO). | **Not built:** a per-application "send this one now" while autopilot is off. It touches the autopilot gate, so it needs its own design and e2e before release. |
| **10 Employer accounts** | PASS (design) | `passwords.mjs makePassword`: a strong unique password per employer, sealed in `site_accounts`; CAPTCHA and MFA hand off to the member (CODE). | The member's ApplyNow password is **not** reused (not held in plain text; refused for security, as item 10 itself specifies). |
| **11 Performance** | NOT MEASURED | prodcheck 47410297432: 33/33 pages render with 0 errors (BROWSER, PROD-RO). | A timed profile (before/after) was not run. |
| **12 UI/UX** | PARTIAL | C2 and C3. | No full first-time-member walkthrough redone. |
| **13 Bring Your Own AI** | PASS on branch | C3. Keys are validated with the provider at once; revoke and replace are present (CODE). | — |
| **14 Tim Jones beta** | READY TO START | Isolation proven (30-member loadtest, LOCAL-DB). | The owner approves Tim; his metrics are read from counts only. |

## Owner actions
1. Run the one-application Greenhouse canary (GitHub → Actions → apply: `max_jobs`=1, `ats`=greenhouse, `submit` checked).
2. Read the Dice and Snagajob terms for automated use; if allowed, set repository variables `DICE=on` and/or `JOBGET=on`.
3. Dummy and test accounts: use an address on a reserved test domain, or list it in `TEST_ACCOUNT_EMAILS`. The engine then never leaves the fixtures for it.
4. Approve Tim's account in the panel.
5. Release this branch, after its CI, following the same plan as Vanguard (no migrations are needed).
