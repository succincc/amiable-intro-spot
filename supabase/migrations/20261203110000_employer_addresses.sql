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
-- removes them.
--
-- employer_places: the employers' own published addresses, cross-referenced
-- (owner's decision 3): the employer's own site (schema.org PostalAddress)
-- and Overture Maps places (CDLA-Permissive-2.0, read at runtime on a
-- runner). Employer facts, not personal data: no person's id, nothing of the
-- person's history. Cached permanently: members' engines add rows (insert
-- only), nobody but the service changes or removes one. Readable only by
-- active members; never printed in a public log.
--
-- Two tables, nothing else changes. Idempotent.
-- ============================================================================

set lock_timeout = '5s';

create table if not exists public.employer_addresses (
  id bigint generated always as identity primary key,
  user_id uuid not null default public.app_uid() references auth.users (id) on delete cascade,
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
revoke all on public.employer_addresses from public, anon;
grant select, insert, update, delete on public.employer_addresses to authenticated;
grant all on public.employer_addresses to service_role;

create table if not exists public.employer_places (
  id bigint generated always as identity primary key,
  employer_key text not null check (length(employer_key) between 1 and 120),
  street text not null check (length(street) between 3 and 120),
  city text not null check (length(city) between 1 and 60),
  region text not null check (region ~ '^[A-Z]{2}$'),
  postal_code text check (postal_code is null or postal_code ~ '^\d{5}(-\d{4})?$'),
  name text check (name is null or length(name) <= 80),
  sources text[] not null check (cardinality(sources) between 1 and 2 and sources <@ array['employer_site', 'overture']::text[]),
  verified boolean not null default false,
  site_host text check (site_host is null or length(site_host) <= 120),
  overture_id text check (overture_id is null or length(overture_id) <= 64),
  licence text check (licence is null or licence = 'CDLA-Permissive-2.0'),
  attribution text check (attribution is null or length(attribution) <= 200),
  checked_at timestamptz not null default now(),
  constraint employer_places_overture_attributed check (not ('overture' = any (sources)) or (licence is not null and attribution is not null)),
  constraint employer_places_one unique (employer_key, street, city, region)
);

create index if not exists idx_employer_places_key on public.employer_places (employer_key);

alter table public.employer_places enable row level security;
drop policy if exists members_read on public.employer_places;
drop policy if exists members_add on public.employer_places;
create policy members_read on public.employer_places for select to authenticated
  using ((select public.is_active_member()));
create policy members_add on public.employer_places for insert to authenticated
  with check ((select public.is_active_member()));
revoke all on public.employer_places from public, anon;
grant select, insert on public.employer_places to authenticated;
grant all on public.employer_places to service_role;
