-- job_events (migration 20261128090000): one row per step, never more, and
-- each person reads only their own.
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000000001', 'owner@example.test'),
  ('00000000-0000-4000-8000-000000000002', 'member@example.test');
insert into public.app_owner (user_id) values ('00000000-0000-4000-8000-000000000001');
insert into public.members (user_id, email, full_name, status) values
  ('00000000-0000-4000-8000-000000000002', 'member@example.test', 'Member Example', 'approved');
insert into public.jobs (url, title, status, user_id) values
  ('e/1', 't', 'new', '00000000-0000-4000-8000-000000000001'),
  ('e/2', 't', 'queued', '00000000-0000-4000-8000-000000000002');
update public.jobs set status = 'queued' where url = 'e/1';
update public.jobs set status = 'applying' where url = 'e/1';
update public.jobs set status = 'applied', applied_at = now() where url = 'e/1';
update public.jobs set title = 'touched again', updated_at = now() where url = 'e/1';
update public.jobs set status = 'applied' where url = 'e/1';
update public.jobs set confirmed_at = now() - interval '1 hour' where url = 'e/1';
update public.jobs set confirmed_at = now() where url = 'e/1';
update public.jobs set status = 'interview' where url = 'e/1';
do $$
declare got text;
begin
  select string_agg(kind, ',' order by id) into got from public.job_events where job_id = (select id from public.jobs where url = 'e/1');
  if got <> 'qualified,attempted,sent,confirmed,interview' then raise exception 'FAIL: events %', got; end if;
  if (select count(*) from public.job_events where job_id = (select id from public.jobs where url = 'e/2')) <> 1 then raise exception 'FAIL: an insert as queued is one event'; end if;
  if (select at from public.job_events where kind = 'confirmed') > now() - interval '59 minutes' then raise exception 'FAIL: confirmed at the receipt''s own time'; end if;
end $$;
begin;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000002';
set local role authenticated;
do $$ begin
  if (select count(*) from public.job_events) <> 1 then raise exception 'FAIL: a member reads % events', (select count(*) from public.job_events); end if;
  begin
    delete from public.job_events;
    if (select count(*) from public.job_events) <> 1 then raise exception 'FAIL: a member removed an event'; end if;
  exception when insufficient_privilege then null;
  end;
end $$;
rollback;
select 'events: all checks passed' as result;
