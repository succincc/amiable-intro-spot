# fc-resilience tracker

Branch `fc/resilience`, made from `origin/fc/relc` (8199d75) with `origin/main`
merged in for `health.mjs` and `health.yml`, which fc/relc did not have.
Production hold: everything below was certified on isolated infrastructure
only. Nothing was dispatched against production.

Design: `docs/RESILIENCE.md`.

## Status per requirement (updated 1 Dec, 05:05 UTC, after the resume)

Legend: **built** (on the branch), **tested-isolated** (unit checks, e2e,
loadtest on the isolated stack), **production-verified** (none yet: nothing
here was run against production), **awaiting-owner**, **blocked**.

### Workstream 5: resilience

| # | Requirement | Acceptance | Status | Evidence |
|---|---|---|---|---|
| 1 | DB-health circuit breaker | open on a failed probe, no database work while open, probes on backoff | built, tested-isolated | `breaker.mjs`, `dbhealth.mjs`; unit "resilience: breaker ..."; e2e outage 15/15 (46568094571) |
| 2 | Breaker wired into the clock and every heavy/production workflow | watch.yml acts on the stage; each production workflow's first step is the gate | built, tested-isolated | watch.yml (breaker clock/wait, allow-list, rerun only after closed, mail only when restored); gate step in apply, sweep, quick, measure, tailor, discover, resolve, natcat, crawl, indexes, nearby, storage, rebuild; unit "watch.yml: the breaker's filter ..." |
| 3 | Health probe on watch.yml's clock (health.yml's own cron never fired) | health.yml started every clock run (~25 min); breaker reads its latest record | built, tested-isolated | watch.yml `health.yml|0|-`; `breaker.mjs latestHealthRecord`; unit "the clock reads health.yml's record ..."; docs/CI-AUDIT.md |
| 4 | Coordinated exponential backoff with jitter; no retry storm | full jitter, seeded per job; caps per run | built, tested-isolated | `signinretry.mjs`; unit: 200 simulated outages, at most 6 of 14 lanes in one second |
| 5 | Production workload budgets; backpressure | per-process requests, rows, in-flight; claim slows/stops on p95/error share | built, tested-isolated | `budget.mjs`, apply.mjs `claimGate`; unit |
| 6 | Query-latency monitoring | p50/p95/slow/5xx per round; health.yml record + 12-record trend | built, tested-isolated | `budget.mjs DbStats`, `dbhealth.mjs record/trend`, health.yml |
| 7 | Disk-I/O-aware scheduling | heavy jobs only while health is green; rows-a-minute budget | built, tested-isolated | `restore.mjs allowed` (heavy held unless up), `breaker.mjs allowList`; unit "heavy readers run only while ..." |
| 8 | Structural development isolation | dev-prod group for branch runs; production secrets only on main except read-only verify; no production workflow cancels | built, tested-isolated | every production workflow; `wfcheck.mjs` fence/groups rules in checks; `budget.mjs readOnlyRefusal`; unit |
| 9 | Accurate failed-round reporting | could not sign in or read = FAILED, never "0 sent, nothing waiting" | built, tested-isolated | apply.mjs, forusers round verdict, mail.yml, summary.yml; unit "a round whose writes could not be persisted ..."; e2e outage (round exit 75/1, "degraded" said) |
| 10 | Mailbox catch-up (owner APPROVED) | idempotent by Gmail message id; cursor advanced only after durable recording; classification stays with MAIL (ingest/classify) | built, tested-isolated | `src/lib/mailcatchup.ts` (pure), `mailcatchup.server.ts`, sync route `catchup` mode, `mailcatchup.mjs` in mail.yml, migration 20261204110000 (additive, feature-detected); vitest `src/lib/mailcatchup.test.ts`. Needs: the migration published (owner) |
| 11 | Interrupted-application reconciliation | never resend uncertain; counts held vs receipts | built, tested-isolated | `reconcile.mjs` (verify.yml); existing interrupted rule; e2e outage: none sent twice, none lost |
| 12 | Staged recovery | one worker + canary → lanes → heavy; widen only after N healthy in a row | built, tested-isolated | `restore.mjs`, `breaker.mjs duringWait`; unit; e2e outage (canary first, in-hand left alone) |
| 13 | Evidence-based thresholds, documented and configurable | variable names + code defaults + evidence | built, tested-isolated | docs/RESILIENCE.md "Thresholds"; `AP_DB_LIMITS` (dblimits.mjs) passed by all 36 production workflows, expanded by forusers; `RESTORE_*`, `AP_DB_SLOW_PROBE_MS` by name. Setting them: awaiting-owner |
| 14 | Temporary heavy-job hold kept | `held_for_db_load` list unchanged | kept | watch.yml identical to main's list |
| 15 | Fix failing unit checks and natcat.yml | checks green; every workflow parses | done | checks 46578600674 (3a14429): all 5 jobs green; no ".github/workflows/natcat.yml" run since 897c85a; `node wfcheck.mjs`: 52 files, 0 problems |

