-- GENESIS (GEN-PANEL): support_reports (20261213140500) isolation, by
-- behaviour, with made-up people only. Member A adds and reads their own
-- report; member B sees none of A's and cannot add one in A's name; neither
-- changes a status or removes a row; anonymous sees nothing; the owner reads
-- every report and sets its status. An exception fails the run.
--   psql -v ON_ERROR_STOP=1 -f loadtest/support-reports.test.sql

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-00000000e001', 'sr-owner@example.test'),
  ('00000000-0000-4000-8000-00000000e002', 'sr-member-a@example.test'),
  ('00000000-0000-4000-8000-00000000e003', 'sr-member-b@example.test')
on conflict do nothing;
insert into public.app_owner (user_id)
  select '00000000-0000-4000-8000-00000000e001' where not exists (select 1 from public.app_owner);
insert into public.members (user_id, email, full_name, status) values
  ('00000000-0000-4000-8000-00000000e002', 'sr-member-a@example.test', 'Member A Example', 'approved'),
  ('00000000-0000-4000-8000-00000000e003', 'sr-member-b@example.test', 'Member B Example', 'approved')
on conflict do nothing;
insert into public.profile (id, user_id, full_name) values
  (1, '00000000-0000-4000-8000-00000000e002', 'Member A Example'),
  (1, '00000000-0000-4000-8000-00000000e003', 'Member B Example')
on conflict (user_id) do nothing;

create or replace function pg_temp.as_user(who uuid) returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', who, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', who::text, true);
  perform set_config('request.headers', '{}', true);
  execute 'set local role authenticated';
end $$;
create or replace function pg_temp.check(ok boolean, what text) returns void
language plpgsql as $$ begin if not coalesce(ok, false) then raise exception 'FAILED: %', what; end if; raise notice 'ok: %', what; end $$;

begin;
select pg_temp.as_user('00000000-0000-4000-8000-00000000e002');
insert into public.support_reports (page, app_version, description, diag) values ('/dashboard', 'test', 'The chart is empty', '{"route":"/dashboard"}');
select pg_temp.check((select count(*) from public.support_reports) = 1, 'member A adds and reads their own report');
select pg_temp.check((select user_id from public.support_reports limit 1) = '00000000-0000-4000-8000-00000000e002', 'the report is A''s by default (app_uid)');
commit;

do $$
declare n int; refused boolean;
begin
  perform pg_temp.as_user('00000000-0000-4000-8000-00000000e003');
  select count(*) into n from public.support_reports;
  perform pg_temp.check(n = 0, 'member B sees none of A''s reports');
  refused := false;
  begin
    insert into public.support_reports (user_id, description) values ('00000000-0000-4000-8000-00000000e002', 'in A''s name');
  exception when insufficient_privilege or check_violation then refused := true;
  end;
  perform pg_temp.check(refused, 'member B cannot add a report in A''s name');
  update public.support_reports set status = 'closed';
  get diagnostics n = row_count;
  perform pg_temp.check(n = 0, 'member B changes nothing');
  refused := false;
  begin
    delete from public.support_reports;
  exception when insufficient_privilege then refused := true;
  end;
  perform pg_temp.check(refused, 'nobody removes a report through the API');
  reset role;
end $$;

do $$
declare n int; refused boolean;
begin
  perform pg_temp.as_user('00000000-0000-4000-8000-00000000e002');
  update public.support_reports set status = 'closed';
  get diagnostics n = row_count;
  perform pg_temp.check(n = 0, 'member A cannot set their report''s status (the owner''s)');
  refused := false;
  begin
    insert into public.support_reports (description, status) values ('closed by me', 'closed');
  exception when insufficient_privilege or check_violation then refused := true;
  end;
  perform pg_temp.check(refused, 'a report is added open only');
  refused := false;
  begin
    insert into public.support_reports (description) values (repeat('x', 2001));
  exception when check_violation then refused := true;
  end;
  perform pg_temp.check(refused, 'a description over 2000 characters is refused');
  reset role;

  refused := false;
  begin
    execute 'set local role anon';
    select count(*) into n from public.support_reports;
  exception when insufficient_privilege then refused := true;
  end;
  reset role;
  perform pg_temp.check(refused, 'anonymous has no access');

  perform pg_temp.as_user((select user_id from public.app_owner limit 1));
  select count(*) into n from public.support_reports;
  perform pg_temp.check(n >= 1, 'the owner reads every report');
  update public.support_reports set status = 'seen' where user_id = '00000000-0000-4000-8000-00000000e002';
  get diagnostics n = row_count;
  perform pg_temp.check(n = 1, 'the owner sets a status');
  reset role;
  perform pg_temp.check(exists (select 1 from storage.buckets where id = 'support' and not public), 'the screenshot bucket is private');
  raise notice 'support-reports: OK';
end $$;
