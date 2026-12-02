-- application_evidence (20261205120000): a person keeps and reads only their
-- own evidence, for their own postings; nobody changes or removes a row
-- through the API; rows go with the posting and with the person; anonymous
-- reaches nothing; no reference to the managed users table. Made-up rows.
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000000f1', 'ev-a@example.test'),
  ('00000000-0000-4000-8000-0000000000f2', 'ev-b@example.test') on conflict do nothing;
insert into public.members (user_id, email, full_name, status) values
  ('00000000-0000-4000-8000-0000000000f1', 'ev-a@example.test', 'A', 'approved'),
  ('00000000-0000-4000-8000-0000000000f2', 'ev-b@example.test', 'B', 'approved') on conflict do nothing;
insert into public.profile (id, user_id, full_name) values
  (1, '00000000-0000-4000-8000-0000000000f1', 'A'), (1, '00000000-0000-4000-8000-0000000000f2', 'B') on conflict (user_id) do nothing;
insert into public.jobs (id, user_id, url, title, status) values
  ('00000000-0000-4000-8000-00000000ff01', '00000000-0000-4000-8000-0000000000f1', 'https://example.test/ev/a', 'Role', 'applying'),
  ('00000000-0000-4000-8000-00000000ff02', '00000000-0000-4000-8000-0000000000f2', 'https://example.test/ev/b', 'Role', 'applying');

create function pg_temp.as_user(who uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', who, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', who::text, true);
  perform set_config('request.headers', '{}', true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.fails(sql text) returns boolean language plpgsql as $$
begin execute sql; return false; exception when others then return true; end $$;

-- cl/sec (20261209100000): the engine records evidence as the owner acting for the person (x-act-as);
-- the person's own session may not (checked below and in loadtest/trusted-evidence.test.sql).
insert into auth.users (id, email) values ('00000000-0000-4000-8000-0000000000ee', 'trusted-owner@example.test') on conflict do nothing;
insert into public.app_owner (user_id) select '00000000-0000-4000-8000-0000000000ee' where not exists (select 1 from public.app_owner);
create function pg_temp.as_engine(who uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', (select user_id from public.app_owner limit 1), 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', (select user_id::text from public.app_owner limit 1), true);
  perform set_config('request.headers', json_build_object('x-act-as', who)::text, true);
  execute 'set local role authenticated';
end $$;

begin;
select pg_temp.as_engine('00000000-0000-4000-8000-0000000000f1');
insert into public.application_evidence (job_id, stage, fields, field_count)
  values ('00000000-0000-4000-8000-00000000ff01', 'form', '[{"q":"Will you require sponsorship?","a":"No","t":"choice"}]', 1);
reset role;
select pg_temp.as_user('00000000-0000-4000-8000-0000000000f1');
do $$
begin
  if not pg_temp.fails($q$insert into public.application_evidence (job_id, fields) values ('00000000-0000-4000-8000-00000000ff02', '[]')$q$) then raise exception 'FAIL: evidence kept against another person''s posting'; end if;
  if not pg_temp.fails($q$insert into public.application_evidence (user_id, job_id, fields) values ('00000000-0000-4000-8000-0000000000f2', '00000000-0000-4000-8000-00000000ff02', '[]')$q$) then raise exception 'FAIL: evidence kept in another person''s name'; end if;
  if (select count(*) from public.application_evidence) <> 1 then raise exception 'FAIL: own row not readable'; end if;
  if not pg_temp.fails($q$update public.application_evidence set fields = '[]'$q$) then raise exception 'FAIL: a person can change evidence'; end if;
  if not pg_temp.fails($q$delete from public.application_evidence$q$) then raise exception 'FAIL: a person can remove evidence'; end if;
end $$;
reset role;
do $$ begin
  if (select field_count from public.application_evidence where job_id = '00000000-0000-4000-8000-00000000ff01') is distinct from 1 then raise exception 'FAIL: a person changed or removed evidence'; end if;
end $$;
select pg_temp.as_user('00000000-0000-4000-8000-0000000000f2');
do $$ begin
  if (select count(*) from public.application_evidence) <> 0 then raise exception 'FAIL: another person reads evidence'; end if;
end $$;
reset role;
set local role anon;
do $$ begin
  if not pg_temp.fails('select 1 from public.application_evidence') then raise exception 'FAIL: anonymous reaches evidence'; end if;
end $$;
reset role;
-- with the posting, and with the person
insert into public.application_evidence (user_id, job_id, fields) values ('00000000-0000-4000-8000-0000000000f2', '00000000-0000-4000-8000-00000000ff02', '[]');
delete from public.jobs where id = '00000000-0000-4000-8000-00000000ff02';
delete from auth.users where id = '00000000-0000-4000-8000-0000000000f1';
do $$ begin
  if exists (select 1 from public.application_evidence) then raise exception 'FAIL: evidence outlived its posting or its person'; end if;
  if exists (select 1 from pg_constraint where contype = 'f' and conrelid = 'public.application_evidence'::regclass and confrelid = 'auth.users'::regclass) then raise exception 'FAIL: references the managed users table'; end if;
end $$;
rollback;
select 'application evidence: own rows only, unchangeable, gone with the posting and the person';
