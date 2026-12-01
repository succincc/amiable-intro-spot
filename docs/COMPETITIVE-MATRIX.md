# Competitive matrix (apx/ux, 1 Dec 2026)

ApplyNow against the publicly documented capabilities of Sprout, Sorce,
JobCopilot, LoopCV, Simplify, LazyApply, Jobright, Teal, Careerflow, Huntr and
AIApply.

## How to read this

- **Sources.** Competitor facts come from web search results, 1 Dec 2026.
  This session's network refused direct fetches of vendor sites (for example
  jobcopilot.com, simplify.jobs and loopcv.pro all failed to resolve), so
  vendor pages were not read directly.
- **Claim types.** Every competitor fact is one of:
  - **M**: the vendor's own marketing or store listing;
  - **R**: a third-party review. Many of these are written by competitors (LoopCV, Scoutify, scale.jobs and Jobright publish reviews of rivals), so they are biased;
  - **V**: independently verified. No row reaches V: no controlled, independent test of interviews per application was found for any product, ApplyNow included.
- **Prices and daily limits.** Where sources disagree, the range is shown. Check the vendor's checkout before relying on any number. No competitor number here was invented or measured by us.
- **ApplyNow status words:**
  - built;
  - tested (isolated);
  - on main;
  - published;
  - proven in production, with a run id.
- **ApplyNow production figures:**
  - last 7 days: 42 sent of 111 attempted, 33 confirmed by the employer, 0 interviews, 1 rejection (verify run 46663994183, docs/FINAL-ACTIVATION-REPORT.md section 3.1);
  - today: 0 sent of 21 tried. Stops were 15 questions the record does not hold, 3 human checks after the press, 2 portal sign-ins and 1 program defect.
  - These counts are too few to compare outcomes with anyone. We have no competitor interview rates that are independently measured.

## Sources

| Product | What it is (claim type) | URLs |
|---|---|---|
| Sprout | Mobile app: swipe to apply. An AI agent submits on the employer's site, with optional review first, and writes tailored resumes and cover letters. Subscription only; reported price ranges from about $19.99 a week to $39.99 a month (M, R). | https://apps.apple.com/us/app/-/id6740011494 ; https://scoutify.com/blog/sprout-review/ |
| Sorce | YC-backed "Tinder for jobs": swipe right and an agent fills and submits on the employer site, with a tailored cover letter. Credits or passes ($14.99 a week, $39.99 a month in the App Store). Interview claims are unverified (M, R). | https://apps.apple.com/us/app/sorce-ai-job-search/id6504584959 ; https://www.ycombinator.com/companies/sorce ; https://finance.yahoo.com/news/tinder-jobs-app-claims-apply-173148641.html |
| JobCopilot | Cloud auto-apply with optional review mode. Reported 20 a day (Premium) to 50 a day (Elite); about $9.99–$56 a month depending on source; no free trial. Billing complaints; Trustpilot about 2/5 (R). | https://blog.loopcv.pro/jobcopilot-review/ ; https://www.loopcv.pro/directory/jobcopilot/ ; https://bestjobsearchapps.com/articles/en/7-automated-job-application-services-2026-pricing-features-risks-compared |
| LoopCV | Server-side daily auto-apply "loops", recruiter email finding and sending, CV A/B testing and open/reply analytics. Free plan with daily caps; paid from about €9.99 a month (M, R). | https://loopcv.pro/pricing ; https://blog.loopcv.pro/loopcv-free-vs-paid/ ; https://scoutify.com/blog/loopcv-review/ |
| Simplify | Free browser autofill on 100+ portals (Workday, Greenhouse, iCIMS, Taleo, Lever, SmartRecruiters …), free tracker and Gmail integration. Simplify+ adds AI tailoring, cover letters, answers and "Autopilot". User counts vary across its own pages (M, R). | https://simplify.jobs/copilot ; https://help.simplify.jobs/articles/5623502-whats-included-in-simplify-features-and-pricing ; https://www.adzuna.co.uk/blog/simplify-jobs-review-alternatives-2025/ |
| LazyApply | Browser bot mainly for LinkedIn Easy Apply, Indeed and ZipRecruiter. Annual plans $99/$149/$999 for 15/150/1,500 a day. Trustpilot about 2/5; reports of wrong answers and ToS risk (R). | https://resumly.ai/answers/lazyapply-review ; https://au.trustpilot.com/review/lazyapply.com ; https://scale.jobs/blog/lazyapply-risk-profile-banned-linkedin |
| Jobright | Matching copilot with per-job tailoring, an extension and the "Orion" agent. Auto-apply is described as beta; consumer price shown only after sign-up (R). | https://www.theregister.com/2025/06/24/ai_may_take_jobs_but/ ; https://atsverification.com/blog/jobright-ai-review-2026/ ; https://www.loopcv.pro/directory/jobright/ |
| Teal | Tracker with a Chrome extension (40+ boards), AI resume builder, match score and contacts CRM. Free tier; Teal+ about $9–29 a month. Not an auto-applier (M, R). | https://chromewebstore.google.com/detail/teal-free-job-search-cont/opafjjlpbiaicbbgifbejoochmmeikep ; https://blog.loopcv.pro/teal-hq-review/ |
| Careerflow | LinkedIn profile optimizer, kanban tracker, limited autofill. Free plus Premium (about $44.99 a month on its pricing page). Not an auto-applier (M, R). | https://www.careerflow.ai/pricing-page ; https://blog.loopcv.pro/careerflow-review/ |
| Huntr | Tracker, autofill extension, keyword-based tailoring. Free tier (tracking up to about 100 jobs); Pro $30–40 a month (M, R). | https://huntr.co/pricing ; https://app.huntr.co/product/job-tracker |
| AIApply (extra) | Writing toolkit (resume, cover letter, Interview Buddy). Auto-apply sold separately, about $49–149 a month for 100–250 applications. Complaints about add-on pricing (R). | https://jobright.ai/blog/aiapply-review-2026-how-it-works-pricing-and-honest-user-experiences/ ; https://www.g2.com/products/aiapply-aiapply/pricing |
| Industry risk | LinkedIn and others restrict automation; high-volume tools apply into scam or ghost postings. No independent effectiveness study was found (R). | https://www.jobscan.co/blog/auto-apply-job-tools/ ; https://blog.loopcv.pro/is-it-safe-to-auto-apply/ |

