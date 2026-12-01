-- The database-efficiency functions (migration 20261204100000) on the
-- production structure: set_fit_ranks writes fit_rank only, only on the
-- caller's own posting (or, for the owner, the person named by x-act-as, as
-- every engine write is scoped), only queued and never pressed, only inside
-- the bound; a member can never reach another person's postings, a person
-- not approved nor anonymous reaches nothing. text_stamps answers only the
-- caller's own postings, and a text change moves the stamp. An exception
-- fails the run.
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000000a1', 'owner@example.test'),
  ('00000000-0000-4000-8000-0000000000a2', 'member@example.test'),
  ('00000000-0000-4000-8000-0000000000a3', 'pending@example.test');
insert into public.app_owner (user_id) values ('00000000-0000-4000-8000-0000000000a1');
insert into public.members (user_id, email, full_name, status) values
  ('00000000-0000-4000-8000-0000000000a2', 'member@example.test', 'Member Example', 'approved'),
  ('00000000-0000-4000-8000-0000000000a3', 'pending@example.test', 'Pending Example', 'pending');
-- A person's own tables hang from their public.profile row (made at their first sign-in), not from the managed users table.
insert into public.profile (id, user_id, full_name) values
  (1, '00000000-0000-4000-8000-0000000000a1', 'Owner Example'),
  (1, '00000000-0000-4000-8000-0000000000a2', 'Member Example')
on conflict (user_id) do nothing;
insert into public.jobs (url, title, status, score, user_id, submitted_at, description) values
  ('https://example.test/o/q1', 't', 'queued', 8, '00000000-0000-4000-8000-0000000000a1', null, 'Owner text one. Required: Excel.'),
  ('https://example.test/o/q2', 't', 'queued', 8, '00000000-0000-4000-8000-0000000000a1', null, 'Owner text two.'),
  ('https://example.test/o/pressed', 't', 'queued', 8, '00000000-0000-4000-8000-0000000000a1', now(), 'Pressed.'),
  ('https://example.test/o/review', 't', 'review', 8, '00000000-0000-4000-8000-0000000000a1', null, 'In review.'),
  ('https://example.test/m/q1', 't', 'queued', 8, '00000000-0000-4000-8000-0000000000a2', null, 'Member text.'),
  ('https://example.test/p/q1', 't', 'queued', 8, '00000000-0000-4000-8000-0000000000a3', null, 'Pending person text.');

create or replace function pg_temp.as_user(who uuid, act_as text default null) returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', who, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', who::text, true);
  perform set_config('request.headers', case when act_as is null then '{}' else json_build_object('x-act-as', act_as)::text end, true);
  execute 'set local role authenticated';
end $$;
create or replace function pg_temp.ranks(urls text[], v double precision) returns jsonb
language sql as $$ select jsonb_agg(jsonb_build_object('id', j.id, 'fit_rank', v)) from public.jobs j where j.url = any (urls) $$;
create or replace function pg_temp.fit(u text) returns double precision
language sql as $$ select fit_rank from public.jobs where url = u $$;
create or replace function pg_temp.check(ok boolean, what text) returns void
language plpgsql as $$ begin if not coalesce(ok, false) then raise exception 'FAILED: %', what; end if; raise notice 'ok: %', what; end $$;

-- Built as postgres, so the ids are visible; each call then runs as the role named.
create temporary table args as select
  pg_temp.ranks(array['https://example.test/o/q1','https://example.test/o/q2','https://example.test/o/pressed','https://example.test/o/review','https://example.test/m/q1','https://example.test/p/q1'], 1.25) as everyone,
  pg_temp.ranks(array['https://example.test/o/q1'], 9) as out_of_bound,
  pg_temp.ranks(array['https://example.test/m/q1'], -0.5) as member_only;
grant select on args to authenticated, anon;

-- 1. A member: only their own queued posting, whatever ids are sent.
begin;
select pg_temp.as_user('00000000-0000-4000-8000-0000000000a2');
create temporary table r1 as select public.set_fit_ranks((select everyone from args)) as n;
reset role;
select pg_temp.check((select n from r1) = 1, 'a member writes only their own posting (1 of 6 ids sent)');
select pg_temp.check(pg_temp.fit('https://example.test/m/q1') = 1.25, 'the member''s own queued posting is written');
select pg_temp.check(pg_temp.fit('https://example.test/o/q1') is null and pg_temp.fit('https://example.test/p/q1') is null, 'nobody else''s posting is touched by a member');
-- A member naming someone else in x-act-as is still themselves (app_uid: owner only).
select pg_temp.as_user('00000000-0000-4000-8000-0000000000a2', '00000000-0000-4000-8000-0000000000a1');
create temporary table r1b as select public.set_fit_ranks((select everyone from args)) as n;
reset role;
select pg_temp.check((select n from r1b) = 0 and pg_temp.fit('https://example.test/o/q1') is null, 'a member''s x-act-as is ignored: the owner''s postings stay untouched');
rollback;

