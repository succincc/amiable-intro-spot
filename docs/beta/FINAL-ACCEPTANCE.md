# ApplyNow — final master acceptance report (4–5 Dec 2026)

**Release candidate:** `beta-acceptance` (final head below) (a fast-forward of released main `ed565756`; no history rewritten).

**Statuses:**
- **PASS** — verified with the evidence given.
- **PARTIAL** — works, with the named gap and next step.
- **FAIL** — does not work.
- **EXT** — external restriction (provider or employer).
- **OWNER** — needs the owner's authorization, credentials or participation.

**Evidence classes:**
- **PROD-SEND** — a real submission.
- **PROD-RO** — production read-only.
- **LOCAL-DB** — the real engine on a real Postgres and database API.
- **SIM** — fixtures.
- **UNIT** — tests.
- **BROWSER** — a real browser.
- **CODE** — review only.

Nothing in this pass sent an application, an email or a call, or made a paid model call. The only live submission is the owner's own Greenhouse canary, #694.

## Results at a glance
| Measure | Before | After |
|---|---|---|
| Résumé alignment, 150 real postings: median | 92 (original) | **97** (sent version) |
| Résumé alignment, 150 real postings: mean | 73.3 | 76.8 |
| Postings where tailoring scored lower | 13 of 150 | **0 of 150** |
| Essential qualifications dropped by tailoring | 6 | **0** (227/227 shown) |
| Unsupported claims added by tailoring | — | **0** (7 flags are identical on the unchanged original: verifier terms, not inventions) |
| 50-posting fictional benchmark (sent version): ATS match | 56% | **70%** |
| Same, with boilerplate around each posting | 34% | **70%** |
| Same, semantic alignment | — | **98.5** |
| S&P 400 / S&P 600 constituents read | 381 / 535 | **400 / 602** (dual share classes) |
| Home on a 4G phone: JavaScript / ready | 412 KB / 4.55 s | **333 KB / 3.51 s** |
| New member's Home before START | 412 KB / 4.63 s | **234 KB / 3.39 s** |
| START click to Running | 1.32 s | **0.92 s** |
| Page change on a phone | 344–393 ms, 3 calls each | **82–161 ms, no calls** |
| Home server calls / realtime channels | 7 / 5 | **5 / 2** |
| Phone blocking time | 201 ms | **130 ms** |

## Corrections in this release (all retested)
| # | Defect | Correction | Proof |
|---|---|---|---|
| C1 | START recovered only 3 days after a stop or for a new member | Per-member catch-up, up to 30 days (`quick.mjs`) | UNIT |
| C2 | Yellow in 70+ places | Soft coral `#f5a97f` | build |
| C3 | Bring Your Own AI unclear | Key links, steps, cost lines; advanced folded | build |
| C4 | S&P import never scheduled | Monthly, the 3rd | wfcheck |
| C5–C6 | Board MCP discovery, MCP client | Dice/JobGet built, **off** pending permission | UNIT; live probe |
| C7 | No per-application send with autopilot off | **Send this application** (see 13) | e2e `send-one` 15/15 |
| C8 | Greenhouse city left empty in the canary | `cityOption`: same place, the person's state | UNIT |
| C9 | S&P 400/600 rows lost; sector/city read as companies | Company column by header; red links kept by name | live count |
| C10 | The ATS match counted about-us, benefits and EEO text; requirement lines never weighted | `ats.mjs`: requirement sections only, requirement lines ×3, word forms | UNIT; bench |
| C11 | **The posting's own title counted as the person's evidence of a skill** (an "account management" competency added for someone who never claimed it) | `ats.mjs` and `resumeverify.mjs`: title and employer are never evidence; the read-back is strictly stricter | UNIT |
| C12 | Tailored page could show fewer qualifications or score lower than the original | `tailorpick.mjs`: the first version that loses nothing, otherwise the original | tailorbench 47441191133 |
| C13 | Anthropic premium pages recorded as provider "openai" | The right provider recorded | UNIT |
| C14 | No exact submitted file kept | Kept at `u/<member>/sent/<job>/<sha256>.pdf\|docx`, never overwritten; View/Download with the member's own session and a hash check | UNIT 6; vitest 7; SQL test 24/24 |
| C15 | Every signed-in page loaded onboarding and Settings code; Home loaded charts always; 5 realtime channels; START waited on 5 refetches | Code split, shared channels, optimistic START | BROWSER timings |
| C16 | Onboarding dead ends: pasted résumé refused; distance step saved nothing; a "Start" button started nothing; wrong copy; "Stopped" before first START | Each fixed | BROWSER walkthrough 375/1280 px |
| C17 | e2e `start-stop` could read an application cleared before STOP as sent after it | STOP and the in-hand count in one statement | LOCAL-DB 6/6 (also 6/6 on released main) |
| C18 | A fresh-only round could abandon a claimed authorized application | Guarded | UNIT |
| C19 | **Paylocity: 87 tried, 0 sent, none ever asked of the person.** The page marks required boxes without the HTML attribute, and "Next Step" refused silently, so each was filed "no submit button" (owner-authorized rehearsal 47452031600, nothing pressed) | Required read as the page marks it (aria-required, required wrapper, asterisk). A screen that won't move on asks those boxes of the person together (Question Zero) | UNIT; realistic-form e2e |
| C21 | Gmail worst-case gap 122 min (median 25) | The watch clock waits for its turn, asks again after "not due", and retries a refused hand-on | UNIT 4; simulated worst 31 min; wfcheck |
| C20 | Home showed "Resolve all"/"Confirm" with nothing to do; no now-vs-history split; 24 px tap targets; render-blocking font | Shown only when needed; "Right now" vs "History · period" with confirmed rate; 44/40 px targets; non-blocking font | vitest +2; screenshots |

