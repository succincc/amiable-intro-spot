# Operation Apex: final report (1 Dec 2026, 3:00 PM ET)

States used throughout: **built**, **tested** (isolated: local or CI copies,
synthetic data, never production), **on main**, **published** (live on
applynow.lol through Lovable), **proven** (production evidence with a run
id), **blocked** (outside this repository), **awaiting owner**.

Synthetic results are never counted as production results.
- Configured capacity is not demonstrated throughput.
- Catalogue size is not verified job coverage.

The agents' own trackers hold the full evidence: `docs/completion/apx-*.md`.

## 1. Executive summary

- **The zero-sends defect was internal, and it is fixed** (application engine
  agent, `claimpage.mjs`).
  - Each portal lane read only the 30 newest queued postings of its kind,
    then set aside in code everything its rules hold.
  - In the owner's queue those 30 were SmartRecruiters postings at three
    employers resting after real human checks.
  - The lane never saw the **96 claimable postings** behind them and
    reported "nothing was waiting":
    - SmartRecruiters 50, Eightfold 17, UKG 11, ADP 8, Paylocity 5, iCIMS 3,
      Pinpoint 2.
  - Lanes now read page by page until they win a posting. No claim rule
    changed.
  - The report that counted "204 claimable" also over-counted; it now
    applies the claim's own rules.
- **Two high-severity answer-accuracy defects**, found by held-out tests
  (QA agent), are fixed at the root, with held-out cases:
  - a person who needs sponsorship could be answered "No" when the question
    embedded the employer's instruction;
  - "Have you ever worked for X?" could be answered "No" when the resume
    spelt X differently (IBM / International Business Machines).
  - Both are classes the rules say must never be guessed. Whether either
    ever reached a real application is in section 15.
- **A privacy defect in the new submission evidence was fixed and shipped
  before any evidence row existed** (main 58e7cf5). Secret fields with
  unusual labels, or secret-shaped values, could have been kept.
- **An engine gap: "I only want remote jobs" was never read by the
  applier** (product agent).
  - Fixed: unknown postings are parked, never guessed.
  - Production check: neither person has remote-only chosen, so no real
    application was affected.
- **Answer intelligence:**
  - "Cut short" questions were mainly our own truncation (labels cut to
    60/70/90 characters), now written whole.
  - On 159 held-out questions, answers from the record went from 14
    (1 wrong) to 34 (0 wrong). Synthetic: direction, not a production rate.
- **Coverage:** newly verified Workday employers' postings 4–30 days old
  would have waited up to about 6 days; they are now read on the first
  visit. Today's resolver run verified **51 employers listing 25,817
  openings**.
- **Capacity and equality:**
  - The daily cap is optional: no number means no personal limit, for
    everyone. Owner and members are equal.
  - Operational budgets stay enforced, including a runaway circuit of 600
    presses an hour.
  - Empty lanes stop before the browser install: 19× fewer requests in an
    isolated test.
- **Production today:**
  - **0 applications sent**: every stop was legitimate, or was the defect
    above.
  - Every held job was restored one at a time and measured healthy, except
    natcat and resolve, which are deliberately held for a day of yield
    measurement. 0 database errors.
- **Certification of the integrated release:** section 13.

## 2. Inventory items (docs/APEX-INVENTORY.md) and their final status

The Apex changes below are tested in isolation and integrated on `apx/int`.
They are **on main once section 13's certification passes**. Older items
keep their earlier state, with production evidence where it exists.

### A. Applying / accuracy

