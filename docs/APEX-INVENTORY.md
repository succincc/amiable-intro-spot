# Operation Apex: inventory of everything still open

> **Corrections at 11:00 AM ET, from production runs made after this inventory was taken:**
>
> - Restored and run once each, measured: `sweep` (46664381479), `natcat` reading the east catalogue
>   (46674976254) and `resolve` (46675280583).
> - Still held: discover, crawl, indexes and nearby.
> - Rounds on 1 Dec after 9:36 AM ET: 0 sent of 21 tried; the stops are in FINAL-ACTIVATION-REPORT.md
>   section 3.1.
> - The canary crash fix (71f423b) has held in every lane since: no uncaught breaker error.
> - Migration 17 has held in production: no answer save refused, 8:45 AM, 9:36 AM and 9:55 AM ET rounds.
> - Retained submission evidence (migration 18) is on main and waits for Lovable.

Read-only inventory, taken 1 Dec 2026 (~15:45 UTC) from repository main at `b231be1`
(`/home/user/amiable-intro-spot`), `docs/completion/*.md`, `docs/*.md` and the coordinator registry
(`registry.md`, the same text as `docs/OVERDRIVE-REGISTRY.md`). Nothing was dispatched, nothing in
production was read, no file in the repository was changed.

How to read the status column:
- The words are the trackers' own. "on main" means the code is in a commit on main (the final release
  `cc81c03` of 1 Dec 05:03 AM ET, or a later commit named). "Applied by Lovable" means Lovable's commit on
  main says so (`10332de`, `905411f`); no file read here shows the live site's release marker after those
  commits, so nothing below is called "published" or "production-verified" unless a production run id says so.
- Many branch trackers say "Nothing here is live" in their header and were not updated after their branch
  was merged. Where the registry shows the branch merged, both are given.
- Where two documents disagree, both are listed and marked **DISAGREE**.
- Employers are counts only. No secrets, addresses or personal data are reproduced.

## Counts

| Area | Open items | Of which switched off / held on purpose |
|---|---|---|
| A. Applying / accuracy | 20 | 5 (A12, A13, A16, A17, A19) |
| B. Answers / questions | 9 | 0 |
| C. Discovery & catalogue | 16 | 3 (C1, C4, C13) |
| D. Mail | 12 | 4 (D5, D6, D9, D11) |
| E. Resume | 7 | 2 (E5, E6) |
| F. Security & multi-user | 7 | 0 |
| G. Infrastructure & resilience | 17 | 2 (G8, G9) |
| H. Panel / UI (Lovable) | 8 | 1 (H3) |
| **Work items, total** | **96** | **17** |
| I. Owner decisions (consolidated list) | 34 | – |
| J. External / blocked (consolidated list) | 15 | – |

Defects found in production or review and not yet production-verified as fixed: A2, A3, A4, A8 (no fix), A9,
B6 (no fix), B7, D10, G5/H5 (no fix), G3 (test). Production-verified: none of the items above.

Sections I and J repeat, in one place, the decisions and outside blockers already counted in A-H; they
are not extra work items. The single biggest open fact: **0 applications sent in every production round
recorded since release B** (52 tried by the 2:00 AM checkpoint, then 0 of 20, 0 in the final canary, 0 in
the 09:59 round), almost every stop being an answer the record does not hold (items A1, B1).

---

## A. Applying / accuracy

