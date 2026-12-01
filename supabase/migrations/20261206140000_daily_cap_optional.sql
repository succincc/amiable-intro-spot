-- apx/perf, owner amendment (1 Dec 2026): a person's daily cap is optional.
--
-- (a) search_config.daily_cap NULL means "no personal limit"; a number stays
--     the person's own limit (the range check, 1-1000, stands; NULL passes
--     it). New rows: NULL. Rows still at the untouched old default (50):
--     NULL, as the owner directs for members. Any other stored value is left
--     as the person chose it, the owner's own 300 included.
-- (b) begin_submit, the last word before a press: copied exactly from
--     20261130170000_sent_by.sql with only the cap logic changed:
--       - a number: refused at that many presses today, as before;
--       - NULL (or no settings row): no personal limit;
--       - always, for everyone, an operational runaway circuit: 600 presses
--         in the last hour refuses ('cap'). Far above what the engine can do
--         for one person (production 25-131 s an application a lane; 20 jobs
--         at once repo-wide: at best ~2,880 an hour for everybody together),
--         and above 10,000 a day (417 an hour), so it only stops a loop. An
--         engine safety bound, not a user quota.
--     Duplicate protection (submitted_at / send_hold), STOP (autopilot) and
--     the advisory lock are unchanged. Proven by loadtest/dailycap.sh.
--
-- Additive and idempotent: applied twice, the same state.

alter table public.search_config alter column daily_cap drop default;

update public.search_config set daily_cap = null where daily_cap = 50;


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
  select c.daily_cap into cap from public.search_config c where c.user_id = me limit 1;
  select count(*) into pressed
    from public.jobs j
   where j.user_id = me and j.id <> p_job
     and j.apply_mode is distinct from 'by_hand'
     and (j.applied_at >= date_trunc('day', now()) or j.submitted_at >= date_trunc('day', now()));
  if cap is not null and pressed >= cap then
    return 'cap';
  end if;
  if (select count(*) from public.jobs j
       where j.user_id = me and j.id <> p_job
         and j.apply_mode is distinct from 'by_hand'
         and (j.applied_at >= now() - interval '1 hour' or j.submitted_at >= now() - interval '1 hour')) >= 600 then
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