| # | Item | Final status | Evidence |
|---|---|---|---|
| A1 | No sends since release B | internal cause fixed (lane page starvation); production proof pending | apx-ats.md; claimpage.mjs; verify 46692452587 |
| A2 | Workday work history from the latest role | fixed on main earlier (2b6bdb0); reviewing up to 97 past applications is the owner's call | slot 6 overnight |
| A3 | Paylocity boxes emptied | fixed on main earlier (1dbbcd6); unproven | fc-thru3.md |
| A4 | Breaker "fetch failed" crash | **proven**: no uncaught breaker error in any lane since | today's rounds |
| A5 | Human-check holds recovered | open | — |
| A6 | Resume after a check is cleared | open (extension path) | — |
| A7 | Oracle/iCIMS email step with an invisible check | external: honest stop, unchanged | — |
| A8 | One employer, two spellings, two workers | fixed within a lane (employerKey); across lanes open | apx-ats.md |
| A9 | Login loop, wrong repeats | fixed on main earlier; unproven | fc-thru3.md |
| A10 | No distance measured | fixed on main earlier (remoteByWords); 13 still unmeasured today | verify 46692452587 |
| A11 | Requeue loops | iCIMS detached frame fixed (framegone.mjs); rest open | apx-ats.md |
| A12 | Emailed code wait | built, off (VCODE_STRICT): owner decision | — |
| A13 | UKG only from a signed-in account | blocked: account creation off; owner decision (UKG test) | — |
| A14 | ADP "account already exists" | external | — |
| A15 | Systems with no applier (Dayforce, Paycom, …) | open; counted (ADP 142, UKG 83, Paylocity 39 employers seen) | resolve 46675280583 |
| A16 | Ashby, BambooHR, JazzHR held by name | owner setting (HOLD_SYSTEMS) | — |
| A17 | Own-site holds | deliberate hold | — |
| A18 | ADP myjobs routes | per inventory | — |
| A19 | Assessment lane | off | — |
| A20 | Ashby "unconfirmed" receipt link | open | — |
| QA-D4 | Final button worded "Submit ›" pressed as an ordinary step | fixed, tested | apx-ats.md |
| QA-D5 | "Thank you for applying" not counted as press evidence | fixed, tested | apx-ats.md |

### B. Answers / questions

| # | Item | Final status |
|---|---|---|
| B1 | Owner's one-time answers | awaiting owner: section 5 (11 answers free 46); Resolve All now ordered by "frees most first" |
| B2 | Misclassified rows | fixed at the source (stopwords.mjs); old rows clear on the next visit |
| B3 | Form intelligence | improved (aria references, ambiguity rule); fixed a wrong-question completion |
| B4 | Questions cut short | root fixed (our own truncation) |
| B5 | Repeated answer failures | partly: QA-D1 and QA-D2 fixed in its two top topics |
| B6 | 3 parked with no question | open: needs the production split (slot P3) |
| B7 | Answer save over the time limit | **proven** fixed (migration 17: no save refused today) |
| B8 | Free AI allowance refuses most requests | external; a per-person fair share is not built |
| B9 | Written answers not checked | already on main (standsUp / writtenSound); inventory row was stale |

### C. Discovery and catalogue

| # | Item | Final status |
|---|---|---|
| C1 | Six held jobs | **proven**: sweep, discover, crawl, indexes and nearby measured and restored; natcat and resolve measured healthy, deliberately held for a day of yield |
| C2 | Read the east catalogue | **proven**: natcat 46674976254, checksums verified, incremental |
| C3 | Website merges | off: owner decision (11.3% false) |
| C4 | Catalogue growth saving | owner switch; a by-hand run was used today |
| C5 | Failed employers | unchanging failures back off (discoknow.dueForLook): tested |
| C6 | Opportunity expansion | open |
| C7 | iCIMS search refuses runners | external |
| C8 | Member 2's eligible postings unclaimed | member's own autopilot is off: not a defect |
| C9 | Browser is the slow part | more settled without a browser (careersprobe): tested; slots Q2–Q5 measure it |
| C10 | NJ employers with no website | open |
| C11 | NJ-first allocation | **proven**: 94 of 143 added were NJ |
| C12 | OpenStreetMap / CMS | nearby (OSM) restored to its weekly run, as before the hold; owner may still decide; CMS refuses (external) |
| C13 | Web archive index | crawl restored and measured (1,927 boards) |
| C14 | SEC needs a contact header | owner decision (a contact address in a public log) |
| C15 | Job boards | external, by rule (never automated) |
| C16 | Board copies per person at 30 people | open |
| new | Newly verified boards waited up to 6 days | fixed (quick.mjs back-read, bounded): tested |
| new | Monitor shard caches lost finds | fixed (resolve.yml): tested |

