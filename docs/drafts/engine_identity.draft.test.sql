-- DRAFT test for docs/drafts/engine_identity.draft.sql (run by hand on an isolated database:
-- the full structure, the draft applied, then loadtest/sec-isolation.test.sql, then this).
insert into auth.users (id, email) values ('00000000-0000-4000-8000-00000000f0e1', 'sec-engine@example.test') on conflict do nothing;

create or replace function pg_temp.as_user(who uuid, act_as text default null) returns void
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
  pending uuid := '00000000-0000-4000-8000-00000000f004';
  engine uuid := '00000000-0000-4000-8000-00000000f0e1';
  stranger uuid := '00000000-0000-4000-8000-0000000000aa';
  n int;
begin
  -- The list is empty: the engine login is nobody, exactly as any signed-in stranger is today.
  perform pg_temp.check((select count(*) from public.engine_identity) = 0, 'the list starts empty');
  perform pg_temp.as_user(engine, a::text);
  perform pg_temp.check(public.app_uid() = engine and not public.is_active_member(), 'not listed: x-act-as ignored, not active');
  select count(*) into n from public.jobs; perform pg_temp.check(n = 0, 'not listed: reads no posting');
  reset role;
  -- Unchanged with the list empty: the owner acts for A; a member cannot.
  perform pg_temp.as_user(owner, a::text);
  perform pg_temp.check(public.app_uid() = a and public.is_active_member(), 'owner path unchanged');
  reset role;
  perform pg_temp.as_user(b, a::text);
  perform pg_temp.check(public.app_uid() = b, 'a member cannot act as another');
  reset role;

  insert into public.engine_identity (login_id, note) values (engine, 'test');

  perform pg_temp.as_user(engine, a::text);
  perform pg_temp.check(public.app_uid() = a and public.is_active_member(), 'listed: acts for an approved member');
  select count(*) into n from public.jobs where user_id = a; perform pg_temp.check(n > 0, 'listed: reaches the member''s postings');
  select count(*) into n from public.jobs where user_id <> a; perform pg_temp.check(n = 0, 'listed: and nobody else''s in that request');
  perform pg_temp.check(not public.is_app_owner(), 'listed: never the owner');
  reset role;
  perform pg_temp.check(not has_table_privilege('authenticated', 'public.engine_identity', 'select, insert, update, delete')
                        and not has_table_privilege('anon', 'public.engine_identity', 'select, insert, update, delete'), 'the list is not reachable through the API');
  perform pg_temp.as_user(engine, owner::text);
  perform pg_temp.check(public.app_uid() = owner and public.is_active_member() and not public.is_app_owner(), 'listed: acts for the owner as a person, without owner rights');
  reset role;
  perform pg_temp.as_user(engine, pending::text);
  perform pg_temp.check(public.app_uid() = engine and not public.is_active_member(), 'listed: cannot act for a person not approved');
  select count(*) into n from public.jobs; perform pg_temp.check(n = 0, 'listed, naming a pending person: reads nothing');
  reset role;
  perform pg_temp.as_user(engine, stranger::text);
  perform pg_temp.check(public.app_uid() = engine and not public.is_active_member(), 'listed: cannot act for an unknown id');
  reset role;
  perform pg_temp.as_user(engine, null);
  perform pg_temp.check(public.app_uid() = engine and not public.is_active_member(), 'listed, naming nobody: is nobody');
  select count(*) into n from public.jobs; perform pg_temp.check(n = 0, 'listed, naming nobody: reads nothing');
  reset role;
  perform pg_temp.as_user(engine, 'not-a-uuid');
  perform pg_temp.check(public.app_uid() = engine, 'listed: a malformed name is ignored');
  reset role;
  -- A member still cannot act as another, nor as the engine; being listed gives a member nothing new.
  perform pg_temp.as_user(b, a::text);
  perform pg_temp.check(public.app_uid() = b, 'a member still cannot act as another');
  reset role;
  perform pg_temp.as_user(owner, a::text);
  perform pg_temp.check(public.app_uid() = a and public.is_app_owner(), 'owner path unchanged with a listed engine');
  reset role;
end $$;
select 'engine-identity draft: ok';
