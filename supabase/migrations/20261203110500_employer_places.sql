-- ============================================================================
-- employer_places: employers' published workplace addresses, cross-referenced
-- and cached permanently (owner's decision 3; employerprep.mjs,
-- employerhistory.mjs). Its own migration, after 20261203110000
-- (employer_addresses), so that file stays as it was integrated.
--
-- Two sources, cross-referenced on a runner before a round:
--   'employer_site'  the employer's own site (schema.org PostalAddress in its
--                    JSON-LD, on its home, contact or locations pages);
--   'overture'       Overture Maps places, read at runtime on the runner
--                    (CDLA-Permissive-2.0; every Overture-sourced row carries
--                    the licence and the attribution, enforced below).
-- `verified`: both sources agree, or the employer's own site gave a complete
-- address (street, town, state, ZIP) read in that run. Overture alone is
-- never verified: it is offered to the person, never typed on its own.
--
-- Employer facts, not personal data: no person's id, nothing of anyone's
-- history. Readable by active members only (never a public log or artifact).
-- Written only by the engine's own login (the owner's, which every runner
-- signs in with, whoever's round it is): a member's panel session cannot add
-- a row, so nobody can plant an address in another person's application.
-- Nobody but the service changes or removes a row: cached permanently.
--
-- What each person's row in employer_addresses means after the owner's
-- decision 2 ('resolved' wherever the person's own role information
-- establishes the workplace) is recorded as a column comment below.
--
-- Additive and idempotent: create if not exists; policies dropped and made
-- again; no function, no dynamic SQL, no temp table.
-- ============================================================================

set lock_timeout = '5s';

-- Lovable Cloud's rules for a new table (2 Dec 2026): it may not reference the
-- managed sign-in users table, and its grants come before row level security is
-- enabled. The person is therefore referenced through the application's own
-- public.profile (user_id is its primary key; one row per person, made by
-- ensure_workspace at their first sign-in, itself removed with the login), so
-- ownership, isolation and removal with the login are as before.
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
  -- Overture alone is never verified.
  constraint employer_places_verified_sourced check (not verified or 'employer_site' = any (sources)),
  constraint employer_places_one unique (employer_key, street, city, region)
);

create index if not exists idx_employer_places_key on public.employer_places (employer_key);

revoke all on public.employer_places from public, anon, authenticated;
grant select, insert on public.employer_places to authenticated;
grant all on public.employer_places to service_role;
alter table public.employer_places enable row level security;
drop policy if exists members_read on public.employer_places;
drop policy if exists members_add on public.employer_places;
drop policy if exists engine_adds on public.employer_places;
create policy members_read on public.employer_places for select to authenticated
  using ((select public.is_active_member()));
create policy engine_adds on public.employer_places for insert to authenticated
  with check ((select public.is_app_owner()));

comment on table public.employer_places is
  'Employers'' published workplace addresses (employer site JSON-LD; Overture Maps places, CDLA-Permissive-2.0, attributed per row). Cached permanently; members read, only the engine''s login adds.';

do $$
begin
  if to_regclass('public.employer_addresses') is not null then
    comment on column public.employer_addresses.status is
      'resolved: the person''s own role information establishes the workplace (an address they gave for the role, a branch their words name, the only verified location in the role''s town, or the only location both sources agree on); asked: ambiguous, the person chooses; confirmed: the person chose or typed it; declined: never typed. Only resolved and confirmed rows are typed.';
  end if;
end $$;
