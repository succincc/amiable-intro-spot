# ApplyNow master acceptance tracker (Overdrive, 3 Dec 2026)

Release manager: the coordinator. A row moves only on evidence: a run id, a commit, a test name, or a production
log line. Source code existing is never "done".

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

Last reconciled: 13:52 UTC (FINAL). main CI fully green on the final engine head 8e0ab919 (47114547815, every job) and db66536a (47112012409); Lovable steps 1-10 done (11833b4d). Recommendation: CONDITIONAL GO (owner: Confirm these once, START). Before: 12:56 UTC. main CI fully green on cb8b35e3 (47102763179) and 246b09de (47103601312, NEXUS 2 merged); 9969ebde (release candidate + Lovable UI) in progress. Before: 11:35 UTC. Release candidate = main after the QZ (690b0a3d), UN (a53b757f) and D2 (0af7c152) merges; locally unit 1538/1538, accuracy 154/0 wrong, address benchmark 11/11, wfcheck, tsc, eslint clean. Earlier: main = b03597d. Every merge passed checks.yml including gate-env; the last full main run
was 47045706005 on 1a5f3fc, 8/8.

**Production state (11:11 UTC, round 47088770905):** the owner's autopilot is still ON (2 of 300 sent today; 0 in that round); the owner asked for a pause and was pushed again at 11:15 UTC. Earlier: lanes print "Autopilot is on" for person 1 (the owner) at 03:00,
03:52, 04:24 and 04:28 UTC; 10 of 300 sent today at 03:52. The owner was notified (push, 05:50 UTC). The member's
autopilot is off.

## A. Discovery and platform expansion

| # | Requirement | Owner | Status | Evidence / next |
|---|---|---|---|---|
| A1 | Indeed: real job discovery | COORD | EXTERNAL | No third-party search API. The connector is only for platforms Indeed approves; its terms forbid automation (docs/BOARDS.md). Route: a partnership (owner). |
| A2 | LinkedIn: real job discovery | COORD | EXTERNAL | Partner-only APIs; automation is forbidden. Route: partner program (owner). |
| A3 | ZipRecruiter: real job discovery | COORD | EXTERNAL (switch) | Official read-only connector (zipmcp.mjs) built and tested. HTTP 403 to GitHub runners on 27 Nov. Tonight's re-probe was refused by the session's permission system. Owner: repo var ZIPRECRUITER=on, then tick the source. |
| A4 | Native Easy Apply / Indeed Apply / Quick Apply | COORD | N/A | No apply API is offered to third parties; forbidden by their terms and the standing rules. |
| A5 | External employer URL resolution and routing | DISC | TESTED | Existing resolver plus samejob mergeSame (the ATS copy is kept first). Unchanged tonight. |
| A6 | No job-alert email ingestion presented as integration | COORD | TESTED | None exists. |
| A7 | More free ATS boards and career pages | DISC | TESTED / PROVEN (part) | Phenom sites read every run: discover report 47045724308 read 4–5 lists (baseline 1–2). No new reader was possible: the top unread systems publish no permitted list (Dayforce/Paycom: per-visit token; Taleo Enterprise: session; AppliTrack: script; NEOGOV: terms). |
| A8 | Local, regional, small, medium and large employers | DISC | WIP | Largest unread class: "own page, no system recognised" (NJ 387, remote 1,678; natcat 47045721364). |
| A9 | Remote positions | DISC | TESTED | Remote feeds for every member (feeds.mjs forOthers). Production adds nothing today: the only member's autopilot is off. |
| A10 | Freshness, title synonyms, deduplication | DISC | TESTED / PROVEN (part) | Synonyms: synthetic 104 → 123 kept. Production discover 47045724308: 6 titles kept only under another spelling. Postings their own board no longer lists are closed (delisted.mjs). Workday 429/503 shared pause (80% of Workday requests were refused). |
| A11 | Filters preserved | DISC/THRU | TESTED | Scorer, radius, salary, type, exclusions unchanged (fixtures). Exclusions also match their abbreviations, which can lower sending; counted in the log. |
| A12 | Free feed keys (Adzuna, Jooble, USAJOBS) | COORD | EXTERNAL | feeds 47008182854: "no key set". Free sign-up by the owner. |