### D. Mail and lifecycle

| # | Item | Final status |
|---|---|---|
| D1 | Status reading | measured on a new held-out set H6: 71/75; interviews 14/14, rejections 18/18, offers 6/6 (too few), 0 wrong status moves in 41 |
| D2 | Reconcile received mail (`--apply`) | ready, idempotent (tested twice, identical); production slot P2 (owner-approved) |
| D3 | Mailbox catch-up cursor | docs corrected; production confirmation in one mail run |
| D4 | Held vs receipts reconcile | docs corrected |
| D5 | Urgent notices | held as instructed (migration unapplied) |
| D6 | Strict emailed-code path | off: owner decision |
| D7, D8 | Follow-ups, introductions | owner decisions; switches off; nothing sends |
| D9 | Recruiter visibility | verified: off by default, own rows only, anon none |
| D10 | Rejection unfiled across two applications | open |
| D11 | Auto-reply and calling | person's switches (off) |
| D12 | Daily report sources | open |
| new | "You have cancelled the job alert" read as a closed position | found, not fixed (also on main) |

### E. Resume

| # | Item | Final status |
|---|---|---|
| E1 | In-house first | verified on the production path; "prepared ahead" now labelled truthfully |
| E2 | DOCX | on main earlier |
| E3 | Exact version per application | verified: every attach path records it |
| E4, E7 | Quality, outcome and conversion analytics | cohorts by maturity, with intervals and "too few to tell" |
| E5, E6 | Optional modes | off (optional, paid or partner) |
| new | Resume parser put the city in place of the employer | fixed, held-out 9/9 clean |

### F. Security and multi-user

