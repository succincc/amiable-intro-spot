-- ============================================================================
-- search_config.remote_only: the person's explicit choice to look for remote
-- work only (the owner's decision 2 of 1 Dec 2026).
--
-- START needs a home the geo code can place (a city with its state) unless
-- the person chose remote only (src/lib/journey.ts). remote_ok ("remote ok",
-- default true) and locations (default {Remote}) are true of everybody who
-- never touched them, so neither can say "remote only"; this column says it,
-- and only the person sets it (their own row, under the table's existing
-- row-level security). Nobody is switched to remote only here: the default is
-- false, and no existing preference is changed.
--
-- Additive and idempotent: the column is added only where missing.
-- ============================================================================

set lock_timeout = '5s';

alter table public.search_config add column if not exists remote_only boolean not null default false;

comment on column public.search_config.remote_only is
  'The person chose remote work only: START then needs no home city (journey.ts). Set only by the person; default false.';

notify pgrst, 'reload schema';