## B. Application execution and firepower

| # | Requirement | Owner | Status | Evidence / next |
|---|---|---|---|---|
| B1 | About 840 parked postings investigated | THRU | TESTED (classifier) / WIP (prod counts) | blockclass.mjs: genuine / form failure / session / technical; recoverable ones offered again (at most 3 attempts in all, after 12 h, never if Submit was or may have been pressed). The production audit needs a round gap (watcher armed). |
| B2 | Workday 353 parked | THRU | TESTED (analysis) | Of 71 visible outcomes, 57 stopped on a required person question (prior employment, age, citizenship). |
| B3 | Ashby 166 parked | THRU | TESTED (analysis) | Ashby + JazzHR + BambooHR = 194 are the owner's HANDOFF_SYSTEMS setting (class a, by decision). |
| B4 | Failed Workday lanes | THRU | TESTED | The cause was hidden by logs cut at 64 KiB (15 of 27 lane logs). flushexit.mjs fixes the cut; the cause will be in the next failure's log. |
| B5 | Stale holds, wasted execution time | THRU | TESTED | The other lane's address step ran its full 8 min in 14 of 14 rounds; now Python 3.12 + wheels (PROVEN: rehearsal 47050247231 printed "Python 3.12.16"). Human-check rests dated from the event log. |
| B6 | Throughput and form recovery | THRU/EXE | TESTED | Format-refusal recovery (3/3); the claim's pass-over tally printed. |
| B7 | Existing ATS integrations verified | EXE/THRU | PROVEN (part) | Rehearsals 47034309350 (Paylocity) and 47041739850 (Workday: past role Location typed from the record). |
| B8 | Truthful tailoring | THRU | TESTED (earlier) | "last look" lines in rounds; unchanged tonight. |
| B9 | Employer accounts and verification codes | LIFE | TESTED (earlier) | Autonomy audit: runs without the browser. |
| B10 | Duplicate prevention, submission evidence | THRU | PROVEN | "parked postings not offered again because their record says Submit was or may have been pressed: 14" (round 47028313677). All guards untouched. |
| B11 | Confirmed/probable/failed/held accuracy | LIFE/THRU | TESTED (earlier) | Unchanged. |
| B12 | Greenhouse phone-country verdict | EXE | TESTED | 3fa7515. |
| B13 | Raw form controls never asked of the person | EXE/REC | PROVEN (EXE part) | Rehearsal 47034309350: stops name the items in words; none handed to the person. Work-history date boxes kept off lists (REC, TESTED). |
| B14 | Format-refusal recovery | EXE | TESTED | formrecover.mjs. |
| B15 | Human-verification classifications audited | THRU | TESTED | blockclass.mjs. Production sample of 34 rows: person 25, technical 5, form failure 1, session 1, pressed 2, genuine 0 (too few to tell). |
| B16 | Blocked opportunities recovered via authorized alternatives | THRU | TESTED (bounded) | alternativesFor reports the same vacancy open elsewhere. Structural limit: one row per vacancy, OWN_SITE_HOLD, and no supported integration submits to Ashby/BambooHR/JazzHR. |
| B17 | Original-versus-current comparison | COORD | WIP | Morning report. |

## C. Question and recognition intelligence

