-- ============================================================================
-- Scheduling preferences, and booking from an employer's scheduling link
-- (src/lib/schedprefs.ts, scheduling.functions.ts, booking.server.ts,
-- booklink.mjs).
--
-- scheduling_prefs   the person's own limits on when an interview may be
--                    offered, confirmed or booked for them: the earliest and
--                    latest minute of the day, the days of the week, the
--                    least notice, the gap kept around anything on their
--                    calendar, the most interviews in one day, and the time
--                    zone those are read in. They only ever narrow what the
--                    person's stated availability and their calendar's
--                    free/busy already allow; an absent row changes nothing.
--                    book_from_links is the sub-switch for booking through a
--                    scheduling link: off unless the person turns it on, and
--                    of no effect unless their "arrange interview times"
--                    switch (reply_switches.scheduling) is on as well.
--
-- booking_requests   one row per scheduling link the person has allowed to
--                    be booked for them: the link, whose page it is, the
--                    times the person may be booked into (worked out from
--                    their availability, preferences and free/busy when the
--                    request was made, good until valid_until), the time
--                    chosen, when the one confirming press was made, and how
--                    it ended. The database itself refuses:
--                      - a request for a person whose two switches are not
--                        both on;
--                      - a time that is not one of the acceptable ones, or
--                        chosen after they went stale;
--                      - a second confirming press, or going back to try
--                        again once one was made (an uncertain booking is
--                        the person's to check, never repeated);
--                      - changing a request that is finished.
--
-- Nothing reads booking_requests in production until the runner's own
-- switch is set (repository variable BOOK_FROM_LINKS, and a provider on its
-- allow-list; docs/COMMS.md): as shipped, no page is ever opened.
--
-- Each person sees and changes only their own rows (own_rows). No function
-- here runs with its owner's rights. Structure only: no existing row changes.
-- ============================================================================

set lock_timeout = '5s';

create table if not exists public.scheduling_prefs (
  user_id uuid primary key default public.app_uid() references auth.users (id) on delete cascade,
  earliest_min smallint not null default 540 check (earliest_min between 0 and 1380),
  latest_min smallint not null default 1020 check (latest_min between 60 and 1440),
  days text[] not null default array['mon', 'tue', 'wed', 'thu', 'fri']::text[]
    check (cardinality(days) between 1 and 7 and days <@ array['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']::text[]),
  min_notice_hours smallint not null default 18 check (min_notice_hours between 2 and 336),
  buffer_min smallint not null default 15 check (buffer_min between 0 and 240),
  max_per_day smallint not null default 2 check (max_per_day between 1 and 8),
  timezone text check (timezone is null or timezone ~ '^[A-Za-z_]+(/[A-Za-z0-9_+-]+){0,2}$'),
  book_from_links boolean not null default false,
  updated_at timestamptz not null default now(),
  check (latest_min - earliest_min >= 60)
);

alter table public.scheduling_prefs enable row level security;
drop policy if exists own_rows on public.scheduling_prefs;
create policy own_rows on public.scheduling_prefs for all to authenticated
  using (user_id = (select public.app_uid()) and (select public.is_active_member()))
  with check (user_id = (select public.app_uid()) and (select public.is_active_member()));
revoke all on public.scheduling_prefs from anon;
grant select, insert, update, delete on public.scheduling_prefs to authenticated;
grant all on public.scheduling_prefs to service_role;

create table if not exists public.booking_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default public.app_uid() references auth.users (id) on delete cascade,
  message_id text not null,
  job_id uuid references public.jobs (id) on delete set null,
  link text not null check (link ~ '^https://' and length(link) <= 2000),
  provider text not null check (provider ~ '^[a-z0-9_]{2,40}$'),
  minutes smallint not null default 60 check (minutes between 15 and 240),
  -- Start times the person may be booked into, as seconds since 1970.
  acceptable jsonb not null default '[]'::jsonb check (jsonb_typeof(acceptable) = 'array' and pg_column_size(acceptable) <= 16384),
  valid_until timestamptz,
  state text not null default 'requested' check (state in ('requested', 'holding', 'confirming', 'booked', 'stopped', 'uncertain', 'expired', 'cancelled')),
  slot_start timestamptz,
  slot_end timestamptz,
  pressed_at timestamptz,
  stop_reason text check (stop_reason is null or length(stop_reason) <= 200),
  evidence jsonb check (evidence is null or pg_column_size(evidence) <= 8192),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, message_id),
  check (state not in ('holding', 'confirming', 'booked', 'uncertain') or slot_start is not null),
  check (state not in ('confirming', 'booked', 'uncertain') or pressed_at is not null),
  check (slot_end is null or slot_start is null or slot_end > slot_start)
);

