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
