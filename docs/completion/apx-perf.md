# apx-perf: maximum computational performance (Operation Apex, 1 Dec 2026)

Branch `apx/perf` from main 8c1c978. Status words: built / tested-isolated /
on main / published / proven in production. Nothing here is on main or in
production. SYNTHETIC means made-up people on a throwaway stack: never
production.

## Requirements

| # | Requirement | Acceptance | Status | Evidence |
|---|---|---|---|---|
| 1b | Empty lanes: a few requests, no browser install | A lane where nobody has anything claimable ends before Playwright; never skips a lane the applier would claim in | built, tested-isolated (local + GitHub) | `peek.mjs`; apply.yml step "Anything claimable in this lane" gates the Playwright restore/install, unit checks, browser start, resume reader, employer prep and Apply. Each person writes "expect N" + a verdict; skipped only when every expected person says "none". Off with `PEEK_LANES=0`. SYNTHETIC e2e 46701573853 (3 people): 10 empty lanes, peek 12 requests / 0-3 KB / 1.2 s each against the applier's start-up 225 requests / 21-72 KB / 5.6-7.1 s each (19x fewer requests, plus the 1-2 min browser install); 0 mismatches; the lanes with work and the leader ran. Local rerun after the review fixes (2 people): 8 vs 150 requests, 0 mismatches |
| 1a | measure.yml heavy reads | Profile, cut, before/after | block.mjs cut built; others measured | Production logs (measure runs 46694130199, 46685424453, 46674859288; 2 people): ~13.5 MB a run: block.mjs 4.6-5.0 MB (15.5k rows), measure.mjs towns 2.4 MB, fitwrite 2.3 MB, catsummary 0.8 MB. block.mjs now reads the full record once a day per blocked.mjs version (measure.yml marker, set only by a writing run) and otherwise only postings found or changed in the last 48 h (`BLOCK_SINCE_HOURS`). Expected ~5 MB a run less; not measured in production. The applier still refuses a blocked employer at the claim. Not cut: towns, fitwrite |
| 1c | Other top consumers | From "database use" lines | measured | Lanes: 78-238 requests, 4-6 MB each (brief). The applier's start-up repeats per-person housekeeping in each of 14 lanes; with the peek only lanes with work repeat it |
| 2 | Synthetic scale | claims/s, p95, errors | done (DB paths); browser sizes pending | e2e 46701573853 `scale:2,10,30,100,500,1000` (table below); e2e 46699116967 (sizes 30, 100, main code): in progress at hand-back |
| 3 | AI allowance and fairness | fair share per person; no first-come starvation | built, off (`MODEL_PACE`) | Daily pool: already an equal share per person (provision.mjs fairShare/withinShare). Minute: `modelpace.mjs` holds each person's process to perMinute / people side by side (AP_SIDE_BY_SIDE from forusers.mjs), the slot reserved before the wait so a process's own workers queue too; delayed, never dropped; own keys and the local model never paced. Unit checks; not coordinated across lanes |
| E1 | Daily cap optional (owner amendment) | NULL = no personal limit; new rows NULL; 50 -> NULL; other values kept (owner's 300); numeric cap unchanged; runaway circuit for everyone; duplicate protection and STOP untouched | built, tested-isolated | migration `20261206140000_daily_cap_optional.sql`; `loadtest/dailycap.sh` PASS locally (source differs in the cap logic only; rows 50->null, null, 2, 300 kept; twice: same; presses: cap 2 -> cap, NULL with 5 -> go, 600 in the last hour -> cap, already pressed -> pressed). claim_next_job already treats NULL as no limit (`done >= NULL` is not true): not recreated. apply.mjs L538/L17080 (agent ATS's file), submitgate fallbackVerdict (Infinity is never "cap"), fastlane.mjs, fairshare `DEFAULT_CAP = Infinity`. e2e 46706464758 on a3b4e5c (with_migrations, so this migration's begin_submit was in use): stop-at-submit PASS (pressed after STOP 0), start-stop PASS (sent to stopped people after STOP 0), cap-at-submit PASS (sent after cap lowered 0, sent twice 0), ai-quota PASS, fair-share PASS; peekbench again 0 mismatches |
| E2 | Owner-only gates audited, capability gates equalised | table | done | table below |
| E2a | Shared catalogue for every active member | member sees the catalogue; never another person's private rows | built, tested-isolated (vitest) | `src/lib/catalogueread.server.ts` (+ test). companies.functions.ts: getCompanySummary and listFailedEmployers for the owner and every active member; a member reads through the service client pinned to the keeper (app_owner): only `catalogue:body->catalogue` of the keeper's summary and the keeper's company_candidates rows. catsummary.mjs: the owner's round hands the catalogue (counts only) to every member's row (measure.yml `CATALOGUE_FILE`). Not active: nothing |
| E4 | 300 / 1,000 / 5,000 / 10,000 applications a person a day | saturation, bottleneck per level | DB path measured (SYNTHETIC); browser path from production timings | `loadtest/e2e/capbench.mjs`, table below |

## Synthetic benchmarks

### Many people, the database claim path (e2e 46701573853, `scale`, 6 workers, local Postgres 16 on a 4-CPU runner)

| People | Claims/s | p50 ms | p95 ms | Taken twice | Over cap | Fair-share Jain (fair / fixed order) | Least served (fair / fixed) | DB MB |
|---|---|---|---|---|---|---|---|---|
| 2 | 70.6 | 2.6 | 2.8 | 0 | 0 | 1 / 1 | 24 / 24 | 13 |
| 10 | 418.6 | 4.6 | 16.3 | 0 | 0 | 0.708 / 0.708 | 10 / 10 | 18 |
| 30 | 743.6 | 4.6 | 9.2 | 0 | 0 | 0.653 / 0.625 | 10 / 6 | 30 |
| 100 | 1,034.8 | 4.5 | 7.3 | 0 | 0 | 0.704 / 0.483 | 10 / 6 | 72 |
| 500 | 1,180.1 | 4.6 | 7.1 | 0 | 0 | 0.872 / 0.436 | 10 / 6 | 294 |
| 1,000 | 1,175.8 | 4.8 | 7.4 | 0 | 0 | 0.916 / 0.433 | 10 / 6 | 570 |

Errors 0 at every size; 0 rows of another person seen; each employer read once. Fair-share scenario (10 people, a round allowing 3 each): applied 3 each (one at its own cap of 2), still queued 7-8 each: no starvation.

### One person's day, no personal limit (local isolated stack, `capbench.mjs`, 6 workers, PostgREST)

| Applications a day | An hour | Sent | Errors | Refused | Apps/s | Claim p50 / p95 ms | Press p95 ms | DB MB |
|---|---|---|---|---|---|---|---|---|
| 300 | 13 | 300 | 0 | 0 | 68.9 | 19.5 / 37.3 | 43.4 | 15 |
| 1,000 | 42 | 1,000 | 0 | 0 | 86.0 | 21.7 / 36.7 | 40.1 | 26 |
| 5,000 | 209 | 5,000 | 0 | 0 | 60.9 | 39.7 / 56.9 | 59.9 | 58 |
| 10,000 | 417 | 10,000 | 0 | 0 | 47.1 | 54.6 / 72.5 | 77.9 | 98 |

Burst of 700 inside one hour: 600 sent, 100 refused "cap" by the runaway circuit, 0 errors.

Where it saturates, level by level:
- **Database path.** It does not saturate at any level here. 10,000 a day needs 0.12 a second, and the path measured 47 a second, about 400x more.
- **Cost growing with the person's own rows.** claim_next_job counts today's rows and sorts the queue on every claim, so claim p50 grows from 19 to 55 ms between 300 and 10,000. This is the first database cost that grows with volume. It is still far from a limit.
- **The browser is the bottleneck at every level.** Production timing is 25-131 s an application in a lane (scale.mjs on record), so one lane does at most 28-144 an hour. GitHub allows 20 jobs at once on a public repository, so at best about 2,880 an hour for everybody together. Not measured here: the e2e browser sizes run (46699116967) is still in progress.
- **300 a day per person** fits one lane's best-case hour twice over.
- **1,000 a day per person** needs about 42 an hour, a third of one lane at the best measured speed.
- **5,000-10,000 a day per person** needs 209-417 an hour: 2-15 lanes busy the whole day for one person. With 30 people that is beyond 20 concurrent jobs. Not measured end to end, and not extrapolated further.
- **Free AI allowance.**
  - Documented free limits: Gemini 250 a day, Groq 1,000, OpenRouter 50.
  - Production measured 12.9 model questions per Workday application (improve.mjs).
  - So the shared pool answers roughly 100 model-needing applications a day in total, which is far below any of these levels. The in-house-first answers are what make volume possible.
- **What scaling would need, zero cost first.** More in-house answers (fewer model questions), the peek (no runner spent on empty lanes), then self-hosted runners (I27) to go past 20 concurrent jobs.

## Limits vs budgets

| Kind | What | Where | State |
|---|---|---|---|
| User-facing limit (optional) | daily_cap NULL = no personal limit; 1-1000 = the person's own | begin_submit, claim_next_job, apply.mjs, submitgate fallback, fastlane, fairshare | built; migration applied only on the isolated stack |
| Runaway circuit (always) | 600 presses a person in the last hour refuses | begin_submit | built; fixed (above 10,000 a day); a dynamic bound from trailing capacity is not built |
| Per-employer pacing (always) | PER_EMPLOYER_DAILY, one application per employer at a time, resting portals | apply.mjs | on main, unchanged |
| Health budgets (always) | breaker, claimGate, AP_DB_MAX_REQUESTS | budget.mjs, dbuse.mjs | on main, unchanged |
| Round allotment by workload | fairshare allot (FORUSERS_FAIR) | forusers.mjs | built, off |
| Model minute fairness | modelpace.mjs | answers.mjs | built, off (`MODEL_PACE=1`) |
| Empty-lane peek | peek.mjs | apply.yml | built, on once merged (`PEEK_LANES=0` off) |
| Blocks' light read | block.mjs `BLOCK_SINCE_HOURS` | measure.yml marker | built, on once merged |

Owner's own cap: left at 300. One step to unrestricted: clear it in the cap setting once the panel change below is published (or `update public.search_config set daily_cap = null where user_id = <owner>`).

**Order of release:** publish the Lovable panel change before applying migration 20261206140000. The current panel refuses to save search settings while daily_cap is NULL ("daily cap must be between 1 and 1000", search-essentials.tsx:226).

## Owner-gate audit (E2)

| Gate | Where | Kind | Verdict |
|---|---|---|---|
| Members list, approve/remove | members.functions.ts, memberremoval.ts | administrative | keep |
| Provisioning | provision.functions.ts | administrative | keep |
| Ops watch (database size, maintenance) | opswatch.functions.ts | infrastructure | keep |
| Runner names a person (x-act-as) | scope.server.ts ownerId | infrastructure (engine identity) | keep; each person's own rows only |
| Shared catalogue (counts, candidate list) | companies.functions.ts, companylist.ts, catsummary.mjs | capability (non-personal) | equalised (E2a) |
| Daily cap | search_config, begin_submit, engine, panel | capability | equalised (E1) |
| Review band sent unasked | apply.mjs 17164 (`!AP_ACT_AS`) | the owner's preference about the owner's own search | kept (another person's preference is never changed); a per-person setting would be a panel change |
| Fall-back reader trial | apply.mjs 16647 | hand-started trial switch | keep |
| Saved answers / answer cache | answers.mjs, apply.mjs pickKey | per person (AP_ACT_AS) | equal; no cross-person reuse |
| Free model allowance | provision.mjs share; modelpace.mjs | equal daily share per person; minute share built (off) | equal, no owner priority |
| Fair share of runner slots | fairshare.mjs (off) | least served first, own cap, no privilege | equal |
| natcat county priority | natcat.mjs 372-382 | catalogue allocation (owner's decision); members' own counties count through `demand` | keep |

## Lovable prompt

> In src/components/mission-control/search-essentials.tsx (around line 226), src/hooks/use-mission-control.ts (around line 270, and parseDailyCap) and src/components/mission-control/dashboard-diagnostics.tsx (around line 391): daily_cap NULL now means "no personal limit". (1) Show the cap setting as two choices: "Unlimited (recommended)" (saves daily_cap = null) and "Set a daily limit" (a number from 1 to 1000, saved as daily_cap). (2) Saving search settings with no cap set must succeed and write null; do not throw "daily cap must be between 1 and 1000" when the cap is empty or null; only a typed number outside 1-1000 is an error. (3) Remove the `?? 50` fallbacks; where the cap is null, show "Unlimited" instead of a number. (4) Under the setting, the copy: "Unlimited means no personal limit. How many applications go out each day still depends on how many relevant openings there are, the accuracy checks every application passes, and a fair share of the engine among everyone." Change nothing else.

## Continuation

- measure.mjs towns: a lazy read was tried and dropped: production person 2 has ~3,687 waiting postings with no distance every run (logs above), so the towns map is always needed. The real cost is those 3,687 unplaced postings re-read and re-tried each run; placing or parking them (the placing workstream) is what would cut it. A cache of the map keyed by max(id) remains possible.
- fitwrite: make it incremental with an `updated_at` watermark.
- Runaway circuit: dynamic, from trailing capacity (it is fixed at 600 an hour today).
- Model pacing across lanes: one shared minute counter for the shared keys, needing a database row or a shared cache.
- Gate-level lanes: lanes.mjs could use the peek's rule, so empty lanes never take a runner at all.
- claim_next_job per-claim cost: an index or partial index for today's count and the queue order, if volumes approach 5,000+ a day per person.
