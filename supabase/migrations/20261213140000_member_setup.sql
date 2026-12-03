-- ============================================================================
-- Genesis GEN-ROLES: a person's role-search mode, their Eligible Roles catalog
-- and their onboarding progress (src/lib/eligible.ts, eligible.server.ts,
-- eligible.functions.ts; src/lib/onboardflow.ts, onboardflow.server.ts,
-- onboardflow.functions.ts; docs/genesis/roles.md).
--
-- member_setup   one row per person, made the first time they use either:
--   search_mode         'targeted' (the titles they chose; the default, and
--                       what a person without a row has), 'eligible' (the
--                       approved Eligible Roles) or 'both'
--   targeted_titles     the titles they chose, kept here while another mode
--                       writes search_config.titles, so Targeted restores them
--   written_titles      the list last written to search_config.titles by a
--                       mode change, to tell a title added by hand since
--   roles               the Eligible Roles catalog: [{ key, title, status
--                       (suggested | approved | excluded | manual), reason,
--                       evidence[], level, credentials[], meets, ... }]
--   roles_fingerprint   the resume/profile fingerprint the catalog was made from
--   onboarding_*        the current step, the steps done and skipped, the path
--                       (full | new_things) and the flow version, saved on
--                       every step so another device resumes exactly
--   intro_seen_at       the one-time product introduction, seen (re-openable)
--
-- The engine keeps reading search_config.titles only: the mode decides what is
-- written there (one pure function, eligible.ts effectiveTitles). Nothing here
-- is read by the engine, and a database without this table behaves as before
-- (every server function feature-detects it).
-- Additive and idempotent: one new table, no existing row or column changes.
-- ============================================================================

set lock_timeout = '5s';

-- Lovable Cloud: a new table references public.profile (user_id), not the
-- managed users table; grants before row level security; nothing to anon.
create table if not exists public.member_setup (
  user_id uuid primary key default public.app_uid() references public.profile (user_id) on delete cascade,
  search_mode text not null default 'targeted' check (search_mode in ('targeted', 'eligible', 'both')),
  targeted_titles text[],
  written_titles text[],
  roles jsonb not null default '[]'::jsonb check (jsonb_typeof(roles) = 'array' and pg_column_size(roles) <= 262144),
  roles_fingerprint text check (roles_fingerprint is null or roles_fingerprint ~ '^[0-9a-f]{8,64}$'),
  roles_generated_at timestamptz,
  onboarding_version integer not null default 1 check (onboarding_version between 1 and 100),
  onboarding_path text check (onboarding_path is null or onboarding_path in ('full', 'new_things')),
  onboarding_step text check (onboarding_step is null or onboarding_step ~ '^[a-z_]{2,40}$'),
  onboarding_done text[] not null default '{}',
  onboarding_skipped text[] not null default '{}',
  onboarding_completed_at timestamptz,
  intro_seen_at timestamptz,
  updated_at timestamptz not null default now()
);

revoke all on public.member_setup from anon;
revoke all on public.member_setup from public;
grant select, insert, update, delete on public.member_setup to authenticated;
grant all on public.member_setup to service_role;
alter table public.member_setup enable row level security;
drop policy if exists own_rows on public.member_setup;
create policy own_rows on public.member_setup for all to authenticated
  using (user_id = (select public.app_uid()) and (select public.is_active_member()))
  with check (user_id = (select public.app_uid()) and (select public.is_active_member()));

notify pgrst, 'reload schema';