create index if not exists idx_booking_requests_open on public.booking_requests (user_id, state);
create index if not exists idx_booking_requests_job on public.booking_requests (job_id) where job_id is not null;

alter table public.booking_requests enable row level security;
drop policy if exists own_rows on public.booking_requests;
create policy own_rows on public.booking_requests for all to authenticated
  using (user_id = (select public.app_uid()) and (select public.is_active_member()))
  with check (user_id = (select public.app_uid()) and (select public.is_active_member()));
revoke all on public.booking_requests from anon;
grant select, insert, update, delete on public.booking_requests to authenticated;
grant all on public.booking_requests to service_role;

comment on table public.booking_requests is
  'A scheduling link the person allowed to be booked for them. Refused by the database unless both of their switches are on; only an acceptable time, while fresh; one confirming press, never repeated.';

-- The rules above, held by the database whoever writes the row. Runs with
-- the caller's own rights: the person's own switches are theirs to read.
-- Every refusal carries the code BK001, so a caller can tell it from any
-- other error.
create or replace function public.booking_requests_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  switched boolean;
begin
  switched :=
    exists (select 1 from public.reply_switches s where s.user_id = new.user_id and s.scheduling)
    and exists (select 1 from public.scheduling_prefs p where p.user_id = new.user_id and p.book_from_links);

  if tg_op = 'INSERT' then
    if not switched then
      raise exception 'booking from links is switched off for this person' using errcode = 'BK001';
    end if;
    if new.state <> 'requested' or new.pressed_at is not null or new.slot_start is not null then
      raise exception 'a booking request starts as requested, with no time chosen and nothing pressed' using errcode = 'BK001';
    end if;
    return new;
  end if;

  if new.user_id is distinct from old.user_id or new.message_id is distinct from old.message_id or new.link is distinct from old.link then
    raise exception 'a booking request keeps its person, its message and its link' using errcode = 'BK001';
  end if;
  if old.state in ('booked', 'cancelled', 'expired', 'uncertain') and new.state is distinct from old.state then
    raise exception 'a booking request that has ended stays as it ended' using errcode = 'BK001';
  end if;
  if old.pressed_at is not null then
    if new.pressed_at is distinct from old.pressed_at then
      raise exception 'the confirming press is recorded once' using errcode = 'BK001';
    end if;
    if new.slot_start is distinct from old.slot_start then
      raise exception 'the time of a booking whose confirmation was pressed does not change' using errcode = 'BK001';
    end if;
    if new.state in ('requested', 'holding', 'stopped') then
      raise exception 'a booking whose confirmation was pressed is never tried again' using errcode = 'BK001';
    end if;
  end if;
  -- Choosing a time, and pressing: only while both switches are still on,
  -- only one of the acceptable times, and only while those are fresh.
  if new.state in ('holding', 'confirming') and (new.state is distinct from old.state or new.slot_start is distinct from old.slot_start) then
    if not switched then
      raise exception 'booking from links is switched off for this person' using errcode = 'BK001';
    end if;
    if new.valid_until is null or new.valid_until < now() then
      raise exception 'the acceptable times are stale; they are worked out again first' using errcode = 'BK001';
    end if;
    if new.slot_start is null or not (new.acceptable @> to_jsonb(extract(epoch from new.slot_start)::bigint)) then
      raise exception 'not one of the times this person may be booked into' using errcode = 'BK001';
    end if;
  end if;
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function public.booking_requests_guard() from public, anon, authenticated;

drop trigger if exists trg_booking_requests_guard on public.booking_requests;
create trigger trg_booking_requests_guard before insert or update on public.booking_requests
  for each row execute function public.booking_requests_guard();

-- When a row was last changed (the same function 20261130220000 makes; made
-- here too so that either migration stands without the other).
create or replace function public.comms_touch()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function public.comms_touch() from public, anon, authenticated;

drop trigger if exists trg_scheduling_prefs_touch on public.scheduling_prefs;
create trigger trg_scheduling_prefs_touch before insert or update on public.scheduling_prefs
  for each row execute function public.comms_touch();

-- A workspace emptied takes these with it (as 20261130220000 does its own).
create or replace function public.comms_scheduling_profile_gone()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  delete from public.booking_requests where user_id = old.user_id;
  delete from public.scheduling_prefs where user_id = old.user_id;
  return null;
end;
$$;
revoke all on function public.comms_scheduling_profile_gone() from public, anon, authenticated;

drop trigger if exists trg_comms_scheduling_profile_gone on public.profile;
create trigger trg_comms_scheduling_profile_gone after delete on public.profile
  for each row execute function public.comms_scheduling_profile_gone();