### Workstreams 23 + 25: CI/CD reliability and integration certification

| # | Requirement | Status | Evidence |
|---|---|---|---|
| 16 | Audit every failed/cancelled/timed-out/skipped run 30 Nov – 1 Dec | done | docs/CI-AUDIT.md: 83 runs classified, main vs branch, the 24 emails of 9:49–10:59 PM ET explained one by one |
| 17 | Downloads: cache + sha256 + bounded retry | built, tested-isolated | `fetchpin.mjs`, e2e.yml; unit (618 → retry → verified); e2e 46579531689 used it |
| 18 | Workflow validation step | built, tested | `wfcheck.mjs` in checks (panel job); catches both invalid files of the window |
| 19 | Deterministic test environments | partly | PostgREST pinned by hash; steps needing it wait on it. Open (owner of the test): loadtest claims at 30 workers stops a worker that may hold nothing |
| 20 | Node 22 job so TypeScript unit blocks run and pass | built, tested | checks `applier-node22`, `UNIT_REQUIRE_TS=1`: 897 passed on Node 22 (46577218457, 46578600674) |
| 21 | Less redundant execution | built | checks cancel-in-progress only on branches; production workflows never cancel (wfcheck rule) |
| 22 | Integration-certification script and doc | built, tested | `certify.mjs`, docs/CERTIFY.md; unit; first use: fc/relc 66cb371 NOT certified (no Node 22 run, no e2e/loadtest on that commit) |

### Integration with release E (coordinator, 1 Dec ~05:55 UTC)

Release E reached main (fa04cbe, then 74cb4b1) while this was done. This
branch now carries it: `fc/resilience-rele` 93af13e = 3fed292 + `origin/fc/rele`,
then main merged (30315e1) and fast-forwarded here. Two conflicts (forusers.mjs, unit.mjs), resolved so the two
compose instead of duplicating: preload order quiet → guard (budget.mjs:
fence, read-only, breaker, pacing) → dbuse.mjs (counts, AP_DB_MAX_REQUESTS)
→ session.mjs (one sign-in per round); the round's session is signed in
through signInWithRetry (fence, breaker, retries) and refreshes are refused
from a branch or while the breaker is open. wfcheck caught release E's
measure.yml handing production secrets to branch runs (DESC_CACHE_KEY and the
panel-summary step); fenced to main. The same for main's new holdfail.yml
(c7c8e72: dev-prod for branch runs, secrets to main only, AP_DB_LIMITS). Local: unit 915 passed, tsc, eslint,
wfcheck 0 problems, vitest 41. CI: see the hand-back.

### Extended (after primary)