| # | Requirement | Owner | Status | Evidence / next |
|---|---|---|---|---|
| C1 | Sponsorship permanently resolved | REC | WIP (mostly PROVEN) | Production: the "sponsorship for employment visa" wording is cleared (47059044299); rows are answered from the profile; 1 posting released (47067146230). Remaining: the "file, transfer, and/or sponsor" family (56 stops) is still read as compound in production, though every built shape settles (accuracy 146, 0 wrong). Next: the full masked wording from audit only=answers, then one rule. |
| C2 | Work authorization recognition | REC | TESTED / PROVEN (part) | 18 of 20 U.S. wordings answered; the I-9 document questions are named as such (11 in production). |
| C3 | Compound questions and polarity | REC | TESTED | Authorized + no sponsorship compound; mirrored Yes/No pairs; need/require. |
| C4 | Employer address discovery | EXE | PROVEN (1 of 2) | Benchmark 9/9, 0 wrong. Production rehearsal 47054285958: public records read; 1 of the owner's 2 benchmark employers resolved automatically from an official page; the other ambiguous-3 (asked). A same-address fix is in progress (EXE). |
| C5 | Corporate-family recognition | REC | TESTED | e79aa9d. Owner decision pending on group-scope No. |
| C6 | Explicit answers and consents preserved | REC/LIFE | TESTED | Consents keep an explicit confirm (8a7b07e; oneclick confirm state). |
| C7 | Answers persist across sessions | REC | TESTED | e2e answerpersist 9/9. |
| C8 | Every engine consumes saved information | REC | TESTED | Same e2e; answerableBack reads readRecord (H2). |
| C9 | Held applications resume automatically | COORD/REC/EXE | PROVEN (part) | A save dispatches the resolve event, which runs during rounds (run 47030796597 at 03:51). Address-held postings re-offered once resolved (EXE, TESTED). |
| C10 | Redundant questions eliminated | REC/LIFE | TESTED | questiongroups on the page (0e0d7ee); 535-set 143 → 123. |
| C11 | Questions badge = real action | REC | TESTED | Badge = questionsPage section A uniqueQuestions (88f9363). Was 454. |
| C12 | Answered items never shown as the person's question | COORD | TESTED | answeredSincePass plus the three sections (8a7b07e published). |
| C13 | Relatives standing answer by scope | REC | TESTED | Owner decision pending on past/friends. |

## D. Complete autonomy (LIFE autonomy audit: `node autonomy.mjs`, 32 steps, 0 needing the extension, 0 problems)

| # | Requirement | Owner | Status | Evidence / next |
|---|---|---|---|---|
| D1 | START orchestrates every enabled subsystem | LIFE | TESTED | autonomy.mjs table (docs/completion/asr-life2.md). |
| D2 | Works with the website closed | LIFE | PROVEN | Rounds, mail, tick and passes all ran tonight from the clock with no browser. |
| D3 | Scheduled execution reliable | LIFE/THRU | PROVEN (part) | watch, tick, mail and apply succeed; 2 Workday lanes failed at 01:52 (cause hidden by log cut, now fixed). |
| D4 | Gmail monitoring | LIFE | PROVEN | mail every 25–35 min (tick runs tonight). |
| D5 | Follow-ups and outreach | LIFE | N/A by decision | Outreach sending is off (OUTREACH_SEND_KEY unset, standing rule). |
| D6 | Interview detection, scheduling, preparation | LIFE | TESTED (earlier) | autonomy.mjs. |
| D7 | Assessment intelligence | LIFE | TESTED / N/A | Taking assessments is off by design (personal). |
| D8 | Conversational calling where enabled | LIFE | TESTED (earlier) | Off unless enabled. |
| D9 | Retries, recovery, resumption | THRU/LIFE | TESTED | blockclass requeue; refixed backlog retry. |
| D10 | Handoffs only where personal | LIFE/REC | TESTED | Layers yours / researchable / recognition / form execution / external. |

## E. Production and membership