-- 2. The owner: their own queued, never pressed, never in review; the member's not without x-act-as.
begin;
select pg_temp.as_user('00000000-0000-4000-8000-0000000000a1');
create temporary table r2 as select public.set_fit_ranks((select everyone from args)) as n;
reset role;
select pg_temp.check((select n from r2) = 2, 'the owner writes their own two queued postings');
select pg_temp.check(pg_temp.fit('https://example.test/o/pressed') is null, 'a pressed posting is never written');
select pg_temp.check(pg_temp.fit('https://example.test/o/review') is null, 'a posting not queued is never written');
select pg_temp.check(pg_temp.fit('https://example.test/m/q1') is null, 'the member''s posting is not the owner''s own round');
-- Unchanged values are not written again.
select pg_temp.as_user('00000000-0000-4000-8000-0000000000a1');
create temporary table r2b as select public.set_fit_ranks((select everyone from args)) as n;
reset role;
select pg_temp.check((select n from r2b) = 0, 'an unchanged value is not written again');
-- Out of bound: ignored, not written.
select pg_temp.as_user('00000000-0000-4000-8000-0000000000a1');
create temporary table r2c as select public.set_fit_ranks((select out_of_bound from args)) as n;
reset role;
select pg_temp.check((select n from r2c) = 0 and pg_temp.fit('https://example.test/o/q1') = 1.25, 'a value outside the bound is not written');
-- The owner's round for the member (x-act-as), as the engine's rounds are scoped.
select pg_temp.as_user('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000a2');
create temporary table r2d as select public.set_fit_ranks((select everyone from args)) as n;
reset role;
select pg_temp.check((select n from r2d) = 1 and pg_temp.fit('https://example.test/m/q1') = 1.25, 'the owner acting for the member writes the member''s posting only');
rollback;

-- 3. A person not approved, and anonymous: nothing.
begin;
select pg_temp.as_user('00000000-0000-4000-8000-0000000000a3');
create temporary table r3 as select public.set_fit_ranks((select everyone from args)) as n;
reset role;
select pg_temp.check((select n from r3) = 0 and pg_temp.fit('https://example.test/p/q1') is null, 'a person not approved writes nothing, not even their own');
rollback;
do $$
begin
  set local role anon;
  begin
    perform public.set_fit_ranks('[]'::jsonb);
    raise exception 'FAILED: anon could call set_fit_ranks';
  exception when insufficient_privilege then raise notice 'ok: anon cannot call set_fit_ranks';
  end;
  begin
    perform public.text_stamps(array['queued']);
    raise exception 'FAILED: anon could call text_stamps';
  exception when insufficient_privilege then raise notice 'ok: anon cannot call text_stamps';
  end;
  reset role;
end $$;

-- 4. Too many at once, and not an array: refused.
begin;
select pg_temp.as_user('00000000-0000-4000-8000-0000000000a1');
do $$
begin
  begin
    perform public.set_fit_ranks((select jsonb_agg(jsonb_build_object('id', gen_random_uuid(), 'fit_rank', 0)) from generate_series(1, 5001)));
    raise exception 'FAILED: 5,001 rows accepted';
  exception when program_limit_exceeded then raise notice 'ok: more than 5,000 a call is refused';
  end;
  begin
    perform public.set_fit_ranks('{"id": 1}'::jsonb);
    raise exception 'FAILED: an object accepted';
  exception when invalid_parameter_value then raise notice 'ok: only an array is accepted';
  end;
end $$;
rollback;

