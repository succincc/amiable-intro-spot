-- ============================================================================
-- Discovery beyond the hiring systems already read (discover.mjs).
--
-- discovery_rounds   one row of counts per run, per person: what each kind of
--                    source listed, what was set aside before any page was
--                    fetched and why, what passed, what was the same job as
--                    another source's, what the queue already held, what
--                    qualified, what was saved; requests and kilobytes asked
--                    of sites and of the database; and which hiring systems
--                    the employers' pages named (systems), and which
--                    unfamiliar hosts they send applicants to (unfamiliar),
--                    by count. Written in both modes: a report-only run
--                    saves no posting, only this row. Read by the person and
--                    by discoreport.mjs. Thirty days kept.
--
-- discovery_sources  the feeds a person reads: RSS, Atom, XML job feeds,
--                    JSON feeds and open-data portals' job rows, from a
--                    county, a city, an association or a niche board. Each
--                    is the person's own row. field_map names a JSON feed's
--                    fields where they differ from the usual ones
--                    ({"title": "business_title", ...}). None is added here:
--                    the places a person's sources are in say where they
--                    live, and this repository is public.
--
-- Structure only: no existing row, rule, preference or schedule changes.
-- ============================================================================

set lock_timeout = '5s';

create table if not exists public.discovery_rounds (
  id bigint generated always as identity primary key,
  user_id uuid not null default public.app_uid() references auth.users(id) on delete cascade,
  started_at timestamptz not null,
  ms integer not null default 0 check (ms >= 0),
  mode text not null default 'report' check (mode in ('report', 'save')),
  sites integer not null default 0 check (sites >= 0),
  feeds integer not null default 0 check (feeds >= 0),
  requests integer not null default 0 check (requests >= 0),
  not_modified integer not null default 0 check (not_modified >= 0),
  forbidden integer not null default 0 check (forbidden >= 0),
  errors integer not null default 0 check (errors >= 0),
  kb integer not null default 0 check (kb >= 0),
  db_kb integer not null default 0 check (db_kb >= 0),
  qualified integer not null default 0 check (qualified >= 0),
  saved integer not null default 0 check (saved >= 0),
  feeds_found integer not null default 0 check (feeds_found >= 0),
  by_source jsonb not null default '{}'::jsonb check (jsonb_typeof(by_source) = 'object'),
  systems jsonb not null default '{}'::jsonb check (jsonb_typeof(systems) = 'object'),
  unfamiliar jsonb not null default '{}'::jsonb check (jsonb_typeof(unfamiliar) = 'object' and pg_column_size(unfamiliar) < 8192),
  created_at timestamptz not null default now()
);

create index if not exists idx_discovery_rounds_user_started on public.discovery_rounds (user_id, started_at);

alter table public.discovery_rounds enable row level security;
drop policy if exists own_rows_read on public.discovery_rounds;
drop policy if exists own_rows_add on public.discovery_rounds;
create policy own_rows_read on public.discovery_rounds for select to authenticated
  using (user_id = (select public.app_uid()) and (select public.is_active_member()));
create policy own_rows_add on public.discovery_rounds for insert to authenticated
  with check (user_id = (select public.app_uid()) and (select public.is_active_member()));
revoke all on public.discovery_rounds from anon;
grant select, insert on public.discovery_rounds to authenticated;
grant all on public.discovery_rounds to service_role;

create or replace function public.discovery_rounds_trim()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.discovery_rounds
   where user_id = new.user_id and started_at < now() - interval '30 days';
  return null;
end;
$$;
revoke all on function public.discovery_rounds_trim() from public, anon, authenticated;

drop trigger if exists trg_discovery_rounds_trim on public.discovery_rounds;
create trigger trg_discovery_rounds_trim after insert on public.discovery_rounds
  for each row execute function public.discovery_rounds_trim();

create table if not exists public.discovery_sources (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default public.app_uid() references auth.users(id) on delete cascade,
  url text not null check (url ~* '^https://[^/\s]+\.[a-z]{2,}(/\S*)?$' and length(url) <= 600),
  kind text not null default 'rss' check (kind in ('rss', 'atom', 'xml', 'json')),
  source_kind text not null default 'feed' check (source_kind in ('government', 'association', 'board', 'feed', 'employer_site')),
  label text check (label is null or length(label) <= 120),
  field_map jsonb not null default '{}'::jsonb check (jsonb_typeof(field_map) = 'object' and pg_column_size(field_map) < 4096),
  split_title boolean not null default false,
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, url)
);

create index if not exists idx_discovery_sources_user on public.discovery_sources (user_id) where enabled;

alter table public.discovery_sources enable row level security;
drop policy if exists own_rows on public.discovery_sources;
create policy own_rows on public.discovery_sources for all to authenticated
  using (user_id = (select public.app_uid()) and (select public.is_active_member()))
  with check (user_id = (select public.app_uid()) and (select public.is_active_member()));
revoke all on public.discovery_sources from anon;
grant select, insert, update, delete on public.discovery_sources to authenticated;
grant all on public.discovery_sources to service_role;

drop trigger if exists trg_touch_discovery_sources on public.discovery_sources;
create trigger trg_touch_discovery_sources before update on public.discovery_sources
  for each row execute function public.touch_updated();