| # | Requirement | Owner | Status | Evidence / next |
|---|---|---|---|---|
| E1 | Equal job-seeking functionality, not equal authority | LIFE | TESTED | Review band for every member (code); #26 not applied (Lovable step 3); #29 least privilege (Lovable step 2). |
| E2 | Up to 30 users | LIFE | TESTED | e2e sizes 2 and 10 (47039189404); earlier sizes to 30. |
| E3 | Zero mandatory cost | COORD | TESTED | No paid dependency added. Nominatim used within its free usage policy. |
| E4 | Dashboard performance | COORD | TESTED / PROVEN (qualitative) | buildReview 107,651 → about 600 ms. The owner said "noticeably faster". |
| E5 | Questions page | COORD/LIFE | PROVEN (published) | 8a7b07e published. Counts/edit prompt in the Lovable handoff step 4. |
| E6 | Accurate statistics | LIFE | TESTED (earlier) | |
| E7 | Migrations synchronized | COORD | WIP | #28 applied (verified). #29 and #26 pending (Lovable steps 2 and 3). |
| E8 | Lovable deployment = integrated release | COORD | WIP | Published a9e9ae0 + 8a7b07e. Step 1: publish latest main. |
| E9 | No dead or unintegrated features | LIFE | TESTED | autonomy.mjs 0 problems. questionsbadge.server.ts superseded (not called). |
| E10 | Header status truthful | COORD | NOT (prompt ready) | Lovable step 6: "Stopped" was shown while the journey request had not loaded. |

## F. Defense and certification

| # | Requirement | Owner | Status | Evidence / next |
|---|---|---|---|---|
| F1 | Fresh security assessment of the combined release | LIFE | TESTED | docs/completion/asr-life2.md table. SSRF fixed (publichost.mjs); resolve-pass throttle; every server function's auth reviewed. |
| F2 | Least privilege | LIFE | TESTED (not applied) | #29: the owner reads 0 of another person's rows in 42 tables and 0 of 4 credential columns; members are refused 23/23 owner-only operations. Lovable step 2. |
| F3 | Tenant isolation, credentials | LIFE | TESTED | |
| F4 | Untrusted posting and email content | LIFE | TESTED | No model reads employer pages for addresses (structured data and patterns only). |
| F5 | START/STOP enforced | COORD | PROVEN | "Autopilot is off — nothing will be applied to" for the member (every round). |
| F6 | Regression prevention | COORD | TESTED | gate-env on every merge. |
| F7 | Integrated end-to-end testing | COORD | TESTED | e2e 47039189404, 47047432394, 47051787404. |
| F8 | Production evidence | COORD | PROVEN (part) | Rehearsals, resolve runs and slots listed above. |
| F9 | Rollback | COORD | TESTED | Merge commits are revertible; migrations are additive and idempotent, each with a rollback. |
| F10 | Documentation | COORD | TESTED | docs/HANDOFF-2026-12-03.md, docs/LOVABLE-FINAL-HANDOFF.md. |
| F11 | Public logs carry no employer names | REC/LIFE | PROVEN | Resolve 47046133730 prints employer-xxxxx. One older log (apply 47015143821) has a partial name: owner decision (delete or let expire). |
| F12 | No real former-employer address in fixtures | COORD | TESTED | 95486b6. Older history keeps them (rewriting public history is not done). |
| F13 | Low: resolve_passes.requested_at writable by its owner | LIFE | NOT | A column-grant migration would close it. Low risk: it only affects that person's own throttle. |

## G. Final Ascension (3 Dec; core target 23:00 UTC, hard deadline 04:59 UTC on 4 Dec)

Agents (Opus):
- **QZ**: Question Zero.
- **UN**: blocked routes, Ashby/JazzHR/BambooHR, START/STOP.
- **D2**: employer-direct discovery and feeds.