## The matrix

How to read the columns:

- **Has it / complete:** ✔ complete, ◐ partial, ✘ absent.
- **Proven:**
  - P: proven in production, with a run id;
  - I: tested isolated only;
  - B: built only.
- **Vs best rival:** the rival with the strongest documented claim, and whether ApplyNow is inferior, comparable or superior on the evidence. "Unknown" means there is no comparable measurement.
- **Free?:** whether the improvement is feasible at zero cost.

| # | Capability | ApplyNow: has it / complete | Proven | Our evidence | Best documented rival | Vs rival | How to improve | Free? |
|---|---|---|---|---|---|---|---|---|
| 1 | Unattended submission on employer sites (cloud, no browser open) | ✔ | P | 42 sent and 33 employer-confirmed in 7 days (verify 46663994183) | JobCopilot, LoopCV, Sorce, Sprout (M/R) | Comparable in kind. Volume is inferior (0 sent today); rival volume is unverified. | Close the answer gap (B1: 147 distinct items) and the supply gap (C10) | yes |
| 2 | Applicant tracking systems covered | ◐ Greenhouse, Lever, Workday, SmartRecruiters, Paylocity, UKG, eightfold, pinpoint (Ashby, BambooHR, JazzHR held; iCIMS refuses runners; UKG sign-in only) | P for some lanes | Lane counts in queue; HOLD_SYSTEMS | Simplify autofill: 100+ portals (M) | Inferior in breadth for autofill; rivals' unattended breadth is unknown | Per-system selftests (selftest-*.mjs); release held systems when measured | yes |
| 3 | Assisted mode for what cannot be automated (person in the loop) | ✔ Chrome extension and "apply yourself" handoff with ready answers | I/P (handoffs recorded) | extension/, apply-yourself-card | Simplify (free autofill, M) | Comparable | Auto-resume after a human check (H7) | yes |
| 4 | Truthful screening answers: never guess authorization, sponsorship, disability, veteran or criminal answers; provenance kept | ✔ | P (stops counted, 15 today, rather than guessed) | factgate, provenance, standing answers; stops in report 3.1 | LazyApply: reported wrong answers (R); JobCopilot: phishing after low thresholds (R) | **Superior** on the evidence: we stop instead of guessing; no rival documents this | Fewer stops through one-time answers (Resolve All, standing answers) | yes |
| 5 | One-time answers reused everywhere, plus "Resolve All" | ✔ | I; P for the engine pass (resolve restored, measured healthy) | resolve_passes; journey in LOVABLE-APEX Part 3 | Simplify+ answers (M) | Comparable to superior (scoped, dated authorization) | Fixes 3 and 5 in LOVABLE-APEX | yes |
| 6 | Per-job resume tailoring | ✔ in-house first (owner-approved; comparison passed) | on main; production rows not read by this agent | resumecraft-v3; read-back check | Jobright, Simplify+, Teal, Huntr (M) | Comparable; superior on cost (free) and on the fact check against the source resume | Show "read back: failed" (step 2) | yes |
| 7 | Cover letters | ✔ (coverletter.mjs) | B/I | | Sorce, Sprout, AIApply (M) | Comparable (unmeasured) | none urgent | yes |
| 8 | Review before submit | ◐ Review queue for postings under the person's bar ("Postings held for your yes"); no per-application preview of the filled form | I | job-review.tsx | JobCopilot, Sprout review mode (R) | Inferior | Show the filled form before the press for held postings, reusing formstate.readFormState | yes |
| 9 | Daily volume and caps | ✔ per-person cap (owner 300/day), per-employer daily limit | P | apply.mjs daily cap | LazyApply up to 1,500/day (R) | Inferior in raw volume by design; superior on safety | Supply plus answers, never a lower bar | yes |
| 10 | Duplicate prevention; never resend an uncertain submission | ✔ submitgate, begin_submit, send_hold | P (held_may_be_sent counted, never resent) | watchdog classes | No rival documents this | **Superior** (documented) | none | n/a |
| 11 | Retained submission evidence (exact resume, form answers) | ◐ engine writes both; the person can see the resume, and the form answers only after LOVABLE-APEX step 1 | I (RLS checked in SQL and API); migration 18 applied in production | appevidence.functions.ts; Part 3 | No rival documents this | **Superior** once step 1 is live | LOVABLE-APEX step 1 | yes |
| 12 | Mailbox reading: receipts, rejections, interview and assessment detection, verification codes | ✔ Gmail | P (33 employer-confirmed) | mailreconcile (owner-approved) | Simplify Gmail integration (M) | Comparable to superior (lifecycle stages) | Publish H4 (Gmail connect fix) | yes |
| 13 | Interview scheduling replies from the person's open times; calendar | ✔ | I | scheduling-card, calendar.server | none documented | Superior (unmeasured: 0 interviews in 7 days) | Prove it on the first real interview | yes |
| 14 | Interview practice | ✔ /practice (on-page, nothing leaves the page) | I | practice.tsx | AIApply Interview Buddy (R) | Comparable | none | yes |
| 15 | Recruiter outreach | ◐ recruiter visibility page (opt-in, owner decision I2); introduction sender not built (I4) | I | visibility-card | LoopCV sends recruiter emails (M) | Inferior | Owner decision I4; if yes, opt-in, low-volume, from the person's Gmail | yes |
| 16 | Tracker or pipeline | ✔ Home activity, Jobs filters, Inbox stages | P | journey-home, jobs.tsx | Teal, Huntr, Careerflow (M) | Comparable; inferior on CRM and contacts | Contacts list from mail threads (no UI yet) | yes |
| 17 | Analytics or A/B testing of resumes | ◐ owner diagnostics and the queue watch; no per-person resume A/B test | I | queue-watch-card, scorecard | LoopCV CV A/B testing (R) | Inferior | Too few outcomes per person to A/B test honestly (one interview cohort would be "too few to tell"); report counts with intervals | yes |
| 18 | Human checks, CAPTCHA, login walls | ✔ stops and hands off; never bypasses | P (3 human checks today, handed off) | humangate | Rivals do not document their policy | Superior on compliance; inferior on completion rate | Lawful paths only (A7, A12) | yes |
| 19 | LinkedIn, Indeed, ZipRecruiter account automation | ✘ by rule (never automated) | n/a | rules | LazyApply automates them (R) | Deliberately not offered (account-ban risk documented by reviews) | none | n/a |
| 20 | Job discovery and supply | ✔ public ATS boards, USAJOBS, Remotive, RemoteOK, catalogue | P (but "most lanes found nothing waiting") | discover.server.ts; held jobs discover, crawl, indexes, nearby | Sorce and Sprout scrape broadly (R) | Inferior today (supply-bound) | Coordinator restores held jobs; Common Crawl (allowed) | yes |
| 21 | Geography and preferences kept (radius, same state, remote only, employment types) | ✔ after this branch (remote only was not kept by the engine) | I (unit) | remoteonly.mjs; LOVABLE-APEX finding 1 | Rivals filter by location (M) | Comparable once merged | Merge apx/ux; certify in e2e | yes |
| 22 | Mobile experience | ◐ responsive web (min-h-11 targets); no app | I | panel | Sorce, Sprout native swipe apps (M) | Inferior | Installable web app manifest | yes |
| 23 | Person's data: export and deletion request | ◐ owner can remove a person (removeMember); self-service export built (`exportMyData`, secrets taken out), UI in LOVABLE-APEX step 12 | I | members.functions.ts; myexport.test.ts | Not documented by rivals in the sources read | Unknown | Publish step 12; a deletion request that the owner approves | yes |
| 24 | LinkedIn profile optimization | ✘ | n/a | | Careerflow (M) | Inferior; out of scope (no LinkedIn automation) | Optional text-only suggestions from the resume, with no LinkedIn access | yes |
| 25 | Price to the person | Free (zero mandatory cost; free AI providers) | P | rules | $0 (Simplify, Teal, Huntr free tiers) to $999 a year (LazyApply) for auto-apply | Superior | none | n/a |

