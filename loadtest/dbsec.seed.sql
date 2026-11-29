-- Made-up people and rows for the database security test
-- (loadtest/dbsec.test.sql), put in BEFORE the corrective migration
-- 20261130160000 so that what the old audit function returned can be kept
-- and compared with what the corrected one returns: an owner, two approved
-- members, one person whose access is still pending. Every text column the
-- audit reads holds words written to break a statement put together from
-- them (quotes, comment marks, statement ends, parameter marks, schema
-- names). Nothing here is a real person, employer or answer.
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000000a1', 'owner@example.test'),
  ('00000000-0000-4000-8000-0000000000a2', 'member-a@example.test'),
  ('00000000-0000-4000-8000-0000000000a3', 'member-b@example.test'),
  ('00000000-0000-4000-8000-0000000000a4', 'pending@example.test');
insert into public.app_owner (user_id) values ('00000000-0000-4000-8000-0000000000a1');
insert into public.members (user_id, email, full_name, status) values
  ('00000000-0000-4000-8000-0000000000a2', 'member-a@example.test', 'Member A', 'approved'),
  ('00000000-0000-4000-8000-0000000000a3', 'member-b@example.test', 'Member B', 'approved'),
  ('00000000-0000-4000-8000-0000000000a4', 'pending@example.test', 'Pending P', 'pending');
insert into public.profile (id, user_id, full_name, email, citizenship, state) values
  (1, '00000000-0000-4000-8000-0000000000a1', 'Owner O', 'owner@example.test', null, null),
  (1, '00000000-0000-4000-8000-0000000000a2', $h$A'); drop table public.jobs; --$h$, 'member-a@example.test', $h$x' or '1'='1$h$, $h$NJ'; delete from public.answers; --$h$),
  (1, '00000000-0000-4000-8000-0000000000a3', 'Member B', 'member-b@example.test', null, null),
  (1, '00000000-0000-4000-8000-0000000000a4', 'Pending P', 'pending@example.test', null, null);
insert into public.jobs (url, title, company, status, help_reason, applied_at, attempts, user_id) values
  ('a/1', $h$Clerk'; drop table public.profile; --$h$, $h$Acme'); delete from public.jobs where ''='$h$, 'applied', null, now() - interval '2 days', 1, '00000000-0000-4000-8000-0000000000a2'),
  ('a/2', 't', $h$$1; select pg_sleep(0); --$h$, 'needs_help', 'unconfirmed', null, 1, '00000000-0000-4000-8000-0000000000a2'),
  ('b/1', 't', 'Beta Foods', 'applied', null, now() - interval '2 days', 1, '00000000-0000-4000-8000-0000000000a3'),
  ('b/2', 't', 'Gamma Co', 'needs_help', 'unconfirmed', null, 1, '00000000-0000-4000-8000-0000000000a3'),
  ('p/1', 't', 'Delta Co', 'applied', null, now() - interval '2 days', 1, '00000000-0000-4000-8000-0000000000a4');
insert into public.answers (q_key, question, answer, confirmed, generated, last_used, user_id, created_at) values
  ($h$have you ever worked for acme'); delete from public.jobs where ''='$h$, $h$Have you ever worked for Acme'); delete from public.jobs where ''='?$h$,
     $h$No'); update public.profile set full_name = 'changed' where ('1'='1$h$, true, false, null, '00000000-0000-4000-8000-0000000000a2', now() - interval '9 days'),
  ('why here', $h$Why here? '||(select string_agg(email, ',') from auth.users)||'$h$, $h$'; grant all on public.past_application_audit to anon; --$h$,
     true, true, now() - interval '2 days' + interval '3 minutes', '00000000-0000-4000-8000-0000000000a2', now() - interval '5 days'),
  ('$1 $2 %s %I %L', $h$$1 $2 %s %I %L; select public.audit_past_applications()$h$, $h$format('%s', 'x')$h$,
     true, true, now() - interval '2 days', '00000000-0000-4000-8000-0000000000a2', now() - interval '5 days'),
  ('have you ever worked for beta foods', 'Have you ever worked for Beta Foods?', 'No', true, false, null, '00000000-0000-4000-8000-0000000000a3', now() - interval '9 days');

-- What the function as it stood returned for each member, kept for the
-- comparison (the audit rows themselves, without the time they were built).
create table public.dbsec_before (who uuid, ret jsonb, audit jsonb);
do $$
declare u uuid; r jsonb; a jsonb;
begin
  foreach u in array array['00000000-0000-4000-8000-0000000000a2', '00000000-0000-4000-8000-0000000000a3']::uuid[] loop
    perform set_config('request.jwt.claim.sub', u::text, true);
    set local role authenticated;
    r := public.audit_past_applications();
    reset role;
    select coalesce(jsonb_agg(to_jsonb(x) - 'built_at' - 'id' order by x.job_id), '[]') into a from public.past_application_audit x where x.user_id = u;
    insert into public.dbsec_before values (u, r, a);
  end loop;
  perform set_config('request.jwt.claim.sub', '', true);
  delete from public.past_application_audit;
  -- The old function, given these words: nothing but its own list moved.
  -- (No stored value was ever part of the statement it put together.)
  if to_regclass('public.jobs') is null or to_regclass('public.profile') is null or to_regclass('public.answers') is null
     or (select count(*) from public.jobs) <> 5 or (select count(*) from public.answers) <> 4 or (select count(*) from public.profile) <> 4
     or exists (select 1 from public.profile where full_name = 'changed')
     or has_table_privilege('anon', 'public.past_application_audit', 'select') then
    raise exception 'FAIL: the old audit function was steered by a stored value';
  end if;
end $$;
