-- ============================================================================
-- Why an employer was not placed, with its evidence (rootcause.mjs).
--
-- One jsonb per employer on the shared catalogue: the failure stage, the
-- evidence class, how sure, the recovery methods open and the next action,
-- with the evidence it rests on (status codes, refusal kind, robots.txt,
-- DNS/TLS, script rendering, JobPosting data, the archive's careers
-- address). Written only by the owner's runner (the catalogue_owner policy
-- already limits writes to the owner); read like the rest of the row
-- (catalogue_read: active members). No page text is kept.
--
-- Columns only; no existing row changes; no function. Idempotent. The
-- engine feature-detects the column and writes nothing until it is there.
-- ============================================================================

set lock_timeout = '5s';

alter table public.company_candidates add column if not exists rootcause jsonb;
alter table public.company_candidates add column if not exists rootcause_at timestamptz;

alter table public.company_candidates drop constraint if exists company_candidates_rootcause_check;
alter table public.company_candidates add constraint company_candidates_rootcause_check
  check (rootcause is null or (jsonb_typeof(rootcause) = 'object' and pg_column_size(rootcause) <= 8192)) not valid;
alter table public.company_candidates validate constraint company_candidates_rootcause_check;

comment on column public.company_candidates.rootcause is
  'rootcause.mjs: {v, run, old, cls, stage, confidence, recovery[], next, evidence{}}; no page text';