| # | Requirement | Status |
|---|---|---|
| 24 | Queue watchdog | **reassigned to agent OPS (fc/ops)** by the coordinator. Built and isolated-tested here first (commit fec6479: `queuewatch.mjs`, unit checks, run on res_x via PostgREST 3102), then removed from this branch so the two do not collide; OPS may cherry-pick fec6479 |
| 16 | Maintenance registry | **reassigned to agent OPS**. Built here first (2128ac4: `maintenance.mjs`, `docs/maintenance.json`, docs/MAINTENANCE.md, unit), removed from this branch. Kept here: its finding that the mailbox catch-up ran only on GitHub's timer, fixed by mail.yml on the clock every 2 h (watch.yml) |
| 20 | Backup/DR audit | done (isolated): docs/DR.md. Schema from git 2.3 s; sanitized 25 MB sample dump 0.4 s / restore 1.0 s; 46 tables, 55 policies, 155 functions, grants, rows identical; isolation through PostgREST on the restored copy (300/300 own, 0 others; anonymous 0). Finding: no copy of the rows outside Supabase; free-plan backup terms to confirm (owner) |
| 18 | Portability design doc | done: docs/PORTABILITY.md |

## Older status table (before the resume, kept for its evidence)

## Status per requirement

Legend:

- **I**: implemented on the branch
- **C**: certified on isolated infrastructure (unit checks, e2e, loadtest)
- **U**: unfinished, with the next step

