-- ============================================================================
-- ren/sys (2 Dec 2026): "today" is the person's own day.
--
-- applications_today() counted from midnight UTC, so the panel's and the
-- round's "N sent today" turned over at seven in the evening Eastern, and
-- an evening's applications were shown as the next day's.
--
--   person_day_start()    the start of the signed-in person's current day:
--                         midnight in their own time zone
--                         (scheduling_prefs.timezone where they set one and
--                         the database knows it; otherwise America/New_York,
--                         the zone the panel shows), as a moment in time.
--   applications_today()  20261130170000's, with only the start of the day
--                         changed to person_day_start(). What it counts is
--                         unchanged: the engine's own sends, by_hand left out.
--
-- Deliberately NOT changed: begin_submit (the last word before a press) and
-- claim_next_job keep their own day (UTC). The engine reads this count before
-- it claims and the database checks its own before a press, so the personal
-- limit holds in both days: never more than the limit in either. No safeguard
-- is loosened and no stored setting is touched.
--
-- Additive and idempotent: applied twice, the same state. No table, no row
-- and no grant to anon. The engine needs no change and works the same
-- without this migration (the count then turns over at midnight UTC).
-- ============================================================================

set lock_timeout = '5s';

create or replace function public.person_day_start()
returns timestamptz
language plpgsql
stable
set search_path = ''
as $$
declare
  me uuid := public.app_uid();
  zone text;
begin
  -- The person's own zone, where the table is there and they set one. Read
  -- with the caller's rights: row level security shows only their own row.
  if me is not null and pg_catalog.to_regclass('public.scheduling_prefs') is not null then
    select s.timezone into zone from public.scheduling_prefs s where s.user_id = me limit 1;
  end if;
  -- A name the database does not know is never used: it would raise.
  if zone is null or not exists (select 1 from pg_catalog.pg_timezone_names n where n.name = zone) then
    zone := 'America/New_York';
  end if;
  return pg_catalog.date_trunc('day', pg_catalog.now() at time zone zone) at time zone zone;
end;
$$;
revoke all on function public.person_day_start() from public, anon;
grant execute on function public.person_day_start() to authenticated, service_role;

comment on function public.person_day_start() is
  'Midnight at the start of the signed-in person''s current day, in their own time zone (scheduling_prefs.timezone, else America/New_York).';

create or replace function public.applications_today()
returns integer
language sql
stable
set search_path = ''
as $$
  select count(*)::int
    from public.jobs j
   where j.user_id = public.app_uid()
     and j.applied_at >= (select public.person_day_start())
     and j.apply_mode is distinct from 'by_hand';
$$;
-- Signed in only: with nobody signed in there is nobody's count to give.
revoke all on function public.applications_today() from public, anon;
grant execute on function public.applications_today() to authenticated, service_role;
