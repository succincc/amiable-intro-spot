# ApplyNow: final functional acceptance and beta readiness (4 Dec 2026)

**Branch and safety points**
- **Branch:** `beta-acceptance`, from released main `ed565756` (live build `2026-12-04-d6d134372acc`). Nothing on it is merged or published.
- **Rollback point:** `release/beta-1` (`70121677`).
- **Production changes made:** none. No migrations are needed for this branch.

**Statuses:** PASS / PARTIAL / FAIL / EXTERNAL BLOCKER / OWNER ACTION REQUIRED.

**Evidence classes:**
- **PROD-SEND:** a real submission.
- **PROD-RO:** production read-only (workflow logs, report-only runs).
- **BROWSER:** a real browser.
- **LOCAL-DB:** the real engine on a real Postgres and database API (e2e).
- **SIM:** fixtures.
- **UNIT:** tests.
- **CODE:** review only.

## Corrections made on this branch
| # | Defect found | Correction | Retest | Commit |
|---|---|---|---|---|
| C1 | START did not recover a stop. A member not read in the last run (new, or back after STOP) had a board's first read take only the last 3 days. On boards others read meanwhile, the postings were already "seen". | `quick.mjs` catch-up: each of their boards is read whole once. Every listed posting inside the window (since a day before they left, capped at 30 days) is judged for them alone. | UNIT | `6000b9c3` and earlier |
| C2 | Excessive yellow (`#fcd34d` in 70+ places). | Soft peach-coral `#f5a97f` (contrast 9.4:1). | tsc, vitest, build | same |
| C3 | Bring Your Own AI gave no guidance on keys or cost. | Key-page links, one-line steps and a cost line per provider; advanced settings folded away. Free models remain the default. | tsc, vitest, build | same |
| C4 | The S&P 1500 import had no monthly schedule. | Monthly schedule added (the 3rd, 07:41 UTC). | wfcheck | same |
| C5 | No zero-cost board discovery. | `boardmcp.mjs`: Dice and JobGet official MCP search yield employer names for the employer-direct engine. **Off until `DICE=on` / `JOBGET=on`.** | UNIT; live read-only probe | same |
| C6 | The MCP client was tied to one endpoint, and tool errors were opaque. | `zipmcp.mjs open({ endpoint })`; tool errors carry the tool's own words. | UNIT; probe | same |
| C7 | **No way to send one answered application while autopilot is off** (Question Zero continuation). | **"Send this application"** in a posting's details. See item 10. | vitest 6; UNIT; e2e `send-one` | `24879f08` |
| C8 | **Canary defect:** Greenhouse "location (city)" was left empty. The record says "Hamilton Township"; the picker lists "Township of Hamilton, New Jersey, United States" among neighbours and other states. | `cityOption`: the same place (X Township = Township of X; the same for borough, city, village and town) in the person's state. Never a neighbour, another state or a guess. | UNIT (10 cases including the canary's exact list) | `b5e4cca2` |
| C9 | S&P 400 read 381/400 and S&P 600 535/600. A row whose company has no Wikipedia article took its sector or city link instead, and was then dropped as a duplicate. | The company is read from the Security/Company column. One with no article is kept by name and starts from the existing address guess. | UNIT; live count (mcpprobe) | `a3e2c57e` |

