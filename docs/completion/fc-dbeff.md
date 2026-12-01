# fc/dbeff: database efficiency (Workstream 4) and the Companies panel (Workstream 22)

Isolated infrastructure only. Nothing here was run against production.
Status words: **built**, **tested-isolated**, **production-verified**
(nothing is yet), **blocked**, **awaiting-owner**.

## The benchmark (item 1)

`loadtest/dbe/` on a private Postgres 16 cluster (pg_stat_statements
preloaded, port 5491), PostgREST 12.2.3 on 3101, a counting gate in front
(`gate.mjs`: requests by method and table, rows, bytes, password sign-ins,
refreshes), no request leaving the machine (`offline.mjs`), one fixed clock
for both runs (`DBE_NOW`), autovacuum off on the two tables during the run.

- Data (`seed.sql`, deterministic): production structure (cmp_tpl2 + every
  migration from 20261129110000), two synthetic people, **6,500 queued**
  (owner 4,300, member 2,200; a quarter of the member's share the owner's
  catalogue text), plus new/review/needs_help/skipped/applied rows: 15,910
  postings, 15,360 catalogue texts averaging 5.2 KB (34 MB TOASTed).
- Scenario (`bench.mjs`): fitwrite first fill; `churn.sql` (240 newly
  queued, 40 texts changed, 120 sent, 300 a day older); fitwrite; measure;
  measure again; cohorts; fitwrite again. Each step through `forusers.mjs`
  exactly as the workflows run it.
- Measured per step: API requests, rows and bytes answered, sign-ins
  (gate); statement time, buffers, temp blocks and WAL of top-level
  statements (pg_stat_statements); temp files and bytes (pg_stat_database);
  cluster WAL (pg_current_wal_lsn).
- Equivalence: after every step the whole `jobs` table (id, status,
  fit_rank, skip_reason, distance, lat/lon, location, remote, score) is
  hashed. **Before and after are identical at every step**
  (ffb37a1b, aecb4e24, 74eeddf2 ×4), and every line both versions print is
  identical; the after version only adds lines.

Run: `node loadtest/dbe/bench.mjs <label> [--migrate]`
(`DBE_ENGINE=<checkout>` for the before engine; `DBE_PANEL=1` for the
Companies panel).

## Before and after (same workload, same clock; 2 people)

"Rows" counts every row answered, including the after version's text stamps
(one short row per queued posting), which is why it rises while bytes fall.