| # | Item | Final status |
|---|---|---|
| F1 | Access requests (S5) | partly: no address enumeration, per-caller limits, owner-checked reference (migration #20); real address verification blocked (no mail path) |
| F2 | Engine key unseals (S6) | published (4ded796 live); SEAL_UNSEAL_KEY unset |
| F3, F4 | S2, S1, S3, S4, S10 | on main and published earlier |
| F5 | Extension autopilot loop | resolved in code (1.4.5 never starts it) |
| F6 | New-user readiness | interface steps in the Lovable prompt |
| F7 | Branch runs fenced from production secrets | strengthened: verify.yml leaked the engine key to branch runs where QUICK_STATE_KEY was unset; fenced; the check now catches the dodge |
| audit | Deep audit of current main | no High or Critical open; one Medium (design): verify.yml gives branch runs the owner's read sign-in; needs scoped credentials (owner) |

### G. Infrastructure and resilience

| # | Item | Final status |
|---|---|---|
| G1 | Breaker and budgets | **proven** (closed all day, 0 database errors) |
| G2 | Threshold variables | owner (defaults in force) |
| G3 | Claims test at 30 workers | security agent's loadtest: every posting taken once at 2/8/16/30 workers |
| G4 | phones.yml time limit | open |
| G5 | Engine routes answered 403 when the database was down | fixed (503 with Retry-After): tested; live after publish |
| G6 | Actions target Node 20 | open (warning) |
| G7 | tick.ts resilience step | open |
| G8 | Watchdog summaries saved | off (switch) |
| G9 | Scale switches | peek lanes (on), optional cap; dynamic runaway bound not built |
| G10 | Batched rank writes cost WAL | owner decision |
| G11 | Heavy measure reads | measured (13.5 MB a run, block.mjs 4.6–5.0 MB); cuts not done |
| G12 | Owner dashboard | open |
| G13 | No copy of rows outside Supabase | open (zero cost limits it) |
| G14 | Portability | open (design) |
| G15, G16 | GitHub's scheduler misses | external |
| G17 | Trusted runner network | cost/external |
| new | Browser install failures | retried 3× in every workflow that installs it (apply on main; 13 more in this release) |

### H. Panel (Lovable)

| # | Item | Final status |
|---|---|---|
| H1 | OVERDRIVE rollout | **published** (live marker matched main) |
| H2 | Server changes after 905411f | published with 2630c383c903 |
| H3 | Urgent notices | held |
| H4 | Gmail connect after S2 | owner check on the live site |
| H5 | 403 → 503 | built; live after the next publish |
| H6 | Queue watch data | off (summary switch) |
| H7 | Auto-resume in the extension | open |
| H8 | Re-run the journeys on the published panel | after the Lovable prompt (section 14); scripts in the product tracker |

## 3. Each agent's contribution

| Agent | Branch | Main result | Tracker |
|---|---|---|---|
| Answers | apx/ans | QA-D1/D2 fixed; whole question wording; 14→34 answered on held-out; Resolve All ordered | apx-ans.md |
| Application engine | apx/ats | lane starvation (96 postings); unsent report; iCIMS frame; QA-D4/D5; evidence on every press path; SmartRecruiters evidence report | apx-ats.md |
| Coverage | apx/cov | new boards read back over 30 days; resolver backs off unchanging failures; shard cache defects; restore plan | apx-cov.md |
| Resume and lifecycle | apx/rec | reconcile `--apply` ready with read-back; held-out lifecycle 71/75; parser fix; cohorts by maturity | apx-rec.md |
| Performance | apx/perf | empty-lane peek (19× fewer requests); optional cap with runaway circuit | apx-perf.md |
| Security | apx/sec | deep audit; access gate; engine-key fence; install retries; least-privilege tokens; 503 on outage | apx-sec.md |
| Product | apx/ux | remote-only enforced; evidence and data-export functions; 12 interface defects; competitor matrix | apx-ux.md, LOVABLE-APEX.md, COMPETITIVE-MATRIX.md |
| QA | apx/qa | 5 defects by held-out tests; decisions checklist; history; 200 safeguard cases on every branch | APEX-DECISIONS.md, APEX-HISTORY.md |

## 4. Historical requirements

`docs/APEX-HISTORY.md` (QA agent) reconciles every requirement from Maximum
Performance through Final Activation, with evidence.

## 5. Owner decisions

`docs/APEX-DECISIONS.md` sorts the 34 into four groups: what genuinely needs
you, what existing preferences already answer, safe reversible defaults, and
what depends on external providers.

Most useful first:
1. **The one-time answers.** 11 answers free 46 postings; "My resume is
   complete" alone frees 21, and U.S. sponsorship frees 7–10. Nothing is
   guessed for you.
2. **Scoped read-only database credentials for verify.yml.** This is the
   one open Medium security finding.
3. **Your own daily cap.** It stays at 300 until you choose "Unlimited" in
   settings, once Lovable adds the control.
4. **UKG account creation.** The one controlled test, already authorized,
   unblocks UKG's 11 queued postings.
5. **The SmartRecruiters rule and the review of up to 97 Workday
   applications.** Both are evidence-only; nothing is resent.

## 6. External blockers

The 15 listed in the inventory are unchanged:
- iCIMS refuses runners;
- UKG and Ashby human checks;
- an existing ADP account;
- the free AI allowance;
- the Sign in with ChatGPT partner trial;
- CMS and SEC refusals;
- GitHub's scheduler misses;
- no mail-sending path for address verification;
- and the rest as listed.

## 7. Before and after (measured)

| What | Before | After | Where |
|---|---|---|---|
| Owner's postings a lane could reach | 30 newest, of which 54 resting | every page until a win (CLAIM_PAGES 8) | isolated fixture; production next round |
| Requests on an empty lane | 150 + browser install (1–2 min) | 8, no browser | isolated, 2 people, 0 mismatches |
| Answered from the record, held-out | 14 (8.8%), 1 wrong | 34 (21.4%), 0 wrong | synthetic held-out set |
| Lifecycle reading, held-out H6 | 68/75 | 71/75; 0 wrong status moves | synthetic held-out set |
| Saving an answer | ~60 s (cancelled) | 0.15–1.2 s | proven since migration 17 |
| New Workday board's older postings | up to ~6 days | first read | code and tests |
| Resolver unchanging failures | a browser look weekly | backed off 7→60 days | tests |

## 8. Production application results

- **Today:** 0 sent across all rounds.
  - Stops were legitimate (answers only the owner holds, sign-ins, human
    checks after the press, one program defect), plus the lane defect,
    which is now fixed.
- **Last 7 days:** 42 sent of 111 attempted, 33 confirmed by the employer,
  0 interviews (verify 46663994183).
- **Before and after the lane fix:** section 15.

## 9. Discovery and monitoring

- **sweep:** 368 new postings.
- **natcat:** 143 employers from the verified east release (94 NJ).
- **NJ monitor:** 6,042 websites at 8,473 an hour.
- **resolver:** 51 employers verified, 25,817 openings, p95 296 ms.
- **crawl:** 1,927 boards.
- **indexes:** 1,416 index employers, all already held.
- **discover:** report-only by its gate.
- **Catalogue yield so far:** 11 eligible per 1,000 added, against 466 from
  the public feeds. Its NJ loss is mostly unsupported hiring systems (389).

## 10. Security and reliability

Section 2, F and G. No High or Critical finding is open. One Medium needs
the owner.

## 11. Scalability

- The optional cap removes the user-facing ceiling. Operational budgets
  stay.
- The benchmarks of 300, 1,000, 5,000 and 10,000 applications a person a
  day: section 15 says what was measured. Nothing is extrapolated.
- The browser path is the bound: 25–131 s per application per lane in
  production, and 20 concurrent jobs on a public repository.

## 12. Cost and resources

- $0 added.
- Free GitHub runners on a public repository, Supabase free tier, free AI
  providers.
- Empty lanes no longer spend a browser install or 150 requests.

## 13. Release commits and certification

To be filled in at release: the integrated commit, checks (Node 20 and 22),
loadtest, e2e with all scenarios, and main's checks.

## 14. Lovable instructions

In order:
1. **Migrations #19 and #20** (docs/LOVABLE-ACTIVATION.md):
   - `20261206140000_daily_cap_optional`;
   - `20261206150000_access_gate`;
   - then mirror both, regenerate types, run every check, and publish only
     with zero findings.
2. **Interface:** docs/LOVABLE-APEX.md Part 1 (12 steps), plus:
   - the daily cap control: "Unlimited (recommended)" or "Set a daily
     limit";
   - the access reference on sign-up and /admin;
   - Resolve All's order line;
   - the "prepared ahead" resume label.
3. **The deep security scan**, with the request text in apx-sec.md §5.

## 15. Remaining defects and unfinished work

To be completed at release.

## 16. Independent Codex audit instructions

To be completed at release.

## 17. Private rollout readiness

To be completed at release.

## Competitive superiority assessment

docs/COMPETITIVE-MATRIX.md has the capability matrix: ten named products
plus AIApply, each cited. No competitor publishes independently verified
outcome figures, so their numbers are marked as marketing claims.

- **Measurably ahead**, with our own production evidence and no rival
  figure:
  - never guessing protected answers;
  - no duplicate or uncertain resends;
  - confirmation tracking: 33 of 42 sent confirmed by the employer, 78.6%
    [64.1–88.3%];
  - $0 cost;
  - per-person isolation.
- **Behind:**
  - throughput today (answers and supply);
  - breadth of hiring systems;
  - no preview of the filled form before Submit (evidence after Submit
    exists now).
- **Unproven on both sides:** interviews. Ours: 4 in 245 over 30 days,
  1.6% [0.6–4.1%].
- **Implemented today toward superiority:**
  - the lane fix (throughput);
  - whole question wording and the accuracy fixes (autonomy without
    guessing);
  - the 30-day back-read and resolver back-off (coverage);
  - empty-lane savings (efficiency);
  - equal capability for everyone (no tiers).
