-- ============================================================================
-- discovery_sweeps: one row of counts per run of the quick reader
-- (quick.mjs), so its speed and its cost can be read back (discospeed.mjs).
--
--   requests, conditional, not_modified   what it asked of employers' lists,
--                                         and how often a list answered
--                                         "not modified" to its validators
--   limited, errors                       answers asking it to wait, failures
--   due, read, deferred                   employers due, read, left for the
--                                         next run (over the run's budget)
--   by_system                             the same, per hiring system
--   tiers                                 employers by hours between reads
--   samples                               for each posting new to the reader:
--                                         [system, date precision, wait h,
--                                         late h, gap h, days, relevant] —
--                                         numbers and system names only, no
--                                         employer, title or address
--
-- Written by the runner signed in as the owner; read by the owner. One row
-- an hour; rows older than 30 days are let go as each new one is written.
-- The engine works without this table (the run's counts are then printed
-- only). Structure only: no existing row or rule changes.
-- ============================================================================

set lock_timeout = '5s';

create table if not exists public.discovery_sweeps (
  id bigint generated always as identity primary key,
  user_id uuid not null default public.app_uid() references auth.users(id) on delete cascade,
  started_at timestamptz not null,
  ms integer not null default 0 check (ms >= 0),
  people smallint not null default 0 check (people >= 0),
  employers integer not null default 0 check (employers >= 0),
  due integer not null default 0 check (due >= 0),
  read integer not null default 0 check (read >= 0),
  deferred integer not null default 0 check (deferred >= 0),
  requests integer not null default 0 check (requests >= 0),
  conditional integer not null default 0 check (conditional >= 0),
  not_modified integer not null default 0 check (not_modified >= 0),
  limited integer not null default 0 check (limited >= 0),
  errors integer not null default 0 check (errors >= 0),
  saved integer not null default 0 check (saved >= 0),
  cold boolean not null default false,
  by_system jsonb not null default '{}'::jsonb check (jsonb_typeof(by_system) = 'object'),
  tiers jsonb not null default '{}'::jsonb check (jsonb_typeof(tiers) = 'object'),
  samples jsonb not null default '[]'::jsonb check (jsonb_typeof(samples) = 'array' and jsonb_array_length(samples) <= 500),
  created_at timestamptz not null default now()
);

create index if not exists idx_discovery_sweeps_user_started on public.discovery_sweeps (user_id, started_at);

alter table public.discovery_sweeps enable row level security;
drop policy if exists own_rows_read on public.discovery_sweeps;
drop policy if exists own_rows_add on public.discovery_sweeps;
-- A person's own, and nobody else's. Added and read; never changed.
create policy own_rows_read on public.discovery_sweeps for select to authenticated
  using (user_id = (select public.app_uid()) and (select public.is_active_member()));
create policy own_rows_add on public.discovery_sweeps for insert to authenticated
  with check (user_id = (select public.app_uid()) and (select public.is_active_member()));
revoke all on public.discovery_sweeps from anon;
grant select, insert on public.discovery_sweeps to authenticated;
grant all on public.discovery_sweeps to service_role;

-- Thirty days kept: the reporter reads fourteen.
create or replace function public.discovery_sweeps_trim()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.discovery_sweeps
   where user_id = new.user_id and started_at < now() - interval '30 days';
  return null;
end;
$$;
revoke all on function public.discovery_sweeps_trim() from public, anon, authenticated;

drop trigger if exists trg_discovery_sweeps_trim on public.discovery_sweeps;
create trigger trg_discovery_sweeps_trim after insert on public.discovery_sweeps
  for each row execute function public.discovery_sweeps_trim();