## Checklist
### 1. Application execution and reliability — **PARTIAL**
| Requirement | Status | Evidence / next step |
|---|---|---|
| Submits through supported ATSs | PARTIAL | 14 days, PROD-SEND: Workday 169, Greenhouse 69, Oracle 15, SuccessFactors 3, Ashby 2; **74% employer-confirmed (198 of 266)**. Lever, iCIMS, UKG, ADP, Workable, SmartRecruiters and Paylocity: 0 recent sends (below). |
| Each adapter tested individually | PARTIAL | Every lane on fixtures, e2e 47407273374 (SIM). Live: Greenhouse canary #694. A one-application canary per remaining system needs the owner's go-ahead (OWNER). |
| SmartRecruiters | EXT | 40 tried, 40 stopped at an employer human check. Handed to the member; never bypassed. |
| Ashby, BambooHR, JazzHR | EXT | Submit answers with a picture challenge, so held from automatic rounds and handed to the member. |
| Paylocity | PASS on branch (fix); live send pending | Owner-authorized rehearsal found the cause (C19); fixed. Paylocity postings now come to the member as questions instead of dead ends. First live Paylocity send follows the member's answers. |
| ApplicantStack, Harver | PARTIAL | Reached through the general form-filler and employer links; no dedicated adapter. Recorded, not built (new feature). |
| Required fields complete and accurate | PASS | Read-back before every Submit; canary 0 required empty (PROD-SEND). |
| City, state, country, phone, address | PASS / PARTIAL | City fixed (C8). Phone country picker "did not take" on the canary: optional field, likely shows a flag only; unconfirmed without the live page. |
| Résumé and documents attached | PASS | Canary: pre-tailored PDF, read back (PROD-SEND). |
| Submission evidence recorded | PASS | `application_evidence`, `resume_submissions` (canary). |
| Confirmation emails reconciled | PASS | Canary confirmed, 2 emails linked; all 5 confirmations in 36 h linked (PROD-RO 47441191133). |
| Never-sent not shown as sent | PASS | Read-back and begin_submit gate; uncertain sends held (CODE, e2e). |
| Duplicates prevented | PASS | sentTwice 0 in every e2e scenario; 30-member loadtest. |
| Recoverable failures retried safely | PASS | Fewer than 3 attempts; nothing pressed is retried (e2e). |
| Interrupted applications resume, never duplicated | PASS | e2e killed-mid-submit, signal-at-submit (final run). |
| Human checks identified and handed over | PASS | `captcha` hand-off; SmartRecruiters 40/40 classified. |
| Greenhouse canary still functional | PASS | No Greenhouse adapter regression: unit and e2e. |

### 2. Timing and throughput — **PASS**
| Requirement | Status | Evidence |
|---|---|---|
| How often applications are processed | PASS | Apply rounds: 34 in 24 h, median gap 50 min (PROD-RO). Quick reader: 28 runs, median 50 min. |
| START to first attempt | PASS | START dispatches a forced round: about 5–15 min when eligible jobs are queued. Canary: dispatch to security code about 5 min. |
| Discovery to confirmed submission | PASS | Fast lane: qualified to sent, median 31 min. Workday: qualified to sent median 2.1 h, sent to confirmed 0 min median. Greenhouse: 5.6 h / 1 min (PROD-RO). |
| Prioritized by recency, eligibility, preferences | PASS | Fast lane plus fit-rank claim order (e2e with migrations). |
| Lanes and safe concurrency | PASS | Per-ATS lanes; 3 people side by side; 30-member load (final run). |
| Zero added cost | PASS | Existing runners. |
| Dashboard shows progress; history vs current | PASS on branch | "Right now" (sent today, waiting on you) vs "History · period" with confirmed rate (C20). |