| # | Requirement | State | Where |
|---|---|---|---|
| 1 | Centralized database health circuit breaker | I, C (unit) | `dbhealth.mjs`, `breaker.mjs`. **U**: not yet wired into watch.yml or into each workflow's first step (next steps 1 and 2). |
| 2 | Automatic suspension of database-dependent workloads during outages | I, C (unit; e2e outage) | `forusers.mjs` suspends a round (exit 75) before any job signs in. `apply.mjs` suspends at sign-in and stops claiming. The guard trips per process. `breaker.mjs gate`. **U**: clock-level suspension waits on the watch.yml wiring. |
| 3 | Bounded retries with exponential backoff | I, C (unit) | `signinretry.mjs` (`signInWithRetry`, `retrying`). `apply.mjs` reads go through `retrying`. |
| 4 | Prevention of simultaneous retry storms | I, C (unit) | Full jitter seeded per job: across 200 simulated outages, at most 6 of 14 lanes retried in the same second. Per-run caps. No sign-in while the breaker is open. |
| 5 | Shared database connection budgets | I | Every production workflow: branch runs share one `dev-prod` group (one at a time across all agents); main keeps its groups. Per process: `AP_DB_IN_FLIGHT` 6. |
| 6 | Per-agent and per-worker resource limits | I, C (unit) | `budget.mjs`: requests a minute, rows a minute (disk-I/O proxy), in flight, page pause. Branch fence on production sign-in (guard, signinretry, gate). |
| 7 | Production query performance monitoring | I, C (unit; e2e outage checks the timing line) | Guard records p50/p95, slow, 5xx, timeouts, no answer, rows and in flight, then prints one line per round. `dbhealth.mjs record` and `trend`. **U**: health.yml does not run `dbhealth.mjs record` yet (next step 3). |
| 8 | Automatic backpressure under elevated database load | I, C (unit) | `budget.mjs pressure` and `claimGate`. `apply.mjs` claims more slowly, or stops. fc/scale's `backpressure.mjs` is not on this base, so a minimal version was built here. |
| 9 | Graceful recovery without losing queued applications | I, C (e2e outage, run below) | Queue rows are untouched by a suspended round. The interrupted rule is certified for any outage length. |
| 10 | Reconciliation of interrupted or uncertain submissions | Existing rule, C (e2e outage) | Pressed ones are held as unconfirmed and never resent. Unpressed ones are offered again and sent once. Receipt matching (receiptmatch.ts) runs with the mailbox. **U**: `reconcile.mjs` (a count of held postings against receipts after recovery) is not built. |
| 11 | Gmail reconciliation for messages received during downtime | Verified, U | There is no cursor, so nothing can advance on a failed run (fc/mail certified this in `src/lib/mail-downtime.test.ts`, e929be8). Gap: the 6 h / 30-message window. Fix designed in RESILIENCE.md, not built. This 55-minute outage is covered. |
| 12 | Protection against false successful-round reporting | I, C (unit; e2e outage) | `mail.yml`; every forusers round ends degraded (75) if a write could not be persisted. **U**: summary.yml, quick.yml (not run through forusers) and sweep.yml would need `jq` checks like mail.yml's. |
| 13 | Gradual workload restoration after recovery | I, C (unit; e2e outage checks the breaker's steps and a small canary) | `restore.mjs`, `breaker.mjs`. **U**: wiring into watch.yml. Until then, use the manual runbook below. |
| 14 | Development and certification cannot overwhelm production | I (also: verify and audit share the `prod-audit` group on main and never start beside a production round, 1 Dec 03:35) | `dev-prod` concurrency group for every production workflow run from a branch. Branch fence on production sign-in. `gate` holds development runs until the breaker is closed. |
| + | Disk-I/O pressure (owner, 1 Dec) | I, C (unit) | Rows-a-minute budget and page pause in the guard. Latency as a proxy. A table of what the engine can and cannot see is in RESILIENCE.md. Heavy-reader recommendations are listed for their owners. |

## Test evidence after the resume (1 Dec, 04:47 UTC on)

| Test | Commit | Result |
|---|---|---|
| `node unit.mjs` local, Node 22 | 14d98e7 | all 908 passed |
| `npx tsc --noEmit -p .`, eslint (engine), `node wfcheck.mjs` (52 files), vitest mailcatchup + sync-scripts (35) | 14d98e7 | clean |
| checks.yml 46578600674 | 3a14429 | all 5 jobs green (applier Node 20: 893; applier-node22: 897, every TypeScript block) |
| e2e.yml 46579531689 (sizes 2,5; with_migrations=true; outage=true) | ba468d8 | success: sizes, boards, outage "every check passed" (canary 6 sent, outage round suspended at once, breaker open then canary), no-extension round, assessment lane; PostgREST via fetchpin |
| loadtest.yml 46579961366 (all sizes) | ba468d8 | success |
| checks.yml 46581757150, e2e.yml 46581760476 (final) | 14d98e7 | see the hand-back |
| queuewatch.mjs on res_x via PostgREST 3102 | working tree | every class as seeded |
| restore test res_x → res_restore | working tree | identical; isolation verified (docs/DR.md) |

## Test evidence (before the resume)

| Test | Result |
|---|---|
| `node unit.mjs` (local, Node 22) | all 887 passed, 18 of them in the resilience block |
| checks.yml on GitHub, run 46566529006 (1cd462f), Node 20 | one failure, `provenance: ... the panel copy could not be read here`. The same failure is on fc/relc's own checks (run 46564085529, 8199d75), so it is not from this branch. |
| e2e.yml on GitHub, run 46566513007 (1cd462f; sizes 2, outage true) | The ordinary round of 2 people, with every job under the new guard: passed. Board postings: passed. The outage scenario passed 14 of 15 checks. It was cut mid-round, and that round ended exit 1 with "suspended" and "round degraded" said. The round during the outage ended exit 75 at once, with 3 sign-in tries (no storm) and 0 sent. The probe said down (3 requests), then up. The breaker went open, then canary. In-hand postings were left alone by the canary. After 91 minutes, 5 unpressed in-hand postings were each sent exactly once. Nothing was sent twice and none were lost (15 received, 9 applied, 6 sent and unconfirmed). The recovery rounds were green. The one failure was the test's own canary limit, which counted 2 for the whole round when MAX_JOBS is per person (6 sent = 2 × 3 people). That is fixed in c040be1. The run was cancelled after the outage step to read its log. Pressed-and-in-hand happened 0 times in this cut; that case stays certified by the existing killed-mid-submit scenario. |
| e2e.yml on GitHub, run 46568094571 (c040be1; outage only) | **every check passed (15 of 15)**: cut mid-round (round exit 1, suspended and degraded said); outage round exit 75 at once, 3 sign-in tries, 0 sent; probe down (3 requests), then up; breaker open, then canary; canary 6 sent (2 per person) and in-hand left alone; 2 unpressed in-hand postings sent once after 91 min; 15 received, none twice, none lost (12 applied, 3 sent and unconfirmed); recovery rounds green. Cancelled after this step to read the log. |
| loadtest.yml on GitHub, run 46566517419 (sizes 2,5) | success |
| checks.yml on GitHub, run 46566529006 | window, fixtures and panel: success. applier: only the provenance check above failed, which is pre-existing. |
| Every changed workflow | parsed as YAML: e2e, mail, and the 43 given the dev-prod group |

## Next steps, in order (as written at the checkpoint)

**Status after the resume:** steps 1 to 4 are done (897c85a: watch.yml
breaker, gate steps, health.yml record, false-success checks). Step 5
(tick.ts) is not done: tick.ts is outside this brief. The manual runbook
below is superseded by the breaker on the clock once this branch is merged.

1. **watch.yml.**
   - Add input `breaker`, and a run-name that keeps `backfill` and `tick`.
   - At the start, after the one-clock check:
     `node breaker.mjs clock`, then `source $RUNNER_TEMP/breaker.env`.
   - In the job loop, skip a workflow that is not in `$BREAKER_ALLOW`, skip
     `$BREAKER_SKIP`, and rerun a failed run only if it was created after
     `$BREAKER_RERUN_AFTER`.
   - Call the panel only when `$BREAKER_MAIL` = 1.
   - In the keep-time step: `STARTED=... KEEP_S=1500 node breaker.mjs wait`,
     then hand on with `-f inputs[breaker]=$BREAKER_STATE`.
   - Certify with a clock simulation (clocksim.mjs) before merging.
2. **Each production workflow's first step:**
   `node breaker.mjs gate <file>.yml` with `SUPABASE_URL`,
   `SUPABASE_ANON_KEY`, `GH_TOKEN` and `MAX_JOBS`/`FRESH_ONLY` for apply.
   Exit 75 means suspended or held.
3. **health.yml:** add a step `node dbhealth.mjs record`.
4. **summary.yml, quick.yml, sweep.yml:** a `jq` success check like mail.yml's.
5. **tick.ts:** a 3 s database ping first, answering 503 `suspended`. Then the
   Gmail last-good window (RESILIENCE.md). Both need a publish.

## Manual staged-restoration runbook (until step 1 is merged)

Every step is the coordinator's, in a granted slot, from main. For each
stage, wait for the previous run to finish green before going on.

1. **Probe.** `gh workflow run health.yml`. The verdict line must read
   "database answers through it yes; sign-in ok; database read ok".
2. **Canary.** `gh workflow run apply.yml -f as_scheduled=true -f max_jobs=5`.
   The run must be green, and the log must show
   `database this round: ...` with 5xx 0, and no `round degraded` line.
3. **Lanes.** Restart the watch chain:
   `gh api -X POST repos/succincc/amiable-intro-spot/actions/workflows/watch.yml/dispatches -f ref=main -f "inputs[link]=true"`.
   Before that, hold the heavy readers by disabling these workflows for one
   round:
   `gh api -X PUT repos/succincc/amiable-intro-spot/actions/workflows/<f>/disable`
   for sweep, natcat, resolve and measure. Disabling is an owner decision.
   An alternative is to let the clock run them when due.
4. **Heavy readers.** Once one timed apply round is green, enable sweep,
   then measure, then resolve, then natcat, one per round.
5. **Uncertain postings.** Postings left `applying` from the outage are set
   out by the interrupted rule 90 minutes after they were last touched. They
   are never resent. The mailbox reading after recovery matches receipts.

## After the checkpoint (03:50 UTC)

Main's temporary hold (9ff56e8, the `held_for_db_load` list in watch.yml) is
merged and kept as it is. Breaker step 1 must keep that list: a held
workflow stays held whatever the stage.

The load findings, the top five readers with a fix each, and the proposed
indexes (text only) are in RESILIENCE.md, "Database load". These are
buildable next, in this order:

1. The apply lane's standing lines in the leading lane only.
2. Counts by HEAD in unsent, stuck, platforms and outcomes.
3. The measure place cache.
4. One shared read in natcat.
5. Next steps 1 to 5 above.

## Lovable's measured diagnostics (relayed at 03:37 UTC) and the owner's list

| What Lovable measured | Source in the code |
|---|---|
| 118.6 MiB of temp files | sorts and joins over `full_description` |
| 241 sign-ins in 36 min | every lane × script × person signs in afresh |
| 1,621 single-row fit-rank PATCHes (3.12 MiB of WAL) | fitwrite after the ranking migration left `fit_rank` null on every queued posting |
| Costliest queries | description reads in fitwrite (14.56 s over 12 calls), measure (9.26 s over 10) and cohorts (6.91 s over 7) |

**Verified in the code.**

- `fitwrite.mjs:32` already skips a value that moved less than 0.005, so
  later runs write only changed values.
- The writes are still one PATCH per row (`fitwrite.mjs:74`).
- Every run reads `description:full_description` for every queued posting
  (`fitwrite.mjs:60`), and measure and cohorts do the same again.

Nothing in the list below was built at the checkpoint. Each item is designed
with an exact plan, for the overnight session, on isolated infrastructure
first. The one exception is the last item.

| Owner's item | State | Exact plan |
|---|---|---|
| Batched changed-value updates | designed | **Without a migration:** one `POST jobs?on_conflict=id` upsert of `[{id, fit_rank}]` changed values in chunks of 200, filtered client-side to queued and unpressed. Caution: an upsert must not create rows or touch pressed postings. If that cannot be guaranteed, use the held-file option. **Held file:** `rpc set_fit_ranks(p jsonb)`, SECURITY DEFINER, with `set search_path`, `app_uid()`, `is_active_member()`, `update ... where status='queued' and submitted_at is null`, and revoked from public and anon. Benchmark WAL bytes before and after on the isolated rebuild (`pg_current_wal_lsn` diff). |
| Shared description caching and content-hash change detection | designed | A sealed Actions cache entry per person, `desc-<hash>`, holding `{id: sha256(description)}`, as quick.yml keeps its state. fitwrite, measure and cohorts first read `id, updated_at` only, then fetch `full_description` only for ids whose `updated_at` moved or that the cache lacks. One shared module (`descache.mjs`) so all three reuse one read per round. |
| Incremental ranking and reuse of unchanged derived results | designed | fitwrite ranks only postings whose description hash, score or profile hash changed since the cached run, and reuses the cached fit for the rest. Ranking accuracy per candidate is unchanged: the inputs are identical, only unchanged inputs are skipped. |
| Indexed and selective queries; minimal payloads | designed | The indexes in RESILIENCE.md (text only). `select=` only the printed columns. Counts by HEAD with `count=exact`. Never `description` where it is not used. |
| Reduced temp files | designed | Comes from the description cache, because the sorts over `full_description` (computed over posting_texts) stop. Measure with `EXPLAIN (ANALYZE, BUFFERS)` and `temp_blks_written` on the isolated rebuild, before and after. |
| Secure session reuse within a worker | designed | forusers signs in once and passes the owner's access token to its children in memory only (an env var of the child process, never written or printed, through quiet.mjs `secret()`). Refresh in each child as `apply.mjs token()` does. Each lane then makes 1 sign-in instead of 1 per script per person. People's rounds already act through `x-act-as` under the owner's session, so isolation and RLS are unchanged. |
| Incremental analytics; request deduplication | designed | verify-class reports read once per round into a shared in-process map, keyed by path, shared by unsent, stuck, platforms and outcomes. The guard (budget.mjs) can dedupe identical GETs within 5 s per process. |
| Disk-I/O-aware scheduling; adaptive backpressure | **done in part** | The rows-a-minute budget, the pause per page, the in-flight cap and claim backpressure are on this branch (budget.mjs, unit checks). Audits never run beside a production round (prod-audit). Not done: heavy readers spreading across the day by measured p95 (breaker stage `heavy` only gates them after recovery). |
