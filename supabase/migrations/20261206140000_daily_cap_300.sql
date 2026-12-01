-- apx/perf, owner requirement "universal performance equality" (1 Dec 2026):
-- every approved person's daily ceiling is the owner's, 300. The ceiling is a
-- maximum, not a quota: fairness and capacity still bound what is sent.
--
-- 1. The column's default: 50 -> 300 (the range constraint, 1-1000, stands).
-- 2. Rows still at the untouched default (50) or unset: 300, as the owner
--    directs. A member can lower it again from the panel; a cap a person set
--    to anything else is not touched.
-- 3. begin_submit, the last word before a press: copied exactly from
--    20261130170000_sent_by.sql with only the fallback literal changed
--    (50 -> 300, twice). The fallback is still reachable for a person with no
--    search_config row, so it is changed rather than left. Proven equal apart
--    from the literal by loadtest/dailycap.test.sql.
--
-- Additive and idempotent: applied twice, the same state.

alter table public.search_config alter column daily_cap set default 300;

update public.search_config set daily_cap = 300 where daily_cap is null or daily_cap = 50;

create or replace function public.begin_submit(p_job uuid, p_watched boolean default true)
returns text
language plpgsql
set search_path = ''
as $$
declare
  me uuid := public.app_uid();
  cap int;
  on_now boolean;
  pressed int;
  row_status text;
  row_pressed timestamptz;
  row_hold text;
begin
  if me is null or p_job is null then
    return 'gone';
  end if;
  perform pg_advisory_xact_lock(20261129, hashtext(me::text));
  select j.status, j.submitted_at, j.send_hold into row_status, row_pressed, row_hold
    from public.jobs j where j.id = p_job and j.user_id = me
    for update;
  if not found or row_status is distinct from 'applying' then
    return 'gone';
  end if;
  if row_pressed is not null or row_hold is not null then
    return 'pressed';
  end if;
  if p_watched then
    select p.autopilot into on_now from public.profile p where p.user_id = me limit 1;
    if on_now is not true then
      return 'stopped';
    end if;
  end if;
  select coalesce(c.daily_cap, 300) into cap from public.search_config c where c.user_id = me limit 1;
  cap := coalesce(cap, 300);
  select count(*) into pressed
    from public.jobs j
   where j.user_id = me and j.id <> p_job
     and j.apply_mode is distinct from 'by_hand'
     and (j.applied_at >= date_trunc('day', now()) or j.submitted_at >= date_trunc('day', now()));
  if pressed >= cap then
    return 'cap';
  end if;
  update public.jobs
     set submitted_at = now(), help_reason = 'submitting'
   where id = p_job and user_id = me;
  return 'go';
end;
$$;
revoke all on function public.begin_submit(uuid, boolean) from public, anon;
grant execute on function public.begin_submit(uuid, boolean) to authenticated, service_role;
