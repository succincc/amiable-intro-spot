-- ============================================================================
-- Standing answers and the Resolve All pass (standing.mjs, resolveall.mjs,
-- src/lib/resolveall.functions.ts).
--
-- profile.standing_answers   the person's one-time answers to the common
--                            screening questions every employer asks in its
--                            own words (consent to a drug screen or a
--                            background check after an offer, reliable
--                            transportation, a driver's licence, the
--                            essential functions with or without
--                            accommodation, the most weight they can lift,
--                            English, recruiting texts, contacting the
--                            current employer, the accuracy attestation,
--                            how they heard of a job), each as
--                            { "value": ..., "at": <when they authorized it> }.
--                            A key that is not there is no answer: nothing is
--                            assumed for anybody, and no existing row changes.
--
-- resolve_passes             the last Resolve All pass for the person, one row
--                            for the rounds' pass and one for the button's:
--                            how many questions it settled, how many postings
--                            it put back in the queue, and the questions left
--                            for the person (one per meaning, with the
--                            postings each holds and frees). Counts and the
--                            person's own items only; written by the engine
--                            with the person's own session (act-as), read by
--                            the panel with theirs.
--
-- Each person sees and changes only their own rows (own_rows), removed with
-- the person (on delete cascade). No function, no trigger, no dynamic SQL.
-- Additive and idempotent: a nullable column with a check added once, a new
-- table. The engine and the panel feature-detect both and behave as before
-- without them.
-- ============================================================================

set lock_timeout = '5s';

alter table public.profile add column if not exists standing_answers jsonb;

do $$ begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'profile_standing_answers_object'
       and conrelid = 'public.profile'::regclass
  ) then
    alter table public.profile
      add constraint profile_standing_answers_object
      check (standing_answers is null or (jsonb_typeof(standing_answers) = 'object' and pg_column_size(standing_answers) <= 8192));
  end if;
end $$;

comment on column public.profile.standing_answers is
  'The person''s own one-time answers to common screening questions (standing.mjs keys), each { value, at }: used only where a form question asks the same thing. A missing key is no answer.';

-- Lovable Cloud's rules for a new table (2 Dec 2026): it may not reference the
-- managed sign-in users table, and its grants come before row level security is
-- enabled. The person is therefore referenced through the application's own
-- public.profile (user_id is its primary key; one row per person, made by
-- ensure_workspace at their first sign-in, itself removed with the login), so
-- ownership, isolation and removal with the login are as before.
create table if not exists public.resolve_passes (
  user_id uuid not null default public.app_uid() references public.profile (user_id) on delete cascade,
  source text not null check (source in ('round', 'button')),
  at timestamptz not null default now(),
  resolved integer not null default 0 check (resolved >= 0),
  released integer not null default 0 check (released >= 0),
  remaining_count integer not null default 0 check (remaining_count >= 0),
  remaining jsonb not null default '[]'::jsonb
    check (jsonb_typeof(remaining) = 'array' and pg_column_size(remaining) <= 262144),
  detail jsonb not null default '{}'::jsonb
    check (jsonb_typeof(detail) = 'object' and pg_column_size(detail) <= 16384),
  requested_at timestamptz,
  primary key (user_id, source)
);

revoke all on public.resolve_passes from public;
revoke all on public.resolve_passes from anon;
grant select, insert, update, delete on public.resolve_passes to authenticated;
grant all on public.resolve_passes to service_role;
alter table public.resolve_passes enable row level security;
drop policy if exists own_rows on public.resolve_passes;
create policy own_rows on public.resolve_passes for all to authenticated
  using (user_id = (select public.app_uid()) and (select public.is_active_member()))
  with check (user_id = (select public.app_uid()) and (select public.is_active_member()));

comment on table public.resolve_passes is
  'The last Resolve All pass per person and source (round or button): questions settled, postings put back in the queue, the consolidated questions left (resolveall.mjs).';