## Demonstrated evidence, side by side (owner directive: "absolute dominance")

The goal is a platform that is demonstrably more effective, not a longer
feature list. So this section keeps three kinds of figure apart:

- **real outcomes**: production rounds, with their run ids;
- **configured capacity / catalogue size**: what could happen, not what did;
- **synthetic results**: CI, e2e or selftest runs on fictional people. These are never counted as outcomes.

Rates are shown with Wilson 95% intervals.

**Competitor side.** No figure in the sources read was published together with an independent verification, so every competitor number is a **marketing claim, unverified** (M) or **third-party report, unverified** (R). That covers:

- daily volumes (LazyApply 15/150/1,500; JobCopilot 20/50);
- user counts (Simplify: 15M / 100M / 200M on different pages of its own);
- interview claims (Sorce: "hundreds of interviews per day").

### Our real outcomes (production)

| Measure | Value | Source |
|---|---|---|
| Sent of attempted, last 7 days | 42/111 = 37.8% (29.4–47.1%) | verify 46663994183 |
| Employer-confirmed of sent, last 7 days | 33/42 = 78.6% (64.1–88.3%) | verify 46663994183 |
| Interviews of sent, last 7 days | 0/42 (0–8.4%). Too few to tell. | verify 46663994183 |
| Rejections of sent, last 7 days | 1/42 (0.4–12.3%) | verify 46663994183 |
| Sent today | 0/21 tried (0–15.5%) | rounds 46659772891, 46669245410, 46670952786, 46675957985 |
| Why today's 21 were not sent | 15 questions the record does not hold; 3 human checks after the press (recorded, never resent); 2 portal sign-ins; 1 program defect | FINAL-ACTIVATION-REPORT 3.1 |
| Answer saves | 10 saved, 0 refused; p95 317 ms | 8:45 AM round 46659772891 |
| Duplicate or uncertain resends | 0. Every "Submit was or may have been pressed" is held, never resent. | watchdog classes; report section 1 |
| Database health in rounds | 0 database errors; p95 317 ms; 0 5xx | report section 1 |