-- 5. text_stamps: own postings only; a change of text moves the stamp, nothing else does.
begin;
select pg_temp.as_user('00000000-0000-4000-8000-0000000000a2');
create temporary table s1 as select * from public.text_stamps(array['queued']);
reset role;
select pg_temp.check((select count(*) from s1) = 1 and (select id from s1) = (select id from public.jobs where url = 'https://example.test/m/q1'), 'a member is answered their own posting only');
select pg_temp.as_user('00000000-0000-4000-8000-0000000000a3');
create temporary table s2 as select * from public.text_stamps(array['queued']);
reset role;
select pg_temp.check((select count(*) from s2) = 0, 'a person not approved is answered nothing');
select pg_temp.as_user('00000000-0000-4000-8000-0000000000a1');
create temporary table s3 as select * from public.text_stamps(array['queued']);
reset role;
select pg_temp.check((select count(*) from s3) = 3, 'the owner is answered their own queued postings (pressed included: it is queued)');
rollback;
begin;
select pg_temp.as_user('00000000-0000-4000-8000-0000000000a1');
create temporary table before_stamp as select * from public.text_stamps(array['queued']);
reset role;
commit;
-- A new transaction: a text change is stamped by its own time.
begin;
update public.jobs set fit_rank = 0.5 where url = 'https://example.test/o/q2';
update public.jobs set description = 'Owner text one, changed. Required: SQL.' where url = 'https://example.test/o/q1';
select pg_temp.as_user('00000000-0000-4000-8000-0000000000a1');
create temporary table after_stamp as select * from public.text_stamps(array['queued']);
reset role;
select pg_temp.check((select a.stamp <> b.stamp from after_stamp a join before_stamp b using (id) join public.jobs j on j.id = a.id where j.url = 'https://example.test/o/q1'), 'a change of text moves its stamp');
select pg_temp.check((select a.stamp = b.stamp from after_stamp a join before_stamp b using (id) join public.jobs j on j.id = a.id where j.url = 'https://example.test/o/q2'), 'a write that is not to the text leaves the stamp');
rollback;

-- 6. panel_summary (migration 20261204101000): only the owner's engine writes, for the person it acts for;
--    a person reads only their own row; a member cannot write, not even their own; anonymous reads nothing.
begin;
select pg_temp.as_user('00000000-0000-4000-8000-0000000000a1');
create temporary table p1 as select public.save_panel_summary('{"mine":{"employer_records":3}}'::jsonb) as ok;
reset role;
select pg_temp.as_user('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000a2');
create temporary table p2 as select public.save_panel_summary('{"mine":{"employer_records":1}}'::jsonb) as ok;
reset role;
select pg_temp.as_user('00000000-0000-4000-8000-0000000000a2');
create temporary table p3 as select public.save_panel_summary('{"mine":{"employer_records":999}}'::jsonb) as ok;
create temporary table p4 as select user_id, body from public.panel_summary;
reset role;
select pg_temp.as_user('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000a3');
create temporary table p5 as select public.save_panel_summary('{"mine":{"employer_records":5}}'::jsonb) as ok;
reset role;
select pg_temp.as_user('00000000-0000-4000-8000-0000000000a1');
create temporary table p6 as select user_id from public.panel_summary;
reset role;
select pg_temp.check((select ok from p1) and (select ok from p2), 'the owner''s engine keeps the owner''s row and, acting for the member, the member''s');
select pg_temp.check(not (select ok from p3) and (select (body->'mine'->>'employer_records')::int from public.panel_summary where user_id = '00000000-0000-4000-8000-0000000000a2') = 1, 'a member cannot write a summary, not even their own');
select pg_temp.check((select count(*) from p4) = 1 and (select user_id from p4) = '00000000-0000-4000-8000-0000000000a2', 'a member reads their own row only');
select pg_temp.check(not (select ok from p5) and not exists (select 1 from public.panel_summary where user_id = '00000000-0000-4000-8000-0000000000a3'), 'no row is kept for a person not approved');
select pg_temp.check((select count(*) from p6) = 1, 'the owner reads only their own row too (the member''s is theirs)');
delete from auth.users where id = '00000000-0000-4000-8000-0000000000a2';
select pg_temp.check(not exists (select 1 from public.panel_summary where user_id = '00000000-0000-4000-8000-0000000000a2'), 'a person''s row goes with their login');
rollback;
do $$
begin
  set local role anon;
  begin
    perform 1 from public.panel_summary limit 1;
    raise exception 'FAILED: anon could read panel_summary';
  exception when insufficient_privilege then raise notice 'ok: anon cannot read panel_summary';
  end;
  begin
    perform public.save_panel_summary('{}'::jsonb);
    raise exception 'FAILED: anon could call save_panel_summary';
  exception when insufficient_privilege then raise notice 'ok: anon cannot call save_panel_summary';
  end;
  reset role;
end $$;
select 'dbe security: all checks passed';
