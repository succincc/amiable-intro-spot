-- ============================================================================
-- Indexes for the engine's per-person reads (fc/dbeff), owner-approved 1 Dec
-- 2026 subject to measured benefit. Five were proposed (docs/RESILIENCE.md,
-- "Database load"); EXPLAIN (ANALYZE, BUFFERS) on the isolated benchmark
-- (loadtest/dbe, 15,910 postings for two people) kept three:
--
--   (user_id, status): the queued read (fitwrite, cohorts), the remote and
--     set-aside reads (measure): buffers 427 -> 340, 272 -> 189, 228 -> 212.
--     Proposed as (user_id, status, updated_at); updated_at is rewritten on
--     every update of a posting (trg_touch_jobs), so indexing it would make
--     every update of jobs a non-HOT one (more WAL on every write). Without
--     it the reads gain the same.
--   (user_id, status) where distance_miles is null: measure's unmeasured
--     read, buffers 568 -> 176, 1.6 ms -> 0.7 ms.
--   (user_id, help_reason) where status = 'needs_help': the reports' counts
--     by reason, an index-only scan, 0.5 ms -> 0.2 ms.
--
-- Not kept: (user_id, found_at) (the planner did not use it) and
-- (user_id, applied_at) (0.4 ms -> 0.3 ms: idx_jobs_applied already serves).
--
-- Plain CREATE INDEX (the migration runs in a transaction, so not
-- CONCURRENTLY): each holds a SHARE lock on jobs (reads go on, writes wait)
-- while it builds: 5 to 15 ms each on the benchmark's 15,910 rows (4.8 MB), so well
-- under a second at production's row counts. lock_timeout keeps it from
-- queueing behind a long transaction.
-- ============================================================================

set lock_timeout = '5s';

create index if not exists jobs_user_status_idx on public.jobs (user_id, status);
create index if not exists jobs_user_unmeasured_idx on public.jobs (user_id, status) where distance_miles is null;
create index if not exists jobs_user_help_idx on public.jobs (user_id, help_reason) where status = 'needs_help';