### Configured capacity and catalogue (not outcomes)

| Measure | Value |
|---|---|
| Owner cap | 300 a day |
| Catalogue | 350,167 NJ employers in the catalogue release |
| Eligible postings per 1,000 employers added | 11 from the catalogue; 466 from public feeds |
| Queue | 168 queued (104 SmartRecruiters, held by rule) |
| Resolver pace | about 1,900 employers a day |

### Synthetic (not outcomes)

| Measure | Value |
|---|---|
| Certification on the release commit | e2e scenarios 15/15 |
| This branch | checks 46703275328 success; e2e 46703375021 success (sizes 2 and 5, start-stop) |
| Isolated panel journeys | 12 steps passed, 3 findings (docs/LOVABLE-APEX.md Part 3) |

### Per capability

Values in the "Theirs" column:

- **M**: marketing claim, unverified;
- **R**: third-party report, unverified;
- **none published**: nothing found.

| # | Capability | Ours, demonstrated | Theirs, demonstrated | Verdict |
|---|---|---|---|---|
| 1 | Unattended submission | 42 sent and 33 employer-confirmed in 7 days (verify 46663994183); 0 of 21 today | Volumes and interview claims M/R only | **Unproven** comparison. We are measurably behind our own last week today (supply- and answer-bound). |
| 2 | Hiring-system breadth | Lanes with sends in production (per-system counts not broken out in the report) | Simplify "100+ portals" (M) | **Unproven / likely behind** in breadth (iCIMS, Ashby, BambooHR, JazzHR, UKG held or refused) |
| 4 | Truthful answers (never guessed) | 15 of 21 stops today were questions not on the record, stopped rather than guessed. 0 inferred answers marked confirmed (provenance rule). | LazyApply wrong-answer complaints (R); no rival publishes a no-guess rule | **Ahead on accuracy** (a demonstrated stop-rather-than-guess). **Behind on completion** because of it. |
| 5 | One-time answers / Resolve All | 10 saves, 0 refused, p95 317 ms; released 0 today (3.3) | Simplify+ answers (M) | **Unproven.** The release path has 0 production releases so far. |
| 6 | Resume tailoring | In-house tailoring approved after a comparison (owner); production rows not read here | Jobright, Teal, Huntr (M) | **Unproven** effect on outcomes for anyone |
| 8 | Review before submit | Review queue exists; no production count read here | JobCopilot, Sprout review mode (R) | **Behind** (no filled-form preview) |
| 10 | No duplicate or uncertain resend | 3 human checks after the press today: held, never resent | none published | **Ahead** (demonstrated safeguard; rivals publish nothing) |
| 11 | Retained submission evidence | Migration 18 applied in production; reader built and RLS-checked in isolation; drawer waits on Lovable | none published | **Ahead in design, unproven in production** until a press writes a row and the drawer shows it |
| 12 | Mailbox: receipts | 33 employer confirmations matched in 7 days | Simplify Gmail integration (M) | **Ahead** on demonstrated confirmation tracking; rivals publish no figure |
| 13 | Interview scheduling replies | 0 interviews in 7 days, so 0 exercised | none published | **Unproven** |
| 18 | Human checks / CAPTCHA | 3 handed off today, never bypassed | not published | **Ahead on compliance; unproven on completion** |
| 20 | Discovery supply | Most lanes "nothing waiting"; 368 new postings from 43,000 employer reads (sweep) | Sorce/Sprout breadth (M) | **Behind** today (supply-bound) |
| 21 | Geography kept | The remote-only gap was found and fixed on this branch (unit and CI only) | not published | **Unproven** until merged and a remote-only round runs |
| 25 | Cost to the person | $0 mandatory (rule) | $0 tiers (Simplify, Teal, Huntr) to $999 a year (LazyApply) (M/R) | **Ahead** for auto-apply at $0 (prices are M/R) |