### 3. Hot / warm / cold catalogues — **PASS**
natcat 47385765704 (PROD-RO): 3,424,045 cold; 24,992 shortlisted; 10,636 unique on the shared list; 4,649 verified careers pages; 1,179 hiring in 30 days; monitored NJ 136 and remote 1,371. Resolver: 355 a run, a full pass every 17 days, repairing dead links. Reported separately as catalogued / verified / monitored.

### 4. S&P 1500 — **PASS on branch**
- S&P 500 500, S&P 400 400, S&P 600 602 (live count, mcpprobe 47433116537).
- Sector and city names are no longer read as companies.
- 254 without a Wikipedia article start from an address guess, which the resolver verifies or drops. Its reasons are recorded per employer.
- Monthly schedule active once released.

### 5–6. START, new and returning — **PASS**
- **New member:** 30-day window.
- **Returning:** catch-up since a day before leaving, capped at 30 days. A 14-day stop recovers 14 days. Absences over 30 days recover the last 30.
- **Concurrency:** each member is independent (e2e start-stop 6/6, fair-share, 30-member isolation).
- **STOP:** holds further sends at the button (stop-at-submit 9/9), and also withdraws single authorizations.
- **START responsiveness:** 0.92 s to Running with an instant pending state (C15).

### 7. Discovery and job boards — **PASS / EXT**
- **Employer-direct readers, ATS readers, public feeds:** working (PROD-RO counts).
- **Indeed connector:** connected and searched, read-only (10 results, Indeed links only, one 18 months old).
  - Automated import for all members: **EXT** (partner programme; Indeed's terms bar automated Indeed Apply).
  - Personal route: paste the employer page into "Add a company by URL".
- **ZipRecruiter connector:** connected and searched (853 results). 4 of 5 lead to the employer's own system.
  - `create_application` / `submit_application` work only for a member signed in to their own ZipRecruiter in their own Claude session, with answers they give. ApplyNow may not hold their tokens (ZipRecruiter terms): **EXT**.
  - Direct MCP 403 from runners: **EXT** (Cloudflare). The request to send is in `ACCEPTANCE.md`.
- **Dice, JobGet:** built and **off**. **OWNER**: written permission, then set `DICE=on` / `JOBGET=on`.
- **LinkedIn, Monster, Glassdoor:** no candidate-side connector; never automated. **EXT**.

### 8. Email and communications — **PASS (SIM / PROD-RO), live sends not exercised**
- Mail pipeline e2e passed in the final run: recognition, reconcile, idempotent, per person; mailbox `--apply` readiness.
- Confirmations matched live: canary; 74% confirmed over 14 days.
- Verification codes read live: canary 8/8.
- Outbound replies, follow-ups and calls are not exercised live: they need separate authorization (**OWNER**). Their e2e and unit coverage stands from earlier certifications.

### 9. Gmail frequency — **PASS on branch (measure after release)**
- **Fix** (C21, `mailclock.mjs`, `watch.yml`):
  - The real mail reader is the watch clock. An ask that came a few seconds early was told "not due", which doubled the gap to about 50 minutes.
  - One refused hand-on could stall it until a GitHub timer fired.
  - Now the run waits for its turn, asks again when told "not due", and retries a refused hand-on twice.
  - Same number of asks a day; the panel's 25-minute rule is unchanged.
- **Expected worst gap about 31 min**, from a simulated month. It will be confirmed from production records after release.
- **Before:**
- Mail turn: 50 runs in 24 h, **median gap 25 min, longest 122 min** (PROD-RO).
- The long gaps are GitHub's scheduler running late, not overlap; overlap is blocked by a single-statement claim.
- Nothing is missed between rounds: each read starts from the last processed time.
- Ten-minute and event-driven syncs (Gmail push needs a Pub/Sub topic and a receiver) are **OWNER** cost decisions; not adopted.

### 10. Résumé tailoring — **PASS (truthful), target 95–99 met at median**
- **Benchmark:** 150 real postings, 0 lower, median 97 (table above).
- **Why the canary scored 33→35%** (C10, C11):
  - mostly **fit** — the posting wanted partner, CRM, B2B and SaaS experience the record does not show;
  - partly **scoring** — boilerplate was counted;
  - one **tailoring truthfulness bug** — the title was used as evidence. Fixed.
- **Premium path:** uses only the member's own key (`resumemode.mjs:250/269/286`; RLS on `user_keys`); no owner or shared key. Output passes the same read-back. Unit-tested with a stubbed network; no paid call made.
- Internal alignment is not an employer's ATS ranking.

### 11. Exact submitted résumé viewer — **PASS on branch; OWNER: one migration**
- Built (C14).
- Older applications keep the text view, plus their own uploaded file when the hash matches.
- **Needs migration `20261215100000_submitted_resume_files.sql`** (Lovable message below).
- Not verified: whether Supabase Storage passes `x-act-as` through to the database. If it doesn't, uploads stay refused (safe) and the text view remains.

### 12. Question Zero, resolution — **PASS**
- Replay over 583 parked postings with 0 wrong answers (PROD-RO, Vanguard).
- Every stopped question is captured together; Resolve All e2e 13/13.
- Protected facts are never guessed (fact gate).

### 13. Question Zero, continuation — **PASS**
- `send-one` e2e 15/15 (LOCAL-DB; final GitHub run below):
  - the authorized application is sent once;
  - nothing else of the person's is sent;
  - systems and sites every round holds are left alone;
  - a pressed-before posting is never resent;
  - lapsed and cancelled authorizations are not sent;
  - STOP withdraws a waiting authorization and holds the button on one being filled in;
  - members are isolated, and a second round sends nothing.
- Resolve All resumes answered postings while autopilot is on (13/13).

### 14. Employer accounts — **PASS (design); live registrations seen**
- `passwords.mjs`: a unique strong password per employer, sealed.
- CAPTCHA and MFA are handed to the member; SuccessFactors registrations were recorded in production.
- The ApplyNow password is never reused.

### 15. Website performance — **PASS (measured)**
- Before/after numbers are in the table above. Method: production build, CDN-like gzip, Playwright, median of 5, desktop / phone CPU×4 / 4G.
- Fonts no longer block rendering (C20).
- Database scale is covered by the 30-member load test. A large-history UI load was not timed in a browser.

### 16–17. UI and onboarding — **PASS**
- 18-step walkthrough at 375 and 1280 px with no horizontal scroll; dead ends fixed (C16).
- Polish fixed (C20): shortcuts shown only when needed; tap targets at least 40 px; non-blocking fonts.
- **Left:** 18 steps is long, which is a product decision rather than a defect.
- Registration and approval of a real member is **OWNER** (Tim).

### 18. Bring Your Own AI — **PASS**
- Free AI by default.
- OpenAI and Anthropic: direct key links, cost line (a ChatGPT or Claude subscription is not API access), validated, replace/revoke.
- Provider recorded correctly (C13).
- No official OAuth for third-party API keys exists for these providers; keys are the supported method.

### 19. Vanguard and MCP — **PASS**
- Assessment lane: synthetic pages and the database side (final run).
- Owner least privilege (final run).
- Earlier certifications stand; nothing removed (regression: unit 1,613, vitest 1,426).

### 20. Tim Jones beta — **IN PROGRESS (second report fixed)**
Ready. Plan in `ACCEPTANCE.md`: Tim registers and the owner approves him; counts-only monitoring; stop rule on any duplicate or uncertain send.

Fixed after Tim's second report (5 Dec 2026):

| Report | Cause | Fix |
|---|---|---|
| J&J Workday stopped at a sign-in page, no account, no confirmation email | `create_accounts` defaulted to false, so accounts were off for everyone who never opened Settings | Accounts and password recovery are on for every member unless they turn them off (`standing.mjs` `accountsOn` / `recoveryOn`, Settings records the opt-out). Migration `20261216100000` sets both defaults and existing rows. Postings parked under the old default are offered once more (`refixed.mjs` `accounts-default-on`). |
| "Have you ever been employed by us / Stripe / a current or previous Pathward employee?" asked | The No needed the member's confirmed complete-history statement | `ownerrules.mjs`: an employer the résumé and work history do not name is No for every member, never asked; a follow-up for its details is N/A. |
| "Are you related to / in a close relationship with any Pathward employee?" asked | Relatives defaulted to "unsure" | Relatives, family, close relationships and people known at the employer are No; the defaults are "none". A member's own list or "unsure" still wins. |
| "8 needs you, but where?" | The number was not a link | "Waiting on you" opens the whole list and moves focus to it. |
| Human check at ElevenLabs (Ashby) | A check only a person may pass | Not bypassed. The posting is set aside as optional, never counted as waiting on the person, and the next match is applied to. `HANDOFF_MODE=employer` already applies wherever an employer's form carries no check. |
| AI key card: model typed, price fields confusing | Model, prices and limit had to be typed | Set automatically when a paid key is saved; only the monthly limit is shown; model and prices are under Advanced. |
| Background | Owner request | Static liquid glass (no animation, so the blurred cards never re-render); lightest point keeps ice text at 5.95:1. |

Fixed after Tim's third report (overnight, 5 Dec 2026):

| Report | Fix |
|---|---|
| Site stood blank for minutes; "Status unknown" | The door check shows "Opening ApplyNow" and gives up after 12 s with Try again; the page shell asks for its summaries every 2 min, not every minute; the review reads the newest 2,000 parked postings at most. |
| Onboarding Continue slow | Each step read the whole review (every parked posting, answer and employer); it now reads the profile and the confirmations only (same result, held by a test). |
| "The questions every application asks" did not load | Same cause (the whole review on a host with a per-request CPU limit); capped as above. |
| Address typed by hand | Typing the street offers addresses (free open-map search); choosing one fills town, state, ZIP, country; a ZIP alone fills town and state; the state is kept as its code. |
| Years of experience typed by hand | Filled from the work history (first start year to now). |
| Pay as yearly only | Hourly and yearly boxes, either filling the other (2,080 hours). |
| "Saved as your answer" | Saved quietly. |
| Privacy page named the host | Describes the host's analytics without naming it. |
| Reset a member | Admin "reset to new": everything but the login and the approval, sent postings remembered so none is applied to twice. |
| Welcome intro before sign-up | Shown once on the first sign-in after approval, then onboarding. |

Never weakened: work rights, sponsorship, citizenship, criminal history, termination, a skill, a duration or an employer named on the résumé are never answered by these rules (33 look-alike questions held in `unit.mjs`). Every benchmark set holds no wrong answer (answerbench dev and both held-out sets, the independent accuracy set, production wordings, zero blockers, the option corpus).

### 21. Security and isolation — **PASS**
- 30-member isolation (final run).
- Sealed secrets; RLS on every table; new storage rule is INSERT-only and member-scoped.
- Door check reuse capped at 30 s, with RLS behind it.
- No guard weakened. Migrations: additive, idempotent; all applied in e2e with migrations (final run).

### 22. Zero mandatory cost — **PASS**
Existing GitHub runners, Supabase and Cloudflare. Premium tailoring and AI keys stay optional and member-funded.

### 23. Final certification — see the run table below.

## Certification runs
| Check | Where | Result |
|---|---|---|
| Unit (engine guards) | local, final head | **1,618 / 1,618** |
| Component (vitest) | local | **1,428 passed, 0 failed** |
| TypeScript, production build | local | clean / built |
| CI (`checks.yml`) | 47445064195 (`c1c3ed81`), 47453538136 (`94590eed`) | success / *final* |
| Loadtest: 30-member isolation and storage rule | 47445114407 | **success** |
| e2e sizes 2–30 members (load, isolation) | 47445065004 | **success** |
| Certification scenarios, every migration (LOCAL-DB, real engine and database API) | 3 parallel streams | **all 18 passed**; `backup-restore` runs on GitHub (needs its container) |
| e2e all scenarios, every migration | 47445061852 | *final* |
| Résumé benchmark, 150 real postings | 47441191133 | 0 lower, median 97 |
| Greenhouse canary reconciliation | 47441191133 | confirmed, 2 emails linked |

## Verdict
**CONDITIONAL GO for Tim's beta. Not FULL GO**, because two internal items remain:
- the first live Paylocity send after the fix;
- confirming the Gmail worst-case gap of about 31 min from production records after release.

Everything Tim touches on day one is verified:
- onboarding;
- START/STOP;
- discovery;
- tailoring that is never worse than his own résumé;
- send-one;
- Question Zero;
- isolation;
- confirmation matching.

**Owner actions:**
1. Lovable: apply migrations `20261215100000_submitted_resume_files.sql` and `20261216100000_accounts_default_on.sql`, then publish.
2. Approve Tim after he signs up.
3. Optional:
   - one-application canaries for the other systems (Actions → apply, `max_jobs` 1, `ats`, submit);
   - provider permission emails;
   - authorize a live reply, follow-up and callback test.
