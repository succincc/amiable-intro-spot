-- DRAFT test for docs/drafts/engine_cutover.draft.sql (step 3). Run by hand on
-- an isolated database: the full structure with every migration, then
-- loadtest/sec-isolation.test.sql, then the draft, then this file, then the
-- rollback, then this file's last block again (psql -v phase=rollback).
-- After the draft: the owner's login naming A is the owner, reads none of A's
-- rows and cannot write in A's name; the listed engine still acts for A; a
-- member still cannot; owner rights unchanged. After the rollback: the owner
-- acts for A again (step 1's behaviour).
insert into auth.users (id, email) values ('00000000-0000-4000-8000-00000000f0e1', 'sec-engine@example.test') on conflict do nothing;
insert into public.engine_identity (login_id, note) values ('00000000-0000-4000-8000-00000000f0e1', 'cutover test') on conflict do nothing;

create or replace function pg_temp.act(who uuid, act_as text) returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', who, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', who::text, true);
  perform set_config('request.headers', case when act_as is null then '{}' else json_build_object('x-act-as', act_as)::text end, true);
  execute 'set local role authenticated';
end $$;
create or replace function pg_temp.check(ok boolean, what text) returns void
language plpgsql as $$ begin if not coalesce(ok, false) then raise exception 'FAILED: %', what; end if; raise notice 'ok: %', what; end $$;

do $$
declare
  owner uuid := '00000000-0000-4000-8000-00000000f001';
  a uuid := '00000000-0000-4000-8000-00000000f002';
  b uuid := '00000000-0000-4000-8000-00000000f003';
  engine uuid := '00000000-0000-4000-8000-00000000f0e1';
  n int;
  refused boolean;
begin
  perform pg_temp.act(owner, a::text);
  perform pg_temp.check(public.app_uid() = owner and public.is_app_owner(), 'cut over: the owner naming A is the owner, owner rights kept');
  select count(*) into n from public.jobs where user_id = a; perform pg_temp.check(n = 0, 'cut over: the owner''s login reads none of A''s postings');
  select count(*) into n from public.profile where user_id = a; perform pg_temp.check(n = 0, 'cut over: nor A''s profile');
  begin
    insert into public.jobs (user_id, url, title, company, status) values (a, 'https://cutover.example.test/1', 'x', 'x', 'queued');
    refused := false;
  exception when others then refused := true;
  end;
  perform pg_temp.check(refused, 'cut over: the owner''s login cannot write in A''s name');
  reset role;
  perform pg_temp.act(engine, a::text);
  perform pg_temp.check(public.app_uid() = a and public.is_active_member() and not public.is_app_owner(), 'cut over: the engine still acts for A, without owner rights');
  select count(*) into n from public.jobs where user_id = a; perform pg_temp.check(n > 0, 'cut over: the engine reaches A''s postings');
  reset role;
  perform pg_temp.act(engine, owner::text);
  perform pg_temp.check(public.app_uid() = owner, 'cut over: the engine acts for the owner as a person');
  reset role;
  perform pg_temp.act(b, a::text);
  perform pg_temp.check(public.app_uid() = b, 'cut over: a member still cannot act as another');
  reset role;
end $$;
select 'engine cut-over draft: ok';