### Where we stand

- **Measurably ahead:** these are demonstrated in production and no rival publishes a figure.
  - Stop-rather-than-guess on protected answers.
  - No duplicate or uncertain resends.
  - Employer-confirmation tracking: 33/42 confirmed.
  - Zero-cost operation.
- **Measurably behind:**
  - Throughput today: 0/21 sent. The causes are answers only the person holds (B1) and supply (most lanes empty; 104 of 168 queued held by rule).
  - Hiring-system breadth compared with autofill tools.
  - No preview of the filled form before the press.
- **Unproven, on both sides:** interviews per application.
  - Ours: 0/42 is too few to tell.
  - Theirs: marketing only.
  - Fixing this takes an equal-cohort measurement over at least 2 weeks after supply and answers are unblocked. Report it with intervals, and never as a cause from an immature cohort.

## What to do first (zero cost, in order)

1. **Merge the remote-only fix and publish LOVABLE-APEX steps 1–6.** This covers rows 21, 11, 5 and 8.
2. **Answers.** One-time answers free most of the queue (B1). Resolve All needs truthful feedback (step 3) so people use it.
3. **Supply.** Restore the held discovery jobs, then use Common Crawl within its terms. This covers row 20.
4. **Review before submit.** Add an opt-in preview of the filled form for postings under the person's bar, using the same reader as the evidence. This covers row 8.
5. **Self-service data export.** Covers row 23.
6. **Introduction sender.** Only after the owner decides I4. Covers row 15.

Nothing here claims ApplyNow gets more interviews than any rival. Neither
side has an independent measurement, and our own outcome cohort (0 interviews
in 7 days, 42 sent) is too small to tell.