## Directive checklist
| # | Item | Status | What was tested (class), run | Remaining / dependency |
|---|---|---|---|---|
| 1 | Application execution, every system | PARTIAL | **Greenhouse canary #694, run 47423661705 (PROD-SEND), detailed below.** Every lane on fixtures, e2e 47407273374 (SIM). 30-day history to 30 Nov: 243 sent, 169 receipts matched. 7-day results: Greenhouse 46/69, Workday 134/351, Oracle 13/27 (PROD-SEND). | Live canaries for Workday, Oracle, Lever, SmartRecruiters, iCIMS and the rest need the owner's separate go-ahead, one at a time (same command as #694 with `ats=<system>`). **Held by design:** Ashby, BambooHR and JazzHR answer Submit with a picture challenge, so they are handed to the member. |
| 2 | Timing and throughput | PASS | Apply rounds median 50 minutes apart (34 in 23 h, PROD-RO). START dispatches a forced round: first application within about 5–15 minutes when eligible jobs are queued. The canary took about 5 minutes from dispatch to the security code. | — |
| 3 | Hot/warm/cold catalogue | PASS (counts) | natcat 47385765704 (PROD-RO): 3,424,045 cold; 24,992 shortlisted; 4,649 verified careers pages; 1,179 hiring in 30 days. Resolver: 355 a run, a full pass every 17 days. | Rotation, not "everything hourly". |
| 4 | S&P 1500 coverage | PASS on branch | C9. **Before** (47417964409, PROD-RO): 500/500, 381/400, 535/600, and about 165 article-less rows mis-read as their sector or city (never imported: the import had not run). **After** (live count, mcpprobe 47433116537): S&P 500 500, S&P 400 **400**, S&P 600 **602** (dual share classes). 1, 44 and 209 of these have no article and start from the address guess. | Release C9; the monthly import then adds the recovered companies. |
| 5 | START, new and returning | PASS on branch | C1 (UNIT). New member: 30-day window. Returning: catch-up since a day before they left, capped at 30 days, so an absence longer than 30 days recovers the last 30 (older postings are stale). Interrupted runs are re-offered and never resent (CODE). e2e `start-stop` re-run on this head. | Release C1. |
| 6 | Discovery and job boards | PASS / OWNER ACTION REQUIRED | Feeds, ATS readers, natcat and quick reader live. Dice and JobGet are built and **off** (your instruction). See the board table below. | Turn on Dice or JobGet only after each provider's written permission. |
| 7 | Gmail lifecycle | PASS (≤30 min) | Mailbox read about every 25 minutes (PROD-RO), with no overlap (CODE); mail e2e 7/7 (SIM). Canary acknowledgement: see the canary block below. | 10-minute event-driven sync: Gmail push needs a Google Cloud Pub/Sub topic (free tier) and a public receiver. The database is billed per awake hour, so it is the owner's cost decision. Not adopted. |
| 8 | Résumé tailoring | PARTIAL | Modes: original / smart / connected / premium. Premium uses the member's own OpenAI or Anthropic key (`resumemode.mjs`). Read-back refuses unsupported claims. Canary: pre-tailored, 1 page, read-back passed, ATS match 33%→35%. | **The ≥100-posting benchmark was not run in this pass.** Premium-key verification needs a real member key: no paid call was made. |
| 9 | Exact submitted-résumé viewer | PARTIAL | Each application keeps the exact submitted text, its SHA-256 and the file hash (`resume_submissions`), shown in job detail (CODE). | Keeping the PDF/DOCX bytes needs an owner-approved storage rule: since migration #29 the engine may only read members' storage. Not weakened. |
| 10 | Question Zero continuation and per-application send | PASS on branch (e2e pending) | C7, detailed below. | Release C7. |
| 11 | Employer account creation | PASS (design) | `passwords.mjs makePassword`: a strong unique password per employer, sealed in `site_accounts`. CAPTCHA and MFA are handed to the member (CODE). | **The ApplyNow password is never reused** (refused for security, per item 11 itself). |
| 12 | Website performance | NOT MEASURED | prodcheck 47410297432: 33/33 pages render with 0 errors (BROWSER). | No timed before/after profile in this pass. |
| 13 | UI and first-time walkthrough | PARTIAL | C2, C3, C7. | Full browser walkthrough not redone. |
| 14 | Bring Your Own AI | PASS on branch | C3. Keys are validated with the provider immediately; revoke and replace exist (CODE). | — |
| 15 | Tim Jones monitoring | READY | Isolation proven (30-member loadtest, LOCAL-DB; e2e `send-one` member isolation). See the Tim plan below. | Owner approves Tim's account. |
| 16 | Zero mandatory cost | PASS | Nothing added that charges. Premium résumé and BYO AI are optional, on the member's own key. | — |
| 17 | Release rules | PASS | No merge, publish, migration, paid call or real application in this pass beyond the owner's own canary. | Final certification on the final head (below). |
| 18 | Persistent tracker | PASS | This file. | — |

