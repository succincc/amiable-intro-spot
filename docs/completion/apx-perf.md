# apx-perf: maximum computational performance (Operation Apex, 1 Dec 2026)

Branch `apx/perf` from main 8c1c978. Status words: built / tested-isolated /
on main / published / proven in production. Nothing here is on main or in
production yet. SYNTHETIC means made-up people on a throwaway stack.

## Requirements

| # | Requirement | Acceptance | Status | Evidence |
|---|---|---|---|---|
| 1b | Empty lanes cost ~2 requests and no browser install | A lane where nobody has anything claimable ends before Playwright; never skips a lane the applier would claim in | built, tested-isolated (local stack); CI run pending | `peek.mjs`; apply.yml step "Anything claimable in this lane" gates Restore/Install Playwright, unit checks, browser start, resume reader, employer prep, Apply; `PEEK_LANES=0` switches it off. Local SYNTHETIC (2 people, `loadtest/e2e/peekbench.mjs`): 10 empty lanes, peek 8 requests / 0-2 KB / 0.6 s per lane against the applier's start-up 150 requests / 14-48 KB / 5.3-7.7 s per lane; 0 mismatches (applier claimed 0 on every lane the peek called empty); the lanes with claimable work (workday shard 2, both greenhouse shards) and the leader all ran. CI: e2e 46701573853 (step "SYNTHETIC empty-lane peek against the applier") |
| 1a | measure.yml heavy reads | Profile, cut, before/after | measured (production logs, read-only); not cut | Public logs of measure runs 46694130199, 46685424453, 46674859288 (2 people): per run ~13.5 MB answered: block.mjs 4.6-5.0 MB (15.5k rows: every posting, every run), measure.mjs 2.4 MB (towns read, 15.5k rows), fitwrite 2.3 MB (11k rows), catsummary 0.8 MB. The 22.9 MB process was not in today's runs. Continuation below |
| 1c | Other top consumers | From "database use" lines | measured | Lanes: 78-238 requests and 4-6 MB each (brief); the applier's start-up repeats per-person housekeeping (left-in-hand, SmartRecruiters rule, hand-off systems, stale removal) in every one of 14 lanes; with the peek only lanes with work repeat it |
| 2 | Synthetic scale 30/100 (browser), 500/1,000 (DB paths) | claims/s, p95, errors, labelled SYNTHETIC | dispatched | e2e 46699116967 (main code: sizes 30,100, bench 30,100); e2e 46701573853 (this branch: bench `scale:2,10,30,100,500,1000`, scenario fair-share at 10). Earlier SYNTHETIC result on record (fc-scale.md, run 46552691400): claims 574-925 a second, p95 9-11 ms, 0 sent twice, 0 over cap at 30-1,000 |
| 3 | AI allowance and fairness | Per-person fairness; allowance never shared improperly | audited (code) | see audit table |
| E1 | Daily cap optional (owner amendment; supersedes "300 for everyone") | NULL = no personal limit; new rows NULL; 50 -> NULL; other values (owner's 300 included) kept; begin_submit: numeric cap as before, NULL no limit, runaway circuit for everyone; duplicate protection and STOP untouched | built, tested-isolated | migration `20261206140000_daily_cap_optional.sql`; `loadtest/dailycap.sh` PASS locally (source differs from 20261130170000's in the cap logic only; rows c1 50->null, null kept, 2 kept, 300 kept; twice: same; presses: cap 2 with 2 pressed -> cap, NULL with 5 -> go, 120 in the last hour -> cap, already pressed -> pressed); apply.mjs L538 and L17080 only (`daily_cap == null ? Infinity`; agent ATS owns the file); fairshare.mjs `DEFAULT_CAP = Infinity` (bounded by the round's allotment); unit 1182/1182 |
| E2 | Owner-only gates audited | administrative vs capability | audited; catalogue equalisation not built | table below |
| E4 | Benchmarks at 300 / 1,000 / 5,000 / 10,000 applications a person a day | saturation per level | not run (time) | continuation: bench.mjs scale with POSTINGS raised per person; the browser path is bounded by 25-131 s an application a lane (production) and 20 concurrent jobs: ~20 x 3600/25 = 2,880 an hour at the best measured speed, all people together; no measurement of 5,000-10,000 exists |
| E3 | Equal-capability benchmark 2-1,000 | per size: limit vs throughput, p95, errors, min/max per person | dispatched | e2e 46701573853 (`scale:2,10,30,100,500,1000`) |

## Owner-gate audit (E2)

| Gate | Where | Kind | Verdict |
|---|---|---|---|
| Members list, approve/remove | src/lib/members.functions.ts, memberremoval.ts | administrative | keep |
| Provisioning | src/lib/provision.functions.ts | administrative | keep |
| Ops watch (database size, maintenance) | src/lib/opswatch.functions.ts | infrastructure | keep |
| Runner names a person (x-act-as) | src/lib/scope.server.ts ownerId | infrastructure (engine identity), not a capability | keep; every person's own rows only |
| Shared catalogue view (counts, candidate list) | src/lib/companies.functions.ts L57-75, L148; companylist.ts shapeSummary | capability (non-personal public data) | EQUALISE, not built: let `isOwner` become "owner or active member" for the catalogue read only, read `company_candidates`/`v_candidate_stats` through the admin client gated by `is_active_member()` (members' RLS does not reach them), and have catsummary.mjs keep `catalogue` in every person's summary; tests in companies tests |
| Daily cap | search_config default, begin_submit, apply.mjs, fairshare.mjs, panel hook | capability | equalised (E1): the same optional limit for everyone; panel hook needs the Lovable prompt below |
| Review band sent unasked | apply.mjs 17164 (`!AP_ACT_AS`) | the owner's preference about the owner's own search | keep as is (another person's preference is never changed); offering it as a per-person setting is a panel change |
| Fall-back reader trial | apply.mjs 16647 | hand-started trial, owner's round unless "everyone" | keep (a trial switch, not a capability of timed rounds) |
| Saved answers / answer cache | answers.mjs 436, apply.mjs 9528 | per person (keyed by AP_ACT_AS) | equal; no cross-person reuse |
| Free model allowance | repository keys shared by everyone; no owner priority in code | shared pool, first come within a lane (6 people in parallel) | equal access; NOT divided per person: one person's long round can spend the pool for others in that window. Continuation: a per-person share of the day's pool (modeluse counters per AP_ACT_AS) |
| Fair share of runner slots | fairshare.mjs (FORUSERS_FAIR, off) | least served first, by actionable workload and own cap | equal (no owner priority; owner counted like anybody) |
| natcat county priority | natcat.mjs 372-382 | catalogue allocation by the owner's decision (1 Dec); members' own counties already count as "priority" through `demand` | keep; matches "each person's own counties" |

## Measured consumers and continuation (1a)

- block.mjs (4.6-5.0 MB a run, 2 people): reads every posting each measure run to apply a fixed block list that changes only with blocked.mjs. Cut: run it when blocked.mjs changes and once a day (actions/cache key on `hashFiles('blocked.mjs')` + date), the applier already refuses blocked employers at the claim. Expected ~5 MB a run -> ~5 MB a day.
- measure.mjs towns (2.4 MB, 15.5k rows): keyset read of `company,location` for placed postings each run; cut by keeping the towns map in the actions cache keyed by max(id), reading only newer rows.
- fitwrite (2.3 MB, 11k rows): read of all scored rows; incremental by `updated_at` watermark.

## Limits vs budgets

| Kind | What | Where | State |
|---|---|---|---|
| User-facing limit (optional) | search_config.daily_cap: NULL = no personal limit, 1-1000 = the person's own limit | begin_submit, apply.mjs dailyCap, fairshare capOf | built (migration not applied anywhere but the isolated stack) |
| Runaway circuit (always) | 120 presses a person in the last hour refuses | begin_submit | built; a fixed engine bound (a round does at most ~14 lanes x 60/25 s an hour); a dynamic bound from trailing capacity is NOT built |
| Per-employer pacing (always) | PER_EMPLOYER_DAILY, one application per employer at a time, resting portals | apply.mjs (unchanged) | on main |
| Health budgets (always) | breaker, claimGate, AP_DB_MAX_REQUESTS | budget.mjs, dbuse.mjs (unchanged) | on main |
| Round allotment by workload | fairshare.mjs allot (FORUSERS_FAIR) | forusers.mjs | built, off (switch unset) |
| Empty-lane peek | peek.mjs | apply.yml | built; on by default once merged; `PEEK_LANES=0` turns it off |

Owner's own cap: left at 300 (never changed without an instruction for that row). One step to unrestricted: Settings, daily cap, clear it (or `update public.search_config set daily_cap = null where user_id = <owner>` by the owner).

## Lovable prompt (panel hook)

> In src/hooks/use-mission-control.ts, line ~270, the daily cap fallback `?? 50`: a null daily_cap now means no personal limit. Show the cap setting as two choices: "Unlimited (recommended)" (saves daily_cap = null) and "Set a daily limit" (a number from 1 to 1000, saved as daily_cap). Where the cap is shown and it is null, show "Unlimited" instead of a number (remove the `?? 50` fallback). Under the setting, the copy: "Unlimited means no personal limit. How many applications go out each day still depends on how many relevant openings there are, the accuracy checks every application passes, and a fair share of the engine among everyone." Change nothing else.

## Production slot (read-only, if wanted)

None essential. To confirm the peek in production after release: read the next timed round's apply run logs (no dispatch): count lanes ending at "nothing claimable" and compare their claims with the previous rounds.