| # | Requirement | Owner | Status | Evidence / next |
|---|---|---|---|---|
| G1 | Lovable steps reconciled | COORD | PROVEN | Steps 1–6: bab3aa72. Steps 7 + 9 + publish: Lovable 884a882a (built on the release candidate 8c63f044): migration 20261213100000 applied verbatim (verification: column anthropic_key present); "Confirm these once" card on Questions and in onboarding before START (getFoundation, existing saves, nothing pre-selected, explicit Save); Anthropic key field (never shown, Save/Remove, provider hint); Google free-tier sentence; no server file changed (coordinator review of the diff). Step 10: Lovable 11833b4d (migration applied; consent checkboxes; no server file changed). |
| G2 | Autopilot: explicit authorization before live execution | COORD | PROVEN | The owner chose "Pause until I say" (10:40 UTC) and pressed STOP (about 11:16 UTC). Round 47093526480: every finished lane prints "Autopilot is off — nothing will be applied to" for person 1 (the owner) and person 2. Live sending resumes only when the owner presses START. |
| G3 | START/STOP during in-flight submissions | UN | TESTED | No gap in the code read: the claim loop re-reads the switch before every claim; begin_submit re-reads it under the person's lock (held, not pressed); a press is written before it is made (uncertain → never resent); cap checked at Submit. e2e scenarios start-stop, stop-at-submit, uncertain-after-submit, killed-mid-submit, signal-at-submit, cap-at-submit (run 47091091608). The new per-employer gate adds no press path. |
| G4 | Last sponsorship family from its exact production text | COORD | PROVEN | Exact stored wording obtained from production (resolve 47110167930, Answers-page diagnostic): "will you now or in the future require the company to file, transfer, […], extend, or otherwise support an employment-based immigration petition or application" (Yes/No; 56 stops). It never says "sponsor"/"visa", so neither SPONSOR matcher recognised it. Fix: requiring the company to support an immigration petition, case or application is sponsorship (screening.mjs SPONSOR, answerpath.mjs SPONSOR_WORDS). Accuracy 166 cases, 0 wrong (+3: sponsor and renew variants settle No; no facts stays the person's); parity 48/48; held-out 200/200; benchmark 44/145, 0 wrong. PROVEN: resolve 47111273221 (main 49ba6d6f) answered the row from the profile ("1 answered from the profile and the rules"); it no longer appears among the waiting items (top is now prior employment, 29 stops). Postings it held: released 0 this pass, since each still waits on other items (mostly statement:resume_complete). |
| G5 | Resolve-pass starvation | QZ | TESTED | watch.yml/answers.yml: a round holds the clock pass back 6 h at most, then the pass runs beside it (as the "resolve" event already did: 47030796597, 47087550507). The release is a guarded PATCH that never matches a claimed posting. |
| G6 | 605 waiting on the person, in 8 categories | QZ | PROVEN (diagnostic) | Resolve 47087550507: 614 postings by hardest item: employer-specific 359, missing personal fact 141, recognition 91, researchable 15, answerable from the record 5, equivalent on file 3. 589 of the prior-employment instances wait on ONE owner statement (employment history complete). |
| G7 | Resolver and applier equally capable | QZ | TESTED | One engine (resolveQuestion); parity 48/48; accuracy 154 cases, pass and applier agree on 154/154, 0 wrong. Model reach explains at most 3 postings wholly. |
| G8 | Meaning-based equivalence | QZ | TESTED | Doubled labels, internal-application notices, legal-address parts, job country, profile links. Production benchmark 42 → 44 of 145 (answerable subset 101: 41.6% → 43.6%), 0 wrong; blank-firm (owner switch) would make 50 but 6 differ from the hand labels, so it stays off. 103 unresolved classed: (a) missing personal 44, (b) recognition 45, (c) researchable 13, (d) generation 1, (e) over-conservative 0. |
| G9 | Ashby/JazzHR/BambooHR: automated where legitimate | UN | PROVEN (measured) / EXTERNAL | Employer mode on main. Rehearsal R1 47096954754 (Ashby, submit off): 12 opened; 5 reached Submit, **all 5 carry invisible reCAPTCHA** ("decides at the press"); 6 stopped on person answers; 1 software fault. With the earlier record: 0 of 11 Ashby forms clean, so Ashby is restricted by the employers' own pages, not by ApplyNow. R2/R3 (47098071597, 47098075671): no BambooHR or JazzHR postings queued; their parked 12 and 46 are re-offered by timed rounds (autopilot stopped). Remaining route: owner decision 8 ("press and let reCAPTCHA decide"). |
| G10 | 253 restricted, by whose | UN | TESTED (mapped) | (i) external on the employer's page 73; (ii) ApplyNow configuration 180 (Ashby 158, JazzHR 18, BambooHR 4) + 1,480 queued Ashby + 159 own-site (OWN_SITE_HOLD); (iii) incomplete integration: technical 30, session 3, other 35, member ADP 34; (iv) over-conservative: form failure filed as check 12, SmartRecruiters resting 102. audit only=holds prints per row. |
| G11 | 45 recoverable + 35 other | UN | TESTED | Recoverable re-offered within bounds (requeueRecoverable); "other" counted by note family (otherFamily) in the holds audit; same-vacancy alternatives widened (looseMatch, exactly one open match). |
| G12 | Unread own career pages; more supply | D2 | PROVEN (report) | Seed boards (feeds 47098567743): 7,954 of 8,682 listed boards new to the catalogue (Greenhouse 4,139, Ashby 2,227, Lever 1,494); 200 added per saving run. Feeds: 1,063 postings read, 24 new employers. Employer-direct (discover 47098572222): sitemaps on 3 sites, 23 postings, 9 own apply routes, 1 additional qualified. Own pages with no recognised system unchanged (natcat 47098577495: NJ 387, remote 1,732). |
| G13 | Feed enable instructions | D2 | TESTED | docs/FEEDS-ENABLE.md (ZIPRECRUITER switch + tick; Adzuna, Jooble, USAJOBS keys). |
| G14 | Scoped service identity instead of owner + act-as | COORD | EXTERNAL (owner step) | Built (enginecreds.mjs; #23 applied). Production rounds show no "engine login" line, so they still use the owner's login with act-as. Owner: create the engine user, insert it into engine_identity, add ENGINE_EMAIL/ENGINE_PASSWORD secrets (docs/ENGINE-CREDENTIALS.md §4). Removing the owner's act-as follows one clean day (§5), by design after today. |
| G15 | Feature lifecycle audit | COORD | WIP | Final report §lifecycle. |
| G16 | Original-vs-current comparison | COORD | WIP | Final report §power (measured only). |
| G17 | Resume tailoring certification | COORD | PROVEN | Production provenance (resolve 47091793700, resumeprov.mjs, owner's own rows): submitted 14, of which tailored 12 (86%) and own 2; employer-confirmed 12/12 and 2/2; essential shown 88% tailored vs 44% own; read back clean 270/297 tailored. Own sent because "no tailored version passed read-back" 67 (the 30 Nov–2 Dec Node 20 PDF failure, fixed; 112 read-backs passed, 0 failed in tonight's rounds) + 4. Benchmark resumecompare (68 fictional pairs): unsupported claims 16 → 0, essential in top third 51.7% → 78.7%, preferred 62% → 100%, composite 88 → 94.7, about 7 ms, 0 model requests. Held-out: 0 unsupported. |
| G18 | Per-application resume provenance, private per member | COORD | PROVEN | resume_submissions (row level security: own rows) plus the last look's swap reason (633e1f9); counts-only report each resolve run. |
| G19 | Indeed / LinkedIn / ZipRecruiter / Monster via ApplyNow's backend | D2 | TESTED (findings) | Indeed MCP is "available only for Claude Connector" (backend not permitted). ZipRecruiter MCP needs no end-user OAuth; already built (zipmcp.mjs), owner switch. LinkedIn partner API closed to new partners. Monster partner-only. docs/PLATFORMS-2026-12-03.md. |
| G20 | Reusable components from 8 repositories | D2/UN | TESTED | 4 licensed (MIT/Apache-2.0), 4 unlicensed (nothing taken). Taken: openapply board list (MIT, notice kept) and its Ashby notes. No licensed JazzHR/BambooHR adapter exists. |
| G21 | Bring Your Own AI | NX | EXTERNAL / N/A (merged 229a547) | Sign in with ChatGPT powering a hosted backend: needs OpenAI authorization (interest form, owner). Claude subscription linking: forbidden for third parties. Own Anthropic key: optional cost, not built. Own OpenAI key: already built (mode D). docs/NEXUS-2026-12-03.md. |
| G22 | Foundational facts collected once, every member | QZ | PROVEN (counts) / Lovable step 7 | Resolve 47096962363: 9 one-time items for the owner. statement:resume_complete is on 352 postings, releases 202 alone; if Yes: 264 items settled, 103 postings wholly settled, 99 releasable (time-budgeted read). Then over_18 (44 postings, 9 in order), restrictive_agreement (49), gender (13), citizenship (10). Card: Lovable step 7. |
| G23 | SIWC for a public, remotely hosted, multi-user backend | NX | EXTERNAL | Not self-serve: requests must come from a runtime the user controls; hosted apps need OpenAI authorization (owner: interest form). docs/NEXUS-INTELLIGENCE-2026-12-03.md §1.1 (sources second-hand, marked). |
| G24 | Claude: authorized options | NX | TESTED | Member's own Console key (optional cost, billed to the member) built for mode D; no third-party OAuth; Claude.ai plan linking forbidden. §1.2 (read directly). |
| G25 | Gemini: own key, free tier, terms | NX | TESTED (existing) | Own AI Studio key already on main (free). Free-tier content may be used to improve Google's products; disclosure sentence in the Lovable prompt. No consumer-plan OAuth. |
| G26 | ChatGPT dots | NX | N/A (development aid only) | Personal assistant inside ChatGPT; no documented API or production integration; never a runtime dependency. |
| G27 | AI call audit and tier map | NX | TESTED | Every model call mapped to Tiers 1–4. Gap: the free-model boundary refuses only sensitiveQuestion classes; other protected classes are filtered at each call site. Recommendation: measure (counts only), then add protectedAsk at the boundary. |
| G28 | Unified model router | NX | TESTED (merged NEXUS 3 a71dc529) | airouter.mjs guard now sits at the engine's single model boundary (answers.mjs gemini()): open answers, list picks, agent reads, resume and letter writing, recruiter mail, assessment answers. Protected classes are refused before any model, per item. Measured on 145 production wordings: 86 protected; 27 that previously got past the applier's filter (prior employment 25, work authorization 2) are now refused: they go to the person instead of a model guess (standing rule). Logs "router boundary: …" each round. Accuracy, parity, held-out and benchmark byte-identical. |
| G29 | Member provider connection (Anthropic) | NX | DEPLOYED (owner-approved) | Migration applied and UI published (Lovable 884a882a). saveAnthropicKey validates against Anthropic's models endpoint, seals, writes only the member's own row. Not yet exercised with a real key (Lovable did not save one). |
| G30 | Shared non-personal intelligence | NX | TESTED (merged; migration applied) | public.shared_intel (service role only, RLS on, no member policy) + definer functions with SQL re-checks (no answers, no @, no phone-like numbers, no member id; employer facts only from the employer's own domain; two agreeing sources; quarantine on disagreement). Wired end to end for employer boards in resolve.mjs (hint only; bestFeed must still accept). Field/wording hints stored but deliberately not read by the applier (a person's answer does not prove what a label means). Logs "shared intelligence: …". Lovable 11833b4d: migration 20261213120000 applied (ai_workloads column and shared_intel table verified); Resumes card checkboxes, unchecked by default. |
| G31 | Router wired system-wide; paid tier per workload | NX | TESTED (merged; migration applied, UI published) | Member's own paid tier per workload (answers, letters, mail), empty by default; only after every free model failed, with key, model, both prices and a monthly limit; ledger re-read before each call; noNewFacts; never protected classes, list picks, agent reads, resume facts or titles. Panel-side model calls (gemini.server.ts) not routed (needs a TS guard). Lovable 11833b4d: migration 20261213120000 applied (ai_workloads column and shared_intel table verified); Resumes card checkboxes, unchecked by default. |
| G32 | Enhancement areas assessed | NX | TESTED (assessment) | NEXUS doc §4; the rest designed (§5). |
