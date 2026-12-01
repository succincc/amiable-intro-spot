-- Scoped engine credentials, step 1 (20261208110000_engine_identity.sql;
-- docs/ENGINE-CREDENTIALS.md). Run on the whole structure with every
-- migration, AFTER loadtest/sec-isolation.test.sql in the same database
-- (its made-up owner, members A and B, pending person and A's rows).
--
-- Part 1, equivalence with the list empty: production's app_uid() and
--   is_active_member() as they were before the migration (copied here as
--   temporary functions) against the migrated ones, for 5 callers (owner,
--   member, pending, a stranger, anonymous) by 8 headers (none, empty,
--   naming a member, a pending person, the owner, junk, not JSON, an unknown
--   id): 40 of 40 pairs of answers identical; is_engine() false for all;
--   engine_owner() and engine_members() give nobody but the owner anything.
-- Part 2, isolation with one engine listed: a member cannot act as anyone
--   (nor gain anything by being listed); the engine acts only for an approved
--   member or the owner as a person, never with owner rights; the engine
--   naming nobody (or anybody else) reads nothing personal; the allowlist
--   gives it exactly the listed owner-only work and none of the rest.
-- An exception fails the run. Nothing here touches a real database.

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-00000000f0e1', 'sec-engine@example.test'),
  ('00000000-0000-4000-8000-0000000000aa', 'sec-stranger@example.test')
on conflict do nothing;

create or replace function pg_temp.as_user(who uuid, headers text default '{}') returns void
language plpgsql as $$
begin
  if who is null then
    perform set_config('request.jwt.claims', '', true);
    perform set_config('request.jwt.claim.sub', '', true);
    perform set_config('request.headers', headers, true);
    execute 'set local role anon';
  else
    perform set_config('request.jwt.claims', json_build_object('sub', who, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', who::text, true);
    perform set_config('request.headers', headers, true);
    execute 'set local role authenticated';
  end if;
end $$;
create or replace function pg_temp.act(who uuid, act_as text) returns void
language plpgsql as $$
begin
  perform pg_temp.as_user(who, case when act_as is null then '{}' else json_build_object('x-act-as', act_as)::text end);
end $$;
create or replace function pg_temp.check(ok boolean, what text) returns void
language plpgsql as $$ begin if not coalesce(ok, false) then raise exception 'FAILED: %', what; end if; raise notice 'ok: %', what; end $$;

-- Production's two functions before 20261208110000, word for word (security definer as there).
create or replace function pg_temp.app_uid_before()
returns uuid language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  me uuid := auth.uid();
  named text;
begin
  if me is null then
    return null;
  end if;
  begin
    named := nullif(current_setting('request.headers', true), '')::json ->> 'x-act-as';
  exception when others then
    named := null;
  end;
  if named is not null
     and named ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     and exists (select 1 from app_owner where user_id = me) then
    return named::uuid;
  end if;
  return me;
end $$;
create or replace function pg_temp.is_active_member_before()
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from app_owner where user_id = auth.uid())
       or exists (select 1 from members where user_id = auth.uid() and status = 'approved')
$$;

-- ---- Part 1: the list empty, old against new ----------------------------
do $$
declare
  owner uuid := '00000000-0000-4000-8000-00000000f001';
  a uuid := '00000000-0000-4000-8000-00000000f002';
  pending uuid := '00000000-0000-4000-8000-00000000f004';
  stranger uuid := '00000000-0000-4000-8000-0000000000aa';
  callers uuid[] := array[owner, a, pending, stranger, null];
  headers text[] := array['{}', '', json_build_object('x-act-as', a)::text, json_build_object('x-act-as', pending)::text,
                          json_build_object('x-act-as', owner)::text, '{"x-act-as":"junk"}', 'not json',
                          json_build_object('x-act-as', '00000000-0000-4000-8000-0000000000bb')::text];
  who uuid;
  h text;
  same int := 0;
  total int := 0;
  u_old uuid; u_new uuid; m_old boolean; m_new boolean; eng boolean; eo uuid; em int;
begin
  perform pg_temp.check((select count(*) from public.engine_identity) = 0, 'the list starts empty');
  foreach who in array callers loop
    foreach h in array headers loop
      perform pg_temp.as_user(who, h);
      u_old := pg_temp.app_uid_before(); u_new := public.app_uid();
      m_old := pg_temp.is_active_member_before(); m_new := public.is_active_member();
      reset role;
      total := total + 1;
      if u_old is not distinct from u_new and m_old is not distinct from m_new then same := same + 1;
      else raise notice 'differs: caller % header %: app_uid % -> %, active % -> %', coalesce(who::text, 'anonymous'), h, u_old, u_new, m_old, m_new;
      end if;
      if who is not null then
        perform pg_temp.as_user(who, h);
        eng := public.is_engine(); eo := public.engine_owner(); select count(*) into em from public.engine_members();
        reset role;
        perform pg_temp.check(not eng and eo is null and (em = 0 or who = owner), format('list empty: no engine, no owner id, no member list for caller %s', case who when owner then 'owner' when a then 'member' when pending then 'pending' else 'stranger' end) || ' / ' || h);
      end if;
    end loop;
  end loop;
  perform pg_temp.check(total = 40 and same = 40, format('list empty: %s of %s answers of app_uid() and is_active_member() identical to before', same, total));
end $$;

-- ---- Part 2: one engine listed ------------------------------------------
do $$
declare
  owner uuid := '00000000-0000-4000-8000-00000000f001';
  a uuid := '00000000-0000-4000-8000-00000000f002';
  b uuid := '00000000-0000-4000-8000-00000000f003';
  pending uuid := '00000000-0000-4000-8000-00000000f004';
  engine uuid := '00000000-0000-4000-8000-00000000f0e1';
  stranger uuid := '00000000-0000-4000-8000-0000000000aa';
  n int;
  ok boolean;
  t text;
  refused boolean;
begin
  -- Not listed yet: the engine login is a signed-in stranger.
  perform pg_temp.act(engine, a::text);
  perform pg_temp.check(public.app_uid() = engine and not public.is_active_member() and not public.is_engine(), 'not listed: x-act-as ignored, not active');
  select count(*) into n from public.jobs; perform pg_temp.check(n = 0, 'not listed: reads no posting');
  reset role;

  insert into public.engine_identity (login_id, note) values (engine, 'test');

  -- Acts for an approved member, and reaches that member's rows only.
  perform pg_temp.act(engine, a::text);
  perform pg_temp.check(public.app_uid() = a and public.is_active_member() and public.is_engine(), 'listed: acts for an approved member');
  select count(*) into n from public.jobs where user_id = a; perform pg_temp.check(n > 0, 'listed: reaches the member''s postings');
  select count(*) into n from public.jobs where user_id <> a; perform pg_temp.check(n = 0, 'listed: and nobody else''s in that request');
  perform pg_temp.check(not public.is_app_owner(), 'listed: never the owner');
  select count(*) into n from public.members; perform pg_temp.check(n = 0, 'listed: the members table itself stays the owner''s (rows through engine_members only)');
  reset role;
  -- Every person table: the engine acting for B reaches no row of A's (sec-isolation put one in each it could).
  for t in select c.relname from pg_class c
            where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
              and exists (select 1 from pg_attribute x where x.attrelid = c.oid and x.attname = 'user_id' and not x.attisdropped)
              and has_table_privilege('authenticated', c.oid, 'select') loop
    perform pg_temp.act(engine, b::text);
    execute format('select count(*) from public.%I where user_id = $1', t) using a into n;
    reset role;
    if n <> 0 then raise exception 'FAILED: the engine acting for B reads % of A''s rows in %', n, t; end if;
  end loop;
  raise notice 'ok: the engine acting for B reaches no row of A''s in any person table';
  perform pg_temp.act(engine, b::text);
  select count(*) into n from public.jobs where user_id = a; perform pg_temp.check(n = 0, 'listed, acting for B: none of A''s postings');
  select count(*) into n from public.profile where user_id = a; perform pg_temp.check(n = 0, 'listed, acting for B: not A''s profile');
  reset role;

  -- The owner as a person, without owner rights.
  perform pg_temp.act(engine, owner::text);
  perform pg_temp.check(public.app_uid() = owner and public.is_active_member() and not public.is_app_owner(), 'listed: acts for the owner as a person, without owner rights');
  select count(*) into n from public.jobs where user_id = a; perform pg_temp.check(n = 0, 'listed, acting for the owner: none of A''s postings');
  reset role;

  -- Nobody else.
  perform pg_temp.act(engine, pending::text);
  perform pg_temp.check(public.app_uid() = engine and not public.is_active_member(), 'listed: cannot act for a person not approved');
  select count(*) into n from public.jobs; perform pg_temp.check(n = 0, 'listed, naming a pending person: reads nothing');
  reset role;
  perform pg_temp.act(engine, stranger::text);
  perform pg_temp.check(public.app_uid() = engine and not public.is_active_member(), 'listed: cannot act for an unknown id');
  reset role;
  perform pg_temp.act(engine, null);
  perform pg_temp.check(public.app_uid() = engine and not public.is_active_member(), 'listed, naming nobody: is nobody');
  select count(*) into n from public.jobs; perform pg_temp.check(n = 0, 'listed, naming nobody: reads no posting');
  select count(*) into n from public.profile; perform pg_temp.check(n = 0, 'listed, naming nobody: reads no profile');
  reset role;
  perform pg_temp.act(engine, 'not-a-uuid');
  perform pg_temp.check(public.app_uid() = engine and not public.is_active_member(), 'listed: a malformed name is ignored');
  reset role;

  -- Members: nothing new, listed by mistake or not.
  perform pg_temp.act(b, a::text);
  perform pg_temp.check(public.app_uid() = b and not public.is_engine(), 'a member still cannot act as another');
  select count(*) into n from public.jobs where user_id = a; perform pg_temp.check(n = 0, 'a member naming A reads none of A''s postings');
  perform pg_temp.check(public.engine_owner() is null, 'a member is not told the owner''s id');
  select count(*) into n from public.engine_members(); perform pg_temp.check(n = 0, 'a member is not given the member list');
  reset role;
  insert into public.engine_identity (login_id, note) values (b, 'a member listed by mistake');
  perform pg_temp.act(b, a::text);
  perform pg_temp.check(public.app_uid() = b and not public.is_engine(), 'a member listed by mistake is still not an engine and cannot act as another');
  reset role;
  delete from public.engine_identity where login_id = b;
  perform pg_temp.act(owner, a::text);
  perform pg_temp.check(public.app_uid() = a and public.is_app_owner() and not public.is_engine(), 'owner path unchanged with a listed engine');
  reset role;
  perform pg_temp.as_user(null, json_build_object('x-act-as', a)::text);
  perform pg_temp.check(public.app_uid() is null and not public.is_active_member(), 'anonymous with x-act-as: nobody');
  reset role;

  -- The list itself: not reachable through the API.
  perform pg_temp.check(not has_table_privilege('authenticated', 'public.engine_identity', 'select, insert, update, delete')
                        and not has_table_privilege('anon', 'public.engine_identity', 'select, insert, update, delete'), 'the list is not reachable through the API');
  perform pg_temp.check(not has_function_privilege('anon', 'public.is_engine()', 'execute')
                        and not has_function_privilege('anon', 'public.engine_owner()', 'execute')
                        and not has_function_privilege('anon', 'public.engine_members(integer, integer)', 'execute'), 'the new functions are not executable by anonymous visitors');

  -- The allowlist: exactly the listed owner-only work.
  perform pg_temp.act(engine, null);
  perform pg_temp.check(public.engine_owner() = owner, 'allowlist: the engine is told the owner''s id');
  select count(*) into n from public.engine_members(); perform pg_temp.check(n = 2, 'allowlist: the engine lists the two approved members (not the pending person)');
  select count(*) into n from public.engine_members() m where m.user_id = pending; perform pg_temp.check(n = 0, 'allowlist: never a pending person');
  perform pg_temp.check((public.storage_report() ->> 'database_bytes')::bigint > 0, 'allowlist: the engine reads the database''s size');
  insert into public.company_candidates (ats, token, name, careers_url) values ('greenhouse', 'engine-test-co', 'Engine Test Co', 'https://engine-test.example.test/careers') on conflict do nothing;
  select count(*) into n from public.company_candidates where token = 'engine-test-co'; perform pg_temp.check(n = 1, 'allowlist: the engine writes the shared catalogue');
  reset role;
  perform pg_temp.act(engine, a::text);
  ok := public.save_panel_summary('{"engine": true}'::jsonb);
  reset role;
  perform pg_temp.check(ok and (select body ->> 'engine' from public.panel_summary where user_id = a) = 'true', 'allowlist: save_panel_summary writes the acted-for member''s row');
  perform pg_temp.act(engine, null);
  perform pg_temp.check(not public.save_panel_summary('{"x": 1}'::jsonb), 'allowlist: save_panel_summary refused to the engine naming nobody');
  reset role;
  perform pg_temp.act(b, null);
  perform pg_temp.check(not public.save_panel_summary('{"x": 1}'::jsonb), 'save_panel_summary still refused to a member');
  begin
    insert into public.company_candidates (ats, token, name, careers_url) values ('greenhouse', 'member-test-co', 'Member Test Co', 'https://member-test.example.test/careers');
    refused := false;
  exception when others then refused := true;
  end;
  perform pg_temp.check(refused, 'a member still cannot write the shared catalogue');
  begin perform public.storage_report(); refused := false; exception when others then refused := true; end;
  perform pg_temp.check(refused, 'storage_report still refused to a member');
  reset role;
  -- Everything else owner-only stays the owner's: refused to the engine.
  perform pg_temp.act(engine, owner::text);
  begin perform public.admin_overview(); refused := false; exception when others then refused := true; end;
  perform pg_temp.check(refused, 'not allowlisted: admin_overview refused to the engine');
  begin perform public.admin_reset_workspace(a); refused := false; exception when others then refused := true; end;
  perform pg_temp.check(refused, 'not allowlisted: admin_reset_workspace refused to the engine');
  begin perform public.storage_usage(); refused := false; exception when others then refused := true; end;
  perform pg_temp.check(refused, 'not allowlisted: storage_usage refused to the engine');
  reset role;
  delete from public.company_candidates where token = 'engine-test-co';
  delete from public.engine_identity where login_id = engine;
end $$;
select 'engine-identity: ok';