**Canary #694 detail (item 1):**
- Owner only; one Greenhouse posting.
- Pre-tailored 1-page résumé (read-back passed), plus a 185-word cover letter.
- Work authorization and sponsorship came from confirmed facts.
- Read-back before Submit: 0 required fields empty.
- Security code fetched from the inbox and accepted; evidence 1 kept; `resume_submissions` 1; dedupe 315.
- **Defects:** city left empty (fixed, C8). The phone country picker "did not take", but the field is optional and the phone was sent as typed (+1 default). Recorded and not fixed in this pass.

**Item 10 detail (C7):**
- **Panel:** "Send this application" in a posting's details, written with the member's own session (row rules apply).
- **Refused** when the application:
  - was sent, or may have been (pressed, unconfirmed, interrupted, uncertain hold);
  - is being sent now;
  - is on a system every round holds (Ashby, BambooHR, JazzHR, or an employer's own site).
- **Engine with autopilot off:** takes only those rows, with the queue's own claim rules (fewer than 3 attempts, nothing pressed, no uncertain hold), and keeps every round's holds. It re-reads the authorization right before Submit.
- **Cancel and STOP** withdraw it, including one being filled in at that moment (Submit is then not pressed). It lapses after 24 hours, and the autopilot switch is never touched.

## Board connectors (MCP addendum)
| Provider | Official Claude connector | Direct MCP from our runner | Sign-in | Automated discovery for all members | Blocker / next step |
|---|---|---|---|---|---|
| Indeed | Installed on the owner's claude.ai account, state **needs reconnect**; not loaded in this session | 401: sign-in required | OAuth, per person | **No.** A personal connector is for that person's own Claude session. Using it as a shared production feed would turn a Claude subscription into a shared API, which is forbidden. | Reconnect in claude.ai Settings → Connectors for personal assisted discovery. Production access needs Indeed's partner programme. The Publisher JS plugin is for publishers showing Indeed jobs on their own site; it is not a candidate-apply route. |
| ZipRecruiter | Installed, sign-in-free, **not connected**; not loaded | 403 from GitHub runners (Cloudflare, before the MCP layer) | none for basic search | Not today | The 403 is a network-level block of datacenter addresses, not a missing client setting. Ask ZipRecruiter to allowlist, or use the connector in a person's own Claude session. |
| Dice | not installed | answers, 5 listings, no sign-in | none | Built, **off** | Written permission for recurring automated use. |
| JobGet / Snagajob | not installed | answers, 10 listings, no sign-in | none | Built, **off** | Same. |
| LinkedIn, Glassdoor, Monster | no candidate-side connector found | — | — | No | Never automated or scraped (standing rule). |

**Claude-mediated workflow (optional, per person):**
1. The member, in their own Claude session with their own connected Indeed or ZipRecruiter, searches.
2. They copy the employer and posting links into ApplyNow.
3. The resolver finds the employer's own careers page, and the engine applies there.

No token is extracted, no account is shared and no client is impersonated.

## Tim Jones monitoring plan
- **Day 0:** approve the account. Tim onboards, presses START, and the first forced round runs within about 15 minutes.
- **Daily, from counts only:** applications sent, confirmations matched, needs-you items, errors per run, and any "sent twice" (must stay 0).
- **Stop rule:** any duplicate, a wrong-person detail or an uncertain send makes the owner press STOP for Tim. Find the cause before resuming.

## Owner actions
1. Approve Tim's account in the panel.
2. Release this branch after its CI, by the same plan as Vanguard (no migrations).
3. Optional:
   - one live canary per further system, separately authorized;
   - reconnect Indeed and connect ZipRecruiter in claude.ai for personal use;
   - ask Dice and JobGet for written permission.