| # | Item | Status (as the evidence shows) | Evidence | Next step |
|---|---|---|---|---|
| A1 | Throughput: no application sent since release B | bottleneck, production-measured | registry 2:00 AM checkpoint: rounds 04:57Z 0/23, 05:25Z 0/10, 05:54Z 0/18, 06:45Z 0/1; D verifying round 46612072506 0/20 (9 answer missing, 1 question nothing answers, 8 human check seen, 1 program's to fix); final canary 46622715523 0 sent; 09:59 round 46621986888 0 sent | Read the next scheduled rounds after Lovable's migration 17 (question_key_memo) and the 7 released postings (slot 8); then work B1 with the owner |
| A2 | Workday work history: every block's dates taken from the latest role; "I currently work here" ticked on past roles (accuracy defect) | fix built, tested-isolated, on main (final release cc81c03 includes fc/thru3); not production-verified | fc-thru3.md rows 6 and 8; fix 2b6bdb0 (`workblock.mjs`); slot 6 wdhistory 46608572391: owner 170 Workday applications in 30 days, 97 could have been affected (upper bound), 30 could have had wrong dates, 43 sent before the first commit on record | Owner decides whether to review the counted applications in the Workday candidate home (I8); watch the next Workday lane for "Invalid Date" stops being gone |
| A3 | Paylocity pick-one boxes emptied after typing (5 postings) | fix built, tested-isolated, on main; not production-verified | fc-thru3.md row 7; fix 1dbbcd6; registry THRU follow-up (checks 46600976672, e2e 46600980830) | The 5 still need an employer address on file (employer addresses card is on main, H1); then re-offer once |
| A4 | Uncaught "fetch failed" from `budget.mjs guardedFetch` crashed the Workday lane when the breaker refused (answers-page refresh) | defect found in production; fix on main (71f423b); not production-verified | registry: canary 46622715523 FAILURE (8 slow 5xx, p95 8.2 s, 15 writes not persisted); commit 71f423b ("a suspended run, not a crash": 57014 counted, quiet.mjs exit 75, stop after two refused saves) | Confirm in the next rounds' logs that a breaker refusal ends "suspended"/degraded, not as a crash |
| A5 | Human-check holds: benchmark (b) "recovered and actually sent" | built; needs a production read slot | fc-cov.md row 1.10; holdaudit baseline 46590393427 (owner 173 holds: 2 genuine, 15 false, 122 rule on unopened, 23 owner handoff setting, 8 met after a press, 3 unknown); D round re-offered 143 + 45 + 24 and met 8 genuine challenges | Run holdfail.yml mode=holds (report-only) a day after release, as the registry says |
| A6 | Resume automatically after the person clears a human check | built, NOT wired | fc-cov.md row 1.8 (`checkCleared`); registry COV "Not done: auto-resume" | Wire into the extension's assisted path (extension/ not touched) or decide it stays manual |
| A7 | Oracle/iCIMS email step with an invisible check field and no drawn challenge stops every visit | classified (built, tested-isolated unit); no path to get through | fc-cov.md row 1.3; registry 09:59 round: 8 "program's to fix" = Oracle email step; fc-thru3.md row 2 (one employer's iCIMS step stops each visit; queue-order 19) | Investigate a lawful way through the email step (e.g. emailed-code route, A12) or hand off with evidence; rest the employer by employer+system (`signinrest.mjs`, on main) |
| A8 | Two workers on one employer (two spellings of the name) | defect found, no fix recorded | registry THRU hand-back "Defects found: ... two workers on one employer (two spellings)" | Normalise employer identity before claiming; add a fixture |
| A9 | Login loop: 14 never-tried postings wrongly marked as repeats | fix built, tested-isolated, on main; effect 0-14 not measured | fc-thru3.md row 3; registry THRU (1)-(3) | Count re-offered and sent ones from the next rounds |
| A10 | "No distance measured": remote-only words and Workday "N Locations" | built, tested-isolated, on main; estimate up to 17 (+0-7) owner postings claimable, not measured | fc-thru3.md rows 1a, 1b (`remoteByWords`, `placing.mjs` fallback); 1c left honest (not a defect) | Read watchdog never_claimed "no distance" after the next measure run |
| A11 | Remaining requeue loops: errors 13, no_form 3, emailed code 5, ADP widget hang | open | registry slot 4 (watchdog 46590587281); THRU hand-back "Errors/no_form/emailed code left (portal words, ADP widget hang, INT reader, MAIL awaitCode)" | Take each class from the watchdog report one at a time |
| A12 | Emailed verification code wait (`awaitCode`) in the applier | built, tested-isolated; behind `VCODE_STRICT=1`, which is off | fc-mail2.md HC.1/HC.2; fc-cov.md row 1.9; registry MAIL: precision 9/11, recall 9/13 ("too few") | More held-out fixtures; owner decision I1 |
| A13 | UKG: applications only from a signed-in account; account creation built | built, certified synthetically, OFF (`UKG_ACCOUNTS` unset; ukg.yml sets it only for its dry-run test step) | fc-platx.md UKG section and row 6 (selftests 9/9); fc-plat.md row 4 blocked (external); fc-thru3.md row 5 (UKG 11-14 postings) | The owner-authorised single controlled test in a coordinator slot (I9); then decide |
| A14 | ADP: "an account already exists under this email" | blocked (external) | fc-plat.md row 5; fc-thru3.md row 5 (ADP 5) | ADP's own sign-in needs the person's existing ADP password, or hand off |
| A15 | Systems with no applier: Dayforce, Paycom, Avature, Cornerstone, Taleo, AppliTrack | not built (research only) | fc-platx.md rows Dayforce/Paycom/Avature-Cornerstone; slot 2 failaudit 46590253251 (unsupported employers: ADP 142, UKG 83, Paylocity 39, Taleo 36, Dayforce 34, AppliTrack 29, Paycom 22, Cornerstone 20) | Choose by employer count; a reader first where a public list exists |
| A16 | Ashby, BambooHR, JazzHR held by name and handed to the person unopened | switched off (hold) on main | apply.yml `HOLD_SYSTEMS` / `HANDOFF_SYSTEMS` "ashby,bamboohr,jazzhr"; eng.md (8 of 8 Ashby presses met the picture challenge); mx-systems.md (BambooHR 7 of 9, JazzHR 3 of 3 checks) | Keep unless a check-free route appears; owner decision I33 |
| A17 | Own-site and unknown-system postings held on scheduled rounds | switched off (hold) since 30 Nov | apply.yml `OWN_SITE_HOLD` (lifted only in a hand-started rehearsal); COMPLETION.md 1a; sec.md rows 1-2 (outbound protection tested-synthetic, 26/26 hostile pages) | Rehearsal run without submit to watch outbound protection on real pages, then lift by removing the line (I34) |
| A18 | ADP myjobs postings saved with their route | implemented, tested (unit); takes effect only when shipped with APPLY=true | fc-platx.md row 4 (`ADP_MYJOBS_SAVE`); adp.yml | Confirm it is on main and read how many are queued |
| A19 | Assessment lane | implemented, not dispatched; OFF by default | mx-assess.md row 4 (assess.yml mode=off/rehearse/on); 13 open: 2 executable, 11 handed off | Owner decides whether to rehearse (limit 10, nothing sent) |
| A20 | Ashby "unconfirmed" send: receipt not linked | blocked (mail side) | eng.md row 1i (`uncertain.mjs`, `matchJob` needs the company name) | Give the mail matcher a looser company match for held sends (see D-area) |

## B. Answers / questions

| # | Item | Status | Evidence | Next step |
|---|---|---|---|---|
| B1 | Answer-blocked postings (owner): 245; 147 distinct items left; one-time items would free 45 | awaiting-owner (the person's own answers) | registry slot 7 (audit answers 46611453061): own-words 100, employer-specific 33, statements 4, facts 3, standing 2, self-ID 2, availability 1, profile 1, years 1; `resume_complete` statement alone frees 20 of 113; needs_sponsorship 8-11 of 44; statements answered 0, availability not confirmed, standing 0; sponsorship unknown | Owner answers the one-time items in the panel (cards now on main, H1); re-run audit answers report |
| B2 | Questions-page store has misclassified rows (machine-name labels, duplicates, cut short) | partly cleaned in production; rest open | slot 7: waiting 205 = misclassified 65 (machine-name labels 39, duplicate 17, cut short 9), genuinely required 186; member 2: 24 machine names; slot 8 (46611745703) deleted 18 + 1, released 7 of 7 | Read whether the 7 released postings were sent; fix machine-name labels at the reader (B3) |
| B3 | Form intelligence in the reader (labels from label-for, aria, legends, headers) | built, tested-isolated (fc/int2, merged in release D) | fc-int2.md row 2.14 | Measure machine-name labels after release in the next audit |
| B4 | Workday questions cut short: 98 of 502; 48 with no whole wording | open | registry slot 7 | Store whole wording at the reader; until then they need the person |
| B5 | Repeated answer failures: 34 questions behind 274 stops | open (measured) | registry slot 4: prior employment 5 q / 121 postings, sponsorship 1 / 35, cut short 13 / 53, prior topic 7 / 30, employer-specific 1 / 11, compound 2 / 6, yes/no 2 / 6, source 1 / 4, self-ID 1 / 3 | Work the top two kinds (prior employment, sponsorship) first |
| B6 | 3 parked postings with no question for the person (misclassified) | defect, open | registry slot 7 | Find why they parked; re-offer |
| B7 | Saving a confirmed answer took over the 8 s limit (all parked postings re-checked) | fix built (migration 17 `20261205100000_question_key_memo`), applied by Lovable per 905411f; not production-verified | 71f423b message (55-69 s → 0.15-1.2 s on a copy); LOVABLE-OVERDRIVE.md part 3; 905411f | Confirm in the next rounds that settled answers are kept (none were on 2 Dec) |
| B8 | Free AI allowance refuses most model requests | bottleneck (production-measured) | registry Workday canary 46579476108: 17 of 21 model requests refused 429 | Keep in-house first (E1); reduce model asks per Workday application |
| B9 | Model-written open answers not checked for unsupported terms before typing | not started | mx-outcome.md row 4 | Run `unsupportedTerms` / `supportedBy` over composeAnswer output |

## C. Discovery & catalogue

| # | Item | Status | Evidence | Next step |
|---|---|---|---|---|
| C1 | Six workflows held for database load: discover, resolve, natcat, crawl, indexes, nearby | switched off (temporary hold) on main | watch.yml line ~313 `held_for_db_load`; 2d2d159 restored sweep only ("first of seven, one at a time, each measured") | Restore the next one, measure health/latency, repeat |
| C2 | natcat and resolve read the new cold catalogue `catalogue-cold-east-20261201`, checksum-verified | on main (3076c4e), held by C1 | 3076c4e message (NJ employers 232,930 → 350,167) | Runs once C1 releases them |
| C3 | Website merges (two employers sharing a website) | not certified; catalogue published with merge=off | fc-cov.md owner decisions (71/80 correct, 9/80 false = 11.3%); fc-njsrc2.md decision 1; registry COV | Owner decision I5 |
| C4 | Catalogue growth saving | built, saving off by default | mx-catalog.md row 7 (`CATALOGUE_GROWTH`); natcat.yml | Owner/coordinator switch after C1 |
| C5 | 3,763 failed employers | measured (report) | slot 2 failaudit 46590253251: nothing found 1,980, restricted 520, unsupported 572, temporary 442, dead 248, ours 1 | Retry the temporary group; unsupported → A15 |
| C6 | Workstream 15, opportunity expansion | not started | fc-cov.md row X; registry COV "Not done: ... WS15" | Scope in Apex |
| C7 | iCIMS portal search pages not readable from a runner (405 "confirm you are human") | blocked (external) | fc-platx.md iCIMS row (46548678006, 46549485028) | iCIMS official feed / partner route (I10) |
| C8 | Member 2: 6,009 eligible postings never claimed | measured; mostly the person's own switch | slot 4: autopilot off 3,560, hiring system held by name 1,159, beyond radius 832, outside freshness 252, own-site hold 120, no distance 17; cooldown_unwarranted 69 | Person's decision (autopilot); 69 unwarranted cooldowns are a fix |
| C9 | Browser is the slow part: about 96 days to offer NJ's careers-page-only employers at 400 a day | open (owner decision) | fc-monitor.md decision 4 | More resolver runs or off-browser layers first |
| C10 | NJ employers with evidence but no website: 122,754 left; free methods add about 4,000-6,000 more | open | fc-njsrc2.md section 3 | Common Crawl (I16) or approved directories |
| C11 | NJ-first natcat allocation 60/20/15/5 | implemented, tested synthetic (unit); not run on GitHub | fc-njsrc.md row 8 | Runs when natcat is released from C1 |
| C12 | CMS source refused (403); OpenStreetMap not read | blocked (external) / owner (ODbL) | st-catalog.md row 1b; fc-njsrc.md decision 5 | Retry CMS from another route; OSM only with owner decision |
| C13 | Common Crawl index layer | off until the owner confirms terms | fc-njsrc2.md table and decision 4 | Owner decision I16 |
| C14 | SEC source: needs a contact in its User-Agent; SEC answers 403 | awaiting-owner | fc-njsrc.md decision 2; fc-njsrc2.md decision 5 | Owner provides a role contact, or SEC is dropped |
| C15 | Job boards: no supported way to submit on LinkedIn/Indeed/ZipRecruiter/Monster/Glassdoor; ZipRecruiter read off; USAJOBS needs the owner's free key | blocked (external) / awaiting-owner | COMPLETION.md row 6; disc.md row 5 | Owner gets the USAJOBS key if wanted |
| C16 | Board copies per person (~140 MB at 30 people) | open (design) | fc-monitor.md decision 6 | Shared board table design |

## D. Mail

| # | Item | Status | Evidence | Next step |
|---|---|---|---|---|
| D1 | Rejection/interview/offer reading and status moves (larger held-out sets) | tested-isolated; on main (release D includes fc/mail2) | fc-mail2.md rows 9.1, 9.2 (H4 77.9%, H5 85.1%; rejection recall 69/80); registry MAIL | Production read after publish: compare filed statuses with the slot 1 report |
| D2 | Reconcile mail already received (`mailreconcile.mjs --apply`) | tested-isolated; production report-only run done | fc-mail2.md row 9.4; slot 1 (46587915681): would write 13 rows; 11 applied → rejected; 12 flagged for the person; needs migration 20261202150000 (now migration 7, applied per 905411f) | Owner-approved `--apply` slot; then a second report showing 0 left |
| D3 | Mailbox catch-up after downtime (cursor) | built, tested-isolated; on main; migration 15 applied per 905411f; not production-verified | fc-resilience.md row 10. **DISAGREE**: docs/RESILIENCE.md "Gmail during downtime" still says "The fix, not built" | Update RESILIENCE.md; check a mail.yml run uses the cursor |
| D4 | Count of held postings against receipts after recovery (`reconcile.mjs`) | built, tested-isolated (fc-resilience.md row 11). **DISAGREE**: the same file's other table row 10 and docs/RESILIENCE.md say "`reconcile.mjs` is not built" | fc-resilience.md rows 11 and second-table 10 | Correct the stale rows; run verify.yml's reconcile in a slot |
| D5 | Urgent-notice gate | blocked (needs release D's mail build published by Lovable, then a whole 07:00 UTC hour); switch-on migration never applied in this rollout | registry 2:00 AM checkpoint; disc2.md row 3 (blocked, awaits Lovable publish); LOVABLE-OVERDRIVE.md "Never apply 20261201150000 ... owner asks separately"; fc-mail2.md row 9.6 (gate rerunnable, built, tested-isolated) | After publish is confirmed, run noticecheck on a full hour; owner decides the switch-on (I14) |
| D6 | Strict emailed-code path (DMARC/SPF from Gmail's own header) | built, tested-isolated (fc/sech, on main via H); effective only with `VCODE_STRICT=1` (off) | fc-sech.md row S7 (6761e2f) | Owner decision I1 |
| D7 | Follow-up after silence ("eligible" follow-ups) | awaiting-owner | fc-mail2.md section 8 | Owner decides whether and how |
| D8 | Introductions to recruiters: no sender exists | awaiting-owner | fc-mail2.md section 8 | Owner's word before building |
| D9 | Recruiter visibility (opt-in public page) | built, tested-isolated; OFF (`PUBLIC_PORTFOLIO_PAGES`); migration 14 and visibility card applied by Lovable per 905411f | fc-mail2.md row 10; registry MAIL; 905411f (visibility-card.tsx, routes/p/$slug.tsx) | Owner decision I2 |
| D10 | Rejection left unfiled when two applications at one employer share a title (R4) | fix built, tested-isolated (36adffb), on main via H | fc-sech.md row R4 (4/4) | Confirm on the next mail pass |
| D11 | Auto-reply, all six reply kinds, and calling are off (person's switches; calling paid) | switched off | disc2.md row 4; comms.md rows 4-5; mx-post.md row 6 | Person's choice; no engineering step |
| D12 | Daily report has no source for mail accuracy or security incidents | not measured (said so) | fc-ops.md "Not done / open" | Wire a source when mail accuracy is measured in production |

## E. Resume

| # | Item | Status | Evidence | Next step |
|---|---|---|---|---|
| E1 | In-house first (`RESUME_INHOUSE_FIRST` default on) and the implied-terms accuracy fix | built, tested-isolated; comparison PASS on fictional pages with the shared model; on main (final release); real-application effect not measured | fc-resume3.md rows 1, 3, 4; slot 5 localai 46593402455 (65/68 model-written; in-house 67 sent in-house, model asked 7, used 1); estimate ~155 shared-model requests/day saved (estimate only) | Read tailor logs for a day after release: model requests and unsupported units |
| E2 | Word (DOCX) file where a box refuses PDF | built, wired, tested-isolated | fc-resume3.md row 10 (204/204 read back) | Watch for its first real use |
| E3 | Exact resume version recorded per application; "Resume sent" line | built, wired, tested-isolated; migration 16 and job-detail-meta applied by Lovable per 905411f | fc-resume3.md row 11; LOVABLE-OVERDRIVE.md part 4 item 5 | Check `resume_submissions` fills on the next sent application |
| E4 | Resume quality and outcome analytics | built, report-only | fc-resume3.md row 12 | Leave report-only until outcomes are enough to count |
| E5 | Mode C "Sign in with ChatGPT" | OFF; limited partner trial (interest form) | fc-resume3.md OpenAI section; st-resume.md row 4 (blocked earlier: pages unreachable); registry RSM | Owner decides whether to apply for the trial (I30) |
| E6 | Mode D premium (own key) | built, off by default (needs key + prices + limit > $0) | st-resume.md row 3; fc-resume2.md row 6 (`PREMIUM_RESUMES=off`) | Owner's choice |
| E7 | Workstreams 13 (continuous improvement) and 14 (conversion intelligence) | "not started" at the registry's opening; no later hand-back mentions them | registry workstream table rows 13, 14 | Scope in Apex |

## F. Security & multi-user

| # | Item | Status | Evidence | Next step |
|---|---|---|---|---|
| F1 | S5: access requests not address-verified (address enumeration; one global 25/h limit) | awaiting-owner | registry SEC hand-back | Owner decision I11 |
| F2 | S6: engine key could unseal every stored secret | fixed on main (4ded796, after Lovable's 905411f); the panel route needs another Lovable publish; unsealing refused unless `SEAL_UNSEAL_KEY` is set | 4ded796; src/lib/sealscope.test.ts | Lovable publish; owner sets the key only when a way back is wanted (I12) |
| F3 | S2: Gmail consent link not tied to the browser | fix on main via H (7d5435a); needs Lovable publish; kill switch `GMAIL_STATE_COOKIE=off` | registry SEC; LOVABLE-OVERDRIVE.md part 5 | After publish, confirm connecting Gmail from the live site works |
| F4 | S1 (premium spend limit, High), S3 (reply header injection), S4 (Workday tenant SSRF), S10 (portfolio unsafe values) | fixed, on main via H (fc/sech); not production-verified | registry SEC / release H (checks 46595845686, loadtest 46595849241, e2e 46597006682) | Nothing beyond publish; spend limit matters only if mode D is turned on |
| F5 | The extension's own autopilot loop is outside outbound protection | **DISAGREE**: sec.md row 6 "blocked (owner decision)"; COMPLETION.md row 1b' "implemented: extension 1.4.3 no longer applies on its own" | sec.md row 6; COMPLETION.md row 1b' | Confirm the served extension version; close or keep the owner decision (I31) |
| F6 | New-user readiness: 10 unexpected interventions left (2 per person), both UI-only (home city / remote only; U.S. work question buttons) | tested-isolated on H (engine 10/10 sent, panel 85/85); UI now on main via 905411f | registry release H; LOVABLE-OVERDRIVE.md part 4 item 2 | Re-run the mock journey against the published panel |
| F7 | Development/production isolation (branch runs fenced from production secrets) | built, tested-isolated; on main (final release) | fc-resilience.md row 8; registry RES (fences in adp, answers, apply, audit, icims, ukg, universal, mail, stuck, resolve) | `wfcheck.mjs` keeps it; nothing further unless new workflows are added |

## G. Infrastructure & resilience

| # | Item | Status | Evidence | Next step |
|---|---|---|---|---|
| G1 | Database-health breaker, jittered backoff, budgets/backpressure, latency record, heavy-only-when-green, staged recovery, failed-round reporting | built, tested-isolated (tracker); on main (final release); the breaker opened as designed in production once (canary 46622715523), but that run crashed (A4) | fc-resilience.md rows 1-9, 12; registry RES (certified 3f4a9b5 / bf79fac) | Confirm one clean degraded round in production after A4's fix |
| G2 | Thresholds: setting the variables | awaiting-owner | fc-resilience.md row 13 (`AP_DB_LIMITS`, `RESTORE_*`, `AP_DB_SLOW_PROBE_MS`) | Owner decision I13 |
| G3 | loadtest claims test at 30 workers is non-deterministic | open (test environment) | fc-resilience.md row 19; CI-AUDIT.md (46539999354) | Fix the stop moment in the test |
| G4 | phones.yml hits its 15-minute limit (twice) | open, intermittent | CI-AUDIT.md (46366845962, 46485080335) | Bound each lookup's wait in phones.mjs |
| G5 | Panel's discover route answers 403 "not a person with a workspace" when the database is down | open defect (misleading message) | CI-AUDIT.md open item 2 | Answer 503 on a failed read (panel server route → Lovable publish) |
| G6 | Actions used (checkout@v4, setup-node@v4, cache@v4) target Node 20 | open (warning only) | CI-AUDIT.md open item 3 | Move to Node 24 majors in one commit, through checks |
| G7 | Step 5 of the resilience plan (tick.ts) | not done (outside that brief) | fc-resilience.md "Next steps" status line | Assign |
| G8 | Queue watchdog and maintenance registry save their summaries only when switched on | built / tested-isolated, report-only; `WATCHDOG_SAVE` and `MAINT_SAVE` default 0 | fc-ops.md rows (stuck.yml / measure.yml / summary.yml "built"); measure.yml, summary.yml | Turn on saving so the dashboard card (H1) has data |
| G9 | Scale switches: shards, fair share, backpressure, capacity | built, off (variables unset) | fc-scale.md rows (SCALE_SHARDS, FORUSERS_FAIR, FORUSERS_BACKPRESSURE, FORUSERS_CAPACITY); apply.yml / measure.yml | Turn on one at a time when more people join |
| G10 | Batched fit-rank writes (`FIT_RANK_BATCH`, default 50) cost +34% WAL | awaiting-owner | registry DBE (2.39 → 3.21 MiB) | Owner decision I7 |
| G11 | Heavy reads still to trim: one measure process answered 22.9 MB (14,962 rows); measure's towns read (16k rows each run); no general read cache | open (follow-up candidate) | registry 2:00 AM checkpoint; fc-dbeff.md rows 5b, 6 | Profile that measure step |
| G12 | Owner dashboard metrics / extended daily report | not started | fc-dbeff.md row 12 | Scope in Apex (fc-ops daily summary exists, report-only) |
| G13 | No copy of the database rows outside Supabase | open (backup gap) | registry RES hand-back ("no copy of rows outside S..."); docs/DR.md | Decide a free off-site copy for rows |
| G14 | Infrastructure portability | design only ("nothing here is built or decided") | docs/PORTABILITY.md header | Owner decides if any of it is wanted |
| G15 | GitHub's scheduler never fired health.yml (15 scheduled runs repo-wide in 29 h) | worked around: watch.yml starts health.yml on its clock (built, tested-isolated) | CI-AUDIT.md open item 1; fc-resilience.md row 3 | Confirm health records arrive every ~25 min |
| G16 | Mailbox catch-up only ran on GitHub's timer (twice in 29 h) | fixed: watch.yml starts mail.yml every 2 h (built) | registry RES; fc-resilience.md row 16 | Confirm mail.yml runs every 2 h |
| G17 | Trusted network for runners (self-hosted runner / static VM) | research only | fc-monitor.md decision 5 | Owner decision I27 |

## H. Panel / UI (Lovable)

| # | Item | Status | Evidence | Next step |
|---|---|---|---|---|
| H1 | OVERDRIVE rollout: migrations 6-17, regenerated types, interface (availability card, home city + Remote only, U.S. work Yes/No buttons, Companies counts and paginated lists, Resolve All, standing answers, employer addresses, rejections, recruiter visibility, "Resume sent", queue watch card) | applied/committed by Lovable on main (10332de first five, 905411f the rest); live marker after those commits not shown in any file read | LOVABLE-OVERDRIVE.md parts 2 and 4; 905411f (45 files); UI-OVERHAUL.md section 19 | Read the live release marker against main (panelcheck in verify.yml); run uiwiring/schemacheck; collect Lovable's report (migrations, types, scan, "20261201150000 left unapplied") |
| H2 | Server changes after 905411f (S6 unseal key 4ded796; 71f423b engine-only) | on main; need a Lovable publish for the panel route | 4ded796 touches src/routes/api/public/cron/seal.ts | Ask Lovable to publish main |
| H3 | Urgent notices switch-on migration `20261201150000_urgent_notices_live.sql` | deliberately not applied | LOVABLE-OVERDRIVE.md section 0 | After D5's gate passes, owner asks for it separately |
| H4 | Gmail connect after the S2 fix | needs publish and a live check | LOVABLE-OVERDRIVE.md part 5 | Lovable reports if "start again from this browser" appears |
| H5 | Discover route 403 → 503 | open defect | CI-AUDIT.md open item 2 | Code change in src/routes/api then publish |
| H6 | Queue watch card shows data only when the watchdog summary is saved | on main; depends on G8 | LOVABLE-OVERDRIVE.md part 4 item 6 (`ready` false shows a note) | Switch on `WATCHDOG_SAVE` |
| H7 | Auto-resume after a check would live in the extension's assisted path | not built there | fc-cov.md row 1.8 | Decide with A6 |
| H8 | Readiness re-check on the published panel (R1, R2) | pending publish | F6 | Mock journey after publish |

## I. Owner decisions still open (consolidated)

Each is open as written in the named file; no later decision was found in the files read. Decisions the
registry records as already made (rule 7 correction, self-ID decline, in-house-first default, mailbox
catch-up approved) are not listed.

| # | Decision | Source |
|---|---|---|
| I1 | Turn on `VCODE_STRICT=1` (emailed-code wait, strict path) | fc-mail2.md section 8; registry MAIL |
| I2 | Turn on `PUBLIC_PORTFOLIO_PAGES=1` (recruiter visibility) | fc-mail2.md section 8 |
| I3 | Whether "eligible" follow-ups after silence are ever sent | fc-mail2.md section 8 |
| I4 | Whether to build an introduction sender | fc-mail2.md section 8 |
| I5 | Website merge policy (11.3% false; keep off, or same-state rule) | fc-cov.md; fc-njsrc2.md decision 1 |
| I6 | `SYSTEM_WALLS` stays off (owner's rule); confirm | fc-cov.md owner decisions |
| I7 | `FIT_RANK_BATCH` (default 50; +34% WAL) | registry DBE |
| I8 | Review the up-to-97 Workday applications in the Workday candidate home | registry slot 6 |
| I9 | Authorise the single controlled UKG account test | fc-platx.md row 6; fc-thru3.md row 5 |
| I10 | iCIMS partner eligibility | fc-cov.md row 3.7 ("STILL OPEN") |
| I11 | S5 access-request verification | registry SEC |
| I12 | Set `SEAL_UNSEAL_KEY` only when a way back is wanted | 4ded796 |
| I13 | Resilience thresholds variables | fc-resilience.md row 13 |
| I14 | Urgent notices switch-on (migration 20261201150000) | LOVABLE-OVERDRIVE.md section 0 |
| I15 | The owner's own one-time answers: statements, availability, standing answers, held facts | registry slot 7 |
| I16 | Common Crawl terms | fc-njsrc2.md decision 4 |
| I17 | SEC User-Agent contact | fc-njsrc.md decision 2; fc-njsrc2.md decision 5 |
| I18 | Accept "NJ employers with evidence" instead of "1M records" | fc-njsrc.md decision 1 |
| I19 | PPP evidence weighting (2020-21) | fc-njsrc.md decision 3 |
| I20 | NPPES single practitioners kept or dropped | fc-njsrc.md decision 4 |
| I21 | OpenStreetMap (ODbL) use | fc-njsrc.md decision 5 |
| I22 | Read all approved people's places for county demand (counts only) | fc-njsrc.md decision 6; fc-njsrc2.md decision 6 |
| I23 | Front-page checks per run (12,000 employers default) | fc-njsrc2.md decision 2 |
| I24 | Form 990 "no employees" not counted as evidence | fc-njsrc2.md decision 3 |
| I25 | "Gone for good after no careers page twice" rule | fc-monitor.md decision 1 |
| I26 | Platform sitemaps in bulk (terms first) | fc-monitor.md decision 2 |
| I27 | Trusted network infrastructure | fc-monitor.md decision 5 |
| I28 | Shared board table instead of copies per person | fc-monitor.md decision 6 |
| I29 | Member 2's autopilot (off) | registry slot 4 (person's own switch) |
| I30 | Apply for the Sign in with ChatGPT partner trial; mode D key/prices/limit | fc-resume3.md; st-resume.md row 3 |
| I31 | Extension autopilot loop (close or keep) | sec.md row 6 vs COMPLETION.md 1b' |
| I32 | USAJOBS free key | COMPLETION.md row 6 |
| I33 | Keep Ashby/BambooHR/JazzHR held and handed off | apply.yml; COMPLETION.md 1a' |
| I34 | Lift the own-site hold once outbound protection is watched on real pages | apply.yml comment; sec.md |

## J. External / blocked (consolidated)

| # | Blocker | Who | Source |
|---|---|---|---|
| J1 | Lovable: confirm live publish of 905411f; publish 4ded796 (S6) and later server changes | Lovable | H1, H2 |
| J2 | Lovable: urgent-notice migration, only when the owner asks | Lovable + owner | H3 |
| J3 | iCIMS search pages answer 405 to runners | iCIMS | fc-platx.md |
| J4 | UKG boards: sign-in only, Auth0 with human-check machinery; accounts did not persist | UKG | fc-plat.md row 4; fc-platx.md |
| J5 | ADP: existing account under the email | ADP | fc-plat.md row 5 |
| J6 | Ashby reCAPTCHA after Submit (8 of 8); BambooHR/JazzHR checks | portals | eng.md; mx-systems.md |
| J7 | SmartRecruiters and others: genuine drawn challenges (8 seen in the D round) | portals | registry D verifying round |
| J8 | Free AI allowance: 17 of 21 requests refused | model provider | registry canary |
| J9 | Sign in with ChatGPT: limited partner trial | OpenAI | fc-resume3.md |
| J10 | CMS metastore 403 | CMS | st-catalog.md row 1b |
| J11 | SEC 403 without a contact | SEC + owner | fc-njsrc2.md |
| J12 | NJ DORES bulk data is paid (excluded by zero-expense rule) | NJ | fc-njsrc.md |
| J13 | Job boards offer no supported submission | boards | COMPLETION.md row 6 |
| J14 | GitHub scheduler unreliable (worked around) | GitHub | CI-AUDIT.md |
| J15 | Assessment provider pages not fetched (network blocked) | providers | mx-assess.md row 1 |

## Notes on stale or conflicting documents

- docs/RESILIENCE.md ("`reconcile.mjs` is not built"; Gmail catch-up "not built") disagrees with
  fc-resilience.md rows 10-11 (built, tested-isolated). fc-resilience.md itself holds both views in two tables.
- docs/COMPLETION.md (30 Nov) and the st-/mx-/disc/comms/eng/uni trackers predate Overdrive; their rows were
  used only where nothing newer covers the item.
- fc-int2.md header says "Nothing here is live"; the registry shows release D (which includes it) on main at
  4f34a87 and in the final release cc81c03.
