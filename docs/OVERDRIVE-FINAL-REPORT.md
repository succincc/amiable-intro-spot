# Overdrive: overnight finalization report (3 Dec 2026)

Evidence levels:
- **PROVEN**: production run id, or the owner's own observation.
- **TESTED**: isolated tests or CI.
- **BUILT**: code on main.
- **OPEN**: not done.

Master checklist: `docs/ACCEPTANCE-TRACKER.md`. Independent-review handoff: `docs/HANDOFF-2026-12-03.md`.
Lovable steps: `docs/LOVABLE-FINAL-HANDOFF.md`.

## 1. Executive summary

- **Main is stable and certified** (`main` at the head of this report's commit). Every merge tonight passed
  checks.yml, including gate-env, which runs what production runs. 1,495 unit checks; held-out accuracy 136 cases,
  0 wrong; pass and applier agree 48/48.
- **The dashboard is no longer slow.** The review build went from 108 s to about 0.6 s. The owner confirmed it is
  "noticeably faster".
- **The Questions page is restructured and published.** It has three sections, one-click saves and an honest
  badge.
- **Employer address discovery works in production.** One of the owner's two benchmark employers was resolved
  automatically from an official page. The other has three candidate places at three different addresses, so it is
  correctly offered for a one-tap choice.
- **Sponsorship is substantially fixed.** It was traced end to end with path-id diagnostics. In production, one of the
  two big wordings is cleared and rows are answered from the profile. The last family ("file, transfer, and/or sponsor")
  was found misread as a compound question; its fix is in §3.
- **Security:**
  - owner least privilege (migration #29, tested, awaiting Lovable);
  - an SSRF hole in the new address reader, closed;
  - pass-dispatch abuse, throttled;
  - employer names masked in public logs (PROVEN);
  - real former-employer addresses scrubbed from fixtures.
- **Throughput:**
  - lane logs no longer cut at 64 KiB;
  - an 8-minute stall in every round removed (PROVEN);
  - blocked applications classified, with recoverable ones re-offered within bounds.
- **Important production fact:** the owner's autopilot is ON. 10 live applications were sent today by 03:52 UTC. The
  header's "Stopped" was a display defect: it shows "Stopped" when the journey request has not loaded (fix: Lovable
  step 6). The owner was notified by push at 05:50 UTC.

**Recommendation: CONDITIONAL GO** (§15).

## 2. Agents and deliverables (all on Opus)

| Agent | Delivered (on main) |
|---|---|
| REC (recognition) | Persistence e2e; relatives by scope; capacity-aware prior employment; question grouping; sponsorship fixes (option lines in the question's words, need/require, mirrored pairs, the authorized-for-any-employer line, examples / purpose clauses / instructions stripped, I-9 named, status lists named, New Mexico ≠ Mexico); badge = the page's unique count; employer-name masking in logs; path-id diagnostics |
| EXE (execution) | Address controls never asked of the person (Paylocity, Workday); format-refusal recovery; employer address discovery (OSM, official pages, store locators); method versioning; one-address-in-town; re-offer of address-held postings; SSRF-safe fetches |
| LIFE (security, panel) | Least privilege #29 with adversarial tests; one-click save server (compare-and-set); Questions page server API; Inbox and Settings payloads (730 KB → about 17 KB); SSRF fix; pass throttle; log audit (0 personal data in 29 logs); autonomy audit (32 steps, 0 problems) |
| DISC (discovery) | Title synonyms and abbreviations; feeds for every member; Workday 429/503 shared pause; delisted postings closed; Phenom sites every run; the unsupported-platform loss broken down |
| THRU (throughput) | Log flush; the other lane's address-step stall (Python 3.12); human-check rests from the event log; blocked-application classifier and bounded recovery; pass-over tally |
| COORD | Dashboard performance root cause; answered-since-pass; the save starts the pass; tracker, handoff, Lovable handoff, merges, production proofs, privacy scrub |

## 3. Sponsorship: root cause and resolution

The owner's confirmed facts were on file all along ("work_authorized both; needs_sponsorship both", every pass).
Answers still failed through several independent causes, each found from production diagnostics:

1. Option lists phrase Yes/No in the question's own words: "No – I will not require sponsorship", "Yes, I will need…",
   and mirrored pairs.
2. A label repeated by the form was counted as a second question (panel).
3. The compound "authorized and will not require sponsorship" was asked even with both facts confirmed.
4. Example lists, purpose clauses and answering instructions were read as extra conditions.
5. The answers page never asked the engine with the row's own list.
6. "File, transfer, and/or sponsor" is read as two questions in one (`topic-compound`: 15 items in production run
   47063211914). Fix: see §16.

Production progression:

| Pass run | Remaining "still waiting" pair | Answered from profile |
|---|---|---|
| 47030796597 (before) | 74 + 74 stops | — |
| 47046133730 | 54 + 54 | 0 |
| 47059044299 | **one cleared**; 57 | 2 |
| 47063211914 | 57 (cause named: topic-compound) | 0 new |
| 47067146230 (verb list as one act) | 56; released 1 of 1 | — |
| 47071560842 (doubled-label shapes) | 56; still topic-compound (10 pass + 4 Answers page) | — |

What stays with the person by rule: I-9 document questions (11), immigration-status lists, and non-U.S. postings.

## 4. Employer address discovery benchmark

- **Isolated:** 11 of 11 as expected, 0 wrong addresses; resolvable employers 0 of 5 before, 5 of 5 now.
- **Production:**
  - The research step had timed out silently in every round; now fixed.
  - Rehearsal 47054285958: one benchmark employer resolved.
  - Rehearsal 47058537276: the other is ambiguous, with 3 candidates at 3 distinct addresses on 3 roads (2 proven), so it is
    offered and never guessed.

## 5. Discovery

- Title synonyms (synthetic 104 → 123 kept). Production discover report 47045724308: 6 titles kept only under another
  spelling; lists read 4–5 (was 1–2).
- Feeds (owner): 85 matching / 34 new (47008182854) → 123 matching / 64 employers / 30 would be added (47042180890). Too
  few to attribute to tonight's changes.
- Workday: 80% of requests were refused with 429/503 over 8 runs. The shared pause is built; its effect is not yet
  measured.
- Unsupported platforms (natcat 47045721364), NJ 670: 387 are own pages with no recognized system. Many of the rest
  are already queued for existing adapters. Dayforce, Paycom, Taleo Enterprise and AppliTrack publish no permitted list.
- Free feeds needing owner keys: Adzuna, Jooble, USAJOBS.

## 6. Indeed, LinkedIn, ZipRecruiter

| Platform | Access | Achieved | Limitation |
|---|---|---|---|
| Indeed | No third-party search/apply API; connector only for platforms Indeed approves | Employer-direct routes | Partnership required (owner); automation forbidden |
| LinkedIn | Partner-only APIs | Employer-direct routes | Partner program (owner); automation forbidden |
| ZipRecruiter | Official read-only MCP search, no account | Built and tested (`zipmcp.mjs`) | 403 to GitHub runners (27 Nov). Re-probe blocked tonight by the session's permission system. Owner: repo var `ZIPRECRUITER=on` plus tick the source; the next feeds run reports answered/refused |

No placeholder or simulated integrations exist. Native Easy Apply, Indeed Apply and Quick Apply are not offered to
third parties.

## 7. The parked postings (holds audit 47056797581, owner, read-only)

**998 parked.**

| Class | Count | Notes |
|---|---|---|
| Waiting on the person (a question only they answer) | 605 | |
| Genuine restriction | 253 | Ashby 158, SmartRecruiters 35, JazzHR 18, …; 180 of these are the owner's HANDOFF_SYSTEMS setting |
| Submit was or may have been pressed | 60 | Never resent |
| Technical / form failure / session | 30 / 12 / 3 | Recoverable: re-offered after 12 h, at most 3 attempts in all |
| Other | 35 | |

Queued but held back:
- Ashby: 1,480, held by name (the owner's setting);
- SmartRecruiters: 102, resting (7 employers with 3 human checks in 3 days);
- Workday: 24 with no distance measured; 13 at 3 attempts.

Same vacancy open elsewhere: 1. Member: 34 parked, all ADP class (a).

## 8. Throughput before and after

- **Before** (2 Dec, 18:03 UTC): 0 sent that day; a release had broken two rounds.
- **Tonight:** the owner's rounds run with autopilot on; 10 of 300 sent by 03:52 UTC.
- **Fixed** (PROVEN where marked):
  - 8 minutes lost per round in the other lane (PROVEN: Python 3.12 in rehearsal);
  - logs cut at 64 KiB (15 of 27);
  - human-check rests dated wrongly.
- **Remaining bottlenecks, in order:**
  1. person questions: 605 parked, 578 stops;
  2. the owner's Ashby/JazzHR/BambooHR hand-off setting: 1,480 queued plus 180 parked;
  3. SmartRecruiters resting;
  4. Workday distance unmeasured.

## 9. Security

**Fixed with tests:**
- least privilege #29: the owner reads 0 of another person's rows in 42 tables and 0 of 4 credential columns;
  members are refused 23/23 owner-only operations; the owner still administers;
- SSRF in address discovery (`publichost.mjs`);
- resolve-pass dispatch (active members only, 1 a minute);
- partial employer name in logs;
- real addresses in fixtures.

**Remaining:**
- #29 is not applied yet (Lovable step 2);
- low: `resolve_passes.requested_at` is writable by its own person (affects only their own throttle);
- one older public log has a partial employer name (owner: delete or let it expire);
- `catalogue-cold` artifacts publish employer directory names (owner decision);
- the engine still signs in as the owner with an act-as header until it has its own login.

## 10. Tests and production evidence

- **CI:** checks.yml green on every merge (last full main: 47045706005 on 1a5f3fc, plus each branch's certification).
  e2e 47039189404, 47047432394, 47051787404, 47056112757, 47060200695. loadtest 47032733576, 47041089751.
- **Production:**
  - rehearsals 47034309350, 47040530190, 47041739850, 47050247231, 47054285958, 47058537276;
  - resolve runs 47046133730, 47050250840, 47054551193, 47059044299, 47063211914;
  - natcat 47045721364; discover 47045724308; feeds 47042180890; holds audit 47056797581.

## 11. Owner and member functionality

- Members get the same job-seeking functions: Questions, saves, the review band (code; #26 pending), feeds for their
  titles, address discovery.
- Administration is owner-only (#29 pending application).
- The member's autopilot is off.

## 12. Remaining limitations and blockers

1. The sponsorship "file, transfer, and/or sponsor" family (see §16).
2. Lovable steps 1–6 (publish; #29; #26 plus the switch; Questions counts/edits; Inbox/Settings; header status).
3. The person's 605 parked postings need the owner's answers. The Questions page now shows them honestly.
4. Owner decisions:
   - the Ashby/JazzHR/BambooHR hand-off setting;
   - group-scope prior employment "No";
   - relatives (past and friends);
   - multi-location postings;
   - `catalogue-cold`;
   - the old log.
5. External: Indeed/LinkedIn partnerships; ZipRecruiter switch; free feed keys.

## 13. Lovable instructions

`docs/LOVABLE-FINAL-HANDOFF.md`. Tell Lovable: "Follow docs/LOVABLE-FINAL-HANDOFF.md in order."

## 14. Before START is considered settled

1. Decide whether autopilot should be on. It is on now; press STOP if not.
2. Lovable steps 1, 2 and 6 at minimum.
3. Answer the Questions page's "Needs your attention" items.
4. Confirm the next round's lane logs show "people's rounds done" and verdicts (the log-cut fix).

## 15. Recommendation: CONDITIONAL GO

The engine is safe and certified; safeguards are intact (STOP proven, never resend, honest answers). Conditions:
- Lovable steps 1, 2 and 6;
- the owner's decision on autopilot and the hand-off setting;
- the sponsorship fix in §16 confirmed in the next production pass.

## 16. Last-minute status (09:05 UTC)

- **main = b03597d** (plus this report). Certified locally: unit 1,497/1,497; accuracy 146 cases, 0 wrong; parity
  48/48; production benchmark 42/145, 0 wrong.
- **Last fully green main check:** 47063713352 (e099532). Runs on d658de8 and b03597d are in progress; each
  increment in them was green on its own branch (47063996115, 47068203324).
- **The one open sponsorship family:** "will you now or in the future require the company to file, transfer, and/or
  sponsor …" (56 stops) is still classified `topic-compound` in production. Every locally built shape of it now
  settles No (146 accuracy cases), so the stored production text differs from every shape built.
  - Next step: `audit.yml only=answers` prints the full masked wording. A watcher is dispatching it in the first
    production gap. Fix from that exact text (agent REC, one rule).
  - Impact: U.S. work questions hold 34 postings; only 4 are held by nothing else.
- **Owner autopilot:** ON in production (see §1). Nothing in tonight's work changed it.

## 17. Final Ascension release candidate (11:35 UTC)

**Release candidate** = main after merging QZ 690b0a3d, UN a53b757f and D2 0af7c152 (plus NEXUS 229a547 and resume
provenance, already on main). Certified locally on the combined tree: unit 1,538/1,538; accuracy 154 cases, 0 wrong,
pass and applier agree 154/154; employer address benchmark 11/11, 0 wrong; wfcheck, tsc, eslint, `node --check`
clean. Each branch's checks.yml (gate-env, applier, panel, fixtures, window) is the merge gate.

### Power report (measured only; M measured, P production, E expected, n/c no comparable measure)

| Dimension | A. Original | B. Before Overdrive (2 Dec) | C. Release candidate (3 Dec) | D. Expected next |
|---|---|---|---|---|
| Review build (Dashboard, Questions) | n/c | 107,651 ms (M) | about 600 ms (M), about 180× | same |
| Inbox payload | n/c | 729,542 bytes (M) | about 17 KB (M), about 43× | same |
| Production answer benchmark (145 wordings) | 6/145 | 41/145, 0 wrong | 44/145, 0 wrong (M); answerable subset 101: 43.6% | 50/145 if the owner turns on blank-firm (6 differ from the hand labels) |
| Held-out accuracy | n/c | 88 cases, 0 wrong | 154 cases, 0 wrong (M) | ≥154, 0 wrong |
| 103 unresolved benchmark wordings | n/c | unclassified | (a) missing personal 44, (b) recognition 45, (c) researchable 13, (d) generation 1, (e) over-conservative 0 (M) | — |
| Waiting on the person | n/c | 516 answer-blocked (P) | 614 postings classed by hardest item (P); 589 prior-employment instances behind ONE statement | released counts per fact printed by the next resolve pass (E) |
| Sponsorship | n/c | 74 + 74 stops (P) | one wording cleared (P); "file, transfer" family settled No in tests (M) | released in production by the next pass (E) |
| Resume tailoring | n/c | unmeasured | 14 submitted, 12 tailored (86%), employer-confirmed 12/12 (P); unsupported claims 16 → 0 on 68 pairs (M) | same |
| Ashby / BambooHR / JazzHR | n/c | whole-system hand-off | per-employer execution, press only without a check (M: clean form pressed and sent; invisible check not pressed) | R1–R3 measure the share; the record says close to 0 for Ashby (8/8 presses met reCAPTCHA) |
| Restricted 253 | n/c | one class | (i) 73, (ii) 180 + 1,480 queued + 159 own-site, (iii) 102, (iv) 114 (P, mapped) | audit prints per row |
| Discovery lists read per run | n/c | 1–2 (P) | 4–5 (P) | + employer-direct pages and up to 200 seed boards per saving feeds run (E) |
| Address research | none | always timed out (P) | 5/5 resolvable found, 0 wrong (M); 1 of 2 auto-resolved (P) | same |
| Live sends | n/c | 0 on 2 Dec (P) | 10 by 03:52 UTC; 2 counted today at 11:11 UTC (P) | owner's START/STOP |
| Operating cost | $0 | $0 | $0 | $0 |

No overall multiplier is claimed. Throughput gains need a production day with autopilot on and the owner's one-time
facts confirmed.

### Throughput funnel

The daily summary (summary.yml, about 12:07 UTC) gives unique qualified, executable, attempted, submitted and
employer-confirmed per person. Until it runs, the measured production funnel for the owner is: 614 postings waiting
on answers; 998 parked; 1,480 Ashby queued behind the hand-off; 2 sent today at 11:11 UTC; employer-confirmed 14 of
14 resume-tracked submissions.

### Recommendation: CONDITIONAL GO

Safe to ship: STOP honoured at every stage (e2e), never resend, honest answers (0 wrong in 154), least privilege
applied, employer names masked, $0 cost. Conditions:
1. The owner's STOP/START decision (pause requested; production still on at 11:11 UTC).
2. Production proof of Question Zero's release counts and the sponsorship family in the next resolve pass.
3. Lovable step 7 for the "Confirm these once" card.
4. The owner's one-time facts, which are the single largest lever (docs/OWNER-DECISIONS-2026-12-03.md).

## 18. Final Ascension close-out (13:05 UTC, 3 Dec)

**Main** carries every certified branch:
- QZ 690b0a3d, 0718b311 and acae36d5;
- UN a53b757f;
- D2 0af7c152;
- NEXUS 229a547 and b6f088ed;
- the Lovable UI 884a882a;
- the coordinator's fixes: Yes before No; the QZ owner switches reaching workflows; the Answers-page wording diagnostic; sponsorship without the word.

Main CI fully green on cb8b35e3 (47102763179) and 246b09de (47103601312). The latest head's run is in the tracker.

### Production proofs since the release candidate
- **STOP:** round 47093526480 prints "Autopilot is off" for the owner and the member in every lane.
- **Foundational facts:** resolve 47096962363 and later.
  - statement:resume_complete is on 325–352 postings and releases 191–202 alone.
  - If Yes: at least 216 items settled and 86 postings releasable (time-budgeted read).
- **Answers:** items left for the owner 416 → 359; one posting released (47102770440).
- **Ashby:** 5 of 5 forms that reached Submit carry invisible reCAPTCHA (R1 47096954754). Restricted by the employers' own pages.
- **Seed boards:** 7,954 new boards available, 200 per saving run (feeds 47098567743).
- **Last sponsorship family:**
  - exact stored text obtained (47110167930);
  - fix 49ba6d6f;
  - PROVEN: resolve 47111273221 answered it from the profile; it no longer waits. Its 56 postings still wait on other items, mostly statement:resume_complete.

### Throughput funnel (daily summary 47105169594, 12:23 UTC, production)

| Stage | Count |
|---|---|
| Qualified opportunities queued (both people) | 6,701 (owner ready 253; member 6,454, autopilot off) |
| Owner postings stuck (needs help) | 400 |
| Applications submitted by ApplyNow (window) | 24 |
| Employer-confirmed (receipts matched) | 13 |
| Submitted → confirmed | 54% |

The binding constraint is the owner's answers (resume_complete alone holds 191+), then Ashby's reCAPTCHA (external).

### Final recommendation: CONDITIONAL GO

**Conditions met since 11:35 UTC:**
- the owner pressed STOP (proven);
- Lovable steps 7 and 9 were published;
- the foundational-fact counts are proven.

**Remaining conditions:**
1. The owner answering "Confirm these once". Its top item is the largest lever.
2. The owner's START when ready.

**Open by design (separate, not blocking):** NEXUS 3 wires the router system-wide and persists shared intelligence. It is behaviour-preserving, and paid use stays off by default.

**Certified (13:50 UTC):** main CI green on every job for the final engine head 8e0ab919 (47114547815) and db66536a (47112012409). NEXUS 3 (a71dc529) merged; Lovable step 10 (11833b4d) published. Final Ascension is closed.
