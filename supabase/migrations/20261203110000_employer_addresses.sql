-- ============================================================================
-- employer_addresses: each previous employer's street address, per person
-- (employerhistory.mjs).
--
-- Some hiring systems (Paylocity first) ask each previous employer's street,
-- city, state and zip, and refuse to go on with them empty. The engine finds
-- an employer's published addresses (its own site's schema.org address data,
-- or a public business record) and keeps one row per employer and town of the
-- person's own history:
--
--   status 'resolved'   the person's own town for the role, and exactly one
--                       published location there (source says where from);
--   status 'asked'      anything else: the person is asked once, offered the
--                       published locations in `options` (may be none);
--   status 'confirmed'  the person confirmed or typed it (source 'person'
--                       when typed, else where the option came from);
--   status 'declined'   the person said not to give one: never typed.
--
-- Only 'resolved' and 'confirmed' rows are ever typed into a form.
--
-- Private and per person: row-level security, own rows only, active members
-- only; rows go with the login (on delete cascade), so removing a person
-- removes them. One table, nothing else changes. Idempotent.
-- ============================================================================

set lock_timeout = '5s';

-- Lovable Cloud's rules for a new table (2 Dec 2026): it may not reference the
-- managed sign-in users table, and its grants come before row level security is
-- enabled. The person is therefore referenced through the application's own
-- public.profile (user_id is its primary key; one row per person, made by
-- ensure_workspace at their first sign-in, itself removed with the login), so
-- ownership, isolation and removal with the login are as before.
create table if not exists public.employer_addresses (
  id bigint generated always as identity primary key,
  user_id uuid not null default public.app_uid() references public.profile (user_id) on delete cascade,
  employer_key text not null check (length(employer_key) between 1 and 120),
  employer text not null check (length(employer) between 1 and 120),
  branch_key text not null default '' check (length(branch_key) <= 100),
  role_city text check (role_city is null or length(role_city) <= 60),
  role_state text check (role_state is null or role_state ~ '^[A-Z]{2}$'),
  role_title text check (role_title is null or length(role_title) <= 120),
  status text not null default 'asked' check (status in ('resolved', 'asked', 'confirmed', 'declined')),
  street text check (street is null or length(street) <= 120),
  street2 text check (street2 is null or length(street2) <= 60),
  city text check (city is null or length(city) <= 60),
  region text check (region is null or region ~ '^[A-Z]{2}$'),
  postal_code text check (postal_code is null or postal_code ~ '^\d{5}(-\d{4})?$'),
  country text not null default 'US' check (country = 'US'),
  source text check (source is null or source in ('employer_site', 'business_record', 'person')),
  reason text check (reason is null or length(reason) <= 200),
  options jsonb not null default '[]'::jsonb check (jsonb_typeof(options) = 'array'),
  confirmed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- A typed row has its street, town and state.
  constraint employer_addresses_typeable check (status not in ('resolved', 'confirmed') or (street is not null and city is not null and region is not null)),
  constraint employer_addresses_one unique (user_id, employer_key, branch_key)
);

create index if not exists idx_employer_addresses_user_status on public.employer_addresses (user_id, status);

revoke all on public.employer_addresses from public, anon;
grant select, insert, update, delete on public.employer_addresses to authenticated;
grant all on public.employer_addresses to service_role;
alter table public.employer_addresses enable row level security;
drop policy if exists own_rows_read on public.employer_addresses;
drop policy if exists own_rows_add on public.employer_addresses;
drop policy if exists own_rows_change on public.employer_addresses;
drop policy if exists own_rows_remove on public.employer_addresses;
create policy own_rows_read on public.employer_addresses for select to authenticated
  using (user_id = (select public.app_uid()) and (select public.is_active_member()));
create policy own_rows_add on public.employer_addresses for insert to authenticated
  with check (user_id = (select public.app_uid()) and (select public.is_active_member()));
create policy own_rows_change on public.employer_addresses for update to authenticated
  using (user_id = (select public.app_uid()) and (select public.is_active_member()))
  with check (user_id = (select public.app_uid()) and (select public.is_active_member()));
create policy own_rows_remove on public.employer_addresses for delete to authenticated
  using (user_id = (select public.app_uid()) and (select public.is_active_member()));