| Step | Run | Requests | Rows | MiB answered | Statement ms | Temp files / MiB | WAL MiB (cluster) | WAL MiB (statements) | Sign-ins |
|---|---|---|---|---|---|---|---|---|---|
| 0: fitwrite (first fill: no fit stored) | before | 6,519 | 13,014 | 41.87 | 4,956 | 3 / 5.13 | 6.38 | 5.96 | 3 |
| | after | 222 | 19,644 | 35.75 | 1,137 | 0 / 0 | 6.64 | 6.55 | 1 |
| 2: fitwrite (after a few hours' changes) | before | 313 | 6,928 | 35.82 | 1,305 | 0 / 0 | 2.39 | 2.35 | 3 |
| | after | 36 | 13,541 | 4.24 | 194 | 0 / 0 | 3.21 | 3.17 | 1 |
| 3: measure (first) | before | 1,040 | 18,170 | 9.77 | 981 | 0 / 0 | 7.72 | 7.62 | 3 |
| | after | 1,051 | 19,724 | 9.38 | 1,110 | 0 / 0 | 8.05 | 7.93 | 1 |
| 4: measure (again, nothing changed) | before | 32 | 16,152 | 6.64 | 227 | 0 / 0 | 0 | 0 | 3 |
| | after | 34 | 16,877 | 3.06 | 169 | 0 / 0 | 0 | 0 | 1 |
| 5: cohorts | before | 29 | 7,975 | 35.21 | 981 | 3 / 5.18 | 0.01 | 0 | 3 |
| | after | 45 | 15,353 | 6.79 | 297 | 0 / 0 | 0.04 | 0.02 | 1 |
| 6: fitwrite (again, nothing changed) | before | 19 | 6,592 | 35.27 | 961 | 0 / 0 | 0 | 0 | 3 |
| | after | 27 | 13,170 | 2.80 | 137 | 0 / 0 | 0 | 0 | 1 |

In words, per round of the three scripts for two people:
- fitwrite after a change: **requests -88%, bytes -88%, statement time -85%**;
  first fill: requests -97%, statement time -77%; no temp files.
- cohorts: bytes -81%, statement time -70%, no temp files (5.2 MiB before).
- measure: a first run reads every remote posting's text once (as before);
  later runs read none (bytes -54%).
- sign-ins: 3 → 1 per script round (1 + people → 1); at 30 people and
  about 15 scripts a round that is 1 instead of about 31 per script.
- **WAL**: unchanged where nothing is written; first fill +3%; a later
  incremental write **+34% on the benchmark** (3.2 vs 2.4 MiB for 294
  rows). See "WAL and the batch write" below: this is the one figure that
  got worse, and it is configurable.

### WAL and the batch write (measured, not assumed)

On a copy of the seeded database, 4,300 rows then 300 changed rows:

| Write path | first 4,300 | later 300 | calls (first / later) |
|---|---|---|---|
| one PATCH a row (today) | 4.46 MiB | 1.52 MiB | 4,300 / 300 |
| set_fit_ranks, 10 a call | 4.44 | 1.75 | 430 / 30 |
| 25 a call | 4.60 | 1.83 | 172 / 12 |
| **50 a call (default)** | 4.64 | 1.85 | 86 / 6 |
| 100 a call | — | 1.94 | 43 / 3 |
| 1,000 a call | 5.78 | — | 5 / 1 |
| one call | 9.70 | — | 1 / 1 |

The rows of one call share a transaction, so an update cannot reuse the room
an earlier update of the same call freed on its page; fewer updates stay
in-page (HOT) and each that does not writes every index. `FIT_RANK_BATCH`
(default 50; `0` = one PATCH a row exactly as before) lets the coordinator
pick requests or WAL. The larger WAL lever is already in place: only changed
values are written (0.005), so a run with nothing changed writes nothing.

## Requirements

| # | Requirement | Status | Evidence |
|---|---|---|---|
| 1 | Isolated benchmark at production scale, harness per script, BEFORE first | tested-isolated | above; `loadtest/dbe/` |
| 2a | fitwrite incremental (content stamp), no full-description reads when nothing changed | tested-isolated | `descache.mjs` (sealed cache, per person) + `rpc/text_stamps` (posting_texts.last_seen moves only on a text change; own copy by md5). Step 2: 281 of 6,620 texts read; step 6: 0 |
| 2b | changed-value-only writes, 0.005 kept | tested-isolated | `fitPatches` unchanged; step 6 writes 0 |
| 2c | ONE protected batch write function, scoped exactly like the PATCH, additive migration, feature-detected with fallback | tested-isolated | `set_fit_ranks(jsonb)` in 20261204100000: SECURITY INVOKER (runs under jobs' own policy, as the PATCH does, plus `user_id = app_uid()`, queued, unpressed, bound, ≤5,000, distinct). Chosen over DEFINER: it needs no extra rights. Fallback on 404 to the old PATCH; `FIT_RANK_BATCH=0` forces it |
| 2d | security testing | tested-isolated | `loadtest/dbe/security.test.sql`, 29 checks (member cannot reach others, x-act-as ignored for members, pressed/not queued never written, unchanged not rewritten, out of bound ignored, not-approved nothing, anon refused, >5,000 refused, stamps own-only, stamp moves only on text change; panel_summary below). New loadtest.yml step |
| 3 | measure and cohorts: minimal payloads, no repeated full-description reads, identical results | tested-isolated | measure's remote-residency pass and cohorts' ranking read texts only where the stamp changed; cohorts reads 400 texts for coverage (its sample); measure's put-back PATCH returns `id` only. Outputs identical |
| 4 | Indexes: evaluate the five with EXPLAIN, keep those that help, IF NOT EXISTS, lock time | tested-isolated | 20261204100500 keeps 3: `(user_id, status)` (replaces the proposed `(user_id, status, updated_at)`: updated_at changes on every update, which would make every jobs update non-HOT), `(user_id, status) where distance_miles is null` (buffers 568→176), `(user_id, help_reason) where status='needs_help'` (index-only). Rejected `(user_id, found_at)` (unused) and `(user_id, applied_at)` (0.1 ms). Build 5–15 ms each on 15,910 rows: SHARE lock (writes wait) well under a second at production size; `lock_timeout 5s` |
| 5 | Auth sessions: one sign-in per process, in memory, refreshed before expiry, never on disk; isolation kept | tested-isolated | `session.mjs` (preloaded by forusers) answers every script's own password sign-in from the session forusers holds (`AP_SESSION` in the child's environment only; never the refresh token; `secret()`); forusers refreshes it itself when under 30 min; a child needing a refresh signs in once for itself. 70 scripts sign in themselves; all go through it under forusers. Isolation unchanged: the same owner session and x-act-as as before. Sign-ins 3 → 1 per round on the benchmark |
| 5b | dedupe identical reads within a run | built in part | the shared text cache removes the dominant repeat (the same text read by fitwrite, measure and cohorts). A general GET cache was not built: a read after a write must see the write |
| 6 | Temp files / large IN lists / select of descriptions | tested-isolated | the 5.1 MiB temp sorts (wide rows sorted with their text) are gone in fitwrite and cohorts; texts read by id 100 at a time; light reads by keyset. Not changed: measure's towns read (16k short rows each run) |
| 7 | Worker request budgets: per-run counter, ceiling, counts logged, graceful stop | tested-isolated | `dbuse.mjs` (preloaded): counts per process, one line at exit, `AP_DB_MAX_REQUESTS` (measure 5,000, fitwrite 800, cohorts 600, catsummary 200 in the workflows); past it requests fail at once as an unreachable database does. fc/resilience's `budget.mjs` NOT copied: it imports that branch's `signinretry.mjs` (`prodFence`), not on this base; the two compose |
| 8 | AFTER numbers + equivalence | tested-isolated | above |
| 9 | Companies panel: cached owner-only summary, source labels, members their own counts | tested-isolated | `catsummary.mjs` (measure.yml step) → `save_panel_summary` → `panel_summary` (20261204101000; owner's engine writes only; own row read; cascades with the login). `getCompanySummary` reads one row; falls back to exact HEAD counts. Cold tier from the `catalogue-cold` manifest (3,305,552 employers, NJ 244,108; with website 2,166,919 / 165,223; as of 2026-11-30T23:58:54Z), never loaded. Failure classes: COV's stored `discovery->fail->>cls` when the column exists, else COV's `failclass.mjs` on the note (labelled estimate) when that module is present, else "unclassified" |
| 10 | Keyset-paginated lists (50/page, search, filters) | tested-isolated | `listCompanies`, `listFailedEmployers` (`companies.functions.ts`, `companylist.ts`, vitest 6). Panel bench: old "companies (1000)" / "Failed employers (1000)"; new "Showing 1–50 of 2,400", "Showing 1–50 of 3,763"; the failed list walked by cursor: 3,763 rows, 76 pages, in order, none twice |
| 11 | Lovable prompt; UI-OVERHAUL.md | built | `docs/UI-OVERHAUL.md` 15.1 row, 15.2, section 18, Prompt G |
| 12 | Extended: daily report, other dashboard metrics | not started | primary and Workstream 22 took the time; the `panel_summary` row is the place to add them (one row a person, one query) |

## Migrations (all in 20261204100000–20261204109999, additive, idempotent)

- `20261204100000_dbe_fit_ranks.sql`: `text_stamps(text[], boolean, uuid)`
  (DEFINER, `search_path=''`, app_uid + is_active_member, own rows, 1,000 a
  page), `set_fit_ranks(jsonb)` (INVOKER). A computed column was tried first
  and dropped: 16.8 s per 1,000 rows under posting_texts' policy (invoker),
  115 ms as a definer called per row; the RPC takes 35 ms for 1,000.
- `20261204100500_dbe_indexes.sql`: three indexes.
- `20261204101000_dbe_panel_summary.sql`: `panel_summary`,
  `save_panel_summary(jsonb)` (DEFINER, owner only, approved person only,
  ≤64 KB).

The engine works without any of them (each is feature-detected).

## Tests

- `node unit.mjs`: all 877 pass (new checks: fit from kept text equals fit
  from text, sealed per-person cache, chunked text reads, keyset stamps,
  batch write and fallback, session hand-off, dbuse ceiling, catsummary).
- `npx tsc --noEmit -p .`, engine eslint: clean.
- vitest: `src/lib/companylist.test.ts` (6), `src/lib/sync-scripts.test.ts`
  (28) pass.
- `loadtest/dbe/security.test.sql`: 29 checks pass.
- CI on fc/dbeff (isolated stack only):
  - checks.yml 46584865274 at 0865ee3: applier, fixtures, panel (full
    vitest), window: **success**. (46583446219 at 7031736: success;
    46582053222 at 8ad0dcc failed one vitest, `scope.test.ts`: the new
    `panel_summary` was not in `OWN_TABLES`; fixed in 7031736.)
  - e2e.yml 46583449889 at 7031736, `with_migrations=true` (every
    migration, these three included): **success**; 2/5/10/20/30 people, 0
    sent twice, 0 wrong person's details, outage/stop scenarios green. The
    only change after it (0865ee3) is the cache's 14-day eviction.
  - loadtest.yml 46582094679 at 8ad0dcc (sizes 2,5): **success**,
    including the new step: the 29 security checks on the rebuilt
    production structure, and the member-removal test with `panel_summary`.
- Final benchmark rerun on the final code (0865ee3): the same numbers, and
  the state identical to the before run at every step.

## Not production-verified; what a production slot would show

A read-only slot is not needed to ship this; the first measure.yml run on
main after the migrations are published shows `texts: read N of M`,
`written N (in batches)`, `database use (this process): ...` and one
sign-in per round in its log.
