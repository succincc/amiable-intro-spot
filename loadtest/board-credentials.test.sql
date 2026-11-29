-- Job board sign-ins removed and refused (migration 20261130200000), on
-- made-up rows, on the production structure with every migration applied.
-- The migration is run again over rows as an older version left them (the
-- refusal lifted for the seeding only, as it was before the migration):
-- every board row of every person is gone, with its password and session;
-- every other row is exactly as it was; a second run removes nothing; a new
-- board row, or a row moved onto a board's host, is refused for the person,
-- for the service role and for the database's owner; each person still
-- reads and writes only their own; and the host rule agrees with the
-- engine's own list on every host of loadtest/board-hosts.json. An
-- exception fails the run.
--
--   (from the repository's root)
--   psql -d <db> -v ON_ERROR_STOP=1 -f loadtest/board-credentials.test.sql

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000000c1', 'owner-bc@example.test'),
  ('00000000-0000-4000-8000-0000000000c2', 'member-bc@example.test'),
  ('00000000-0000-4000-8000-0000000000c3', 'pending-bc@example.test')
on conflict do nothing;
insert into public.members (user_id, email, full_name, status) values
  ('00000000-0000-4000-8000-0000000000c2', 'member-bc@example.test', 'Member Example', 'approved'),
  ('00000000-0000-4000-8000-0000000000c3', 'pending-bc@example.test', 'Pending Example', 'pending')
on conflict do nothing;

-- 0. The host rule, against the shared fixture.
\set hosts `cat loadtest/board-hosts.json`
select set_config('test.hosts', :'hosts', false) is not null as fixture_read;
do $$
declare
  f jsonb := current_setting('test.hosts')::jsonb;
  h text;
begin
  for h in select jsonb_array_elements_text(f -> 'board') loop
    if not public.is_board_host(h) then raise exception 'FAIL: a board host was not known: %', h; end if;
  end loop;
  for h in select jsonb_array_elements_text(f -> 'not_board') loop
    if public.is_board_host(h) then raise exception 'FAIL: a host that is no board''s was taken for one: %', h; end if;
  end loop;
  if public.is_board_host(null) then raise exception 'FAIL: no host at all was taken for a board'; end if;
end $$;

-- 1. Rows as an older version left them: board sign-ins with passwords and
--    saved sessions for two people, beside their employer-portal sign-ins.
alter table public.site_accounts drop constraint site_accounts_not_a_job_board;
insert into public.site_accounts (user_id, host, email, password, status, note, session_state, session_updated_at) values
  ('00000000-0000-4000-8000-0000000000c1', 'linkedin.com', 'owner-bc@example.test', 'apv1:made-up-sealed-1', 'active', 'connected in settings', null, null),
  ('00000000-0000-4000-8000-0000000000c1', 'indeed.com', 'owner-bc@example.test', '', 'active', 'synced 14 cookies from Chrome', to_jsonb('apv1:made-up-sealed-session'::text), now()),
  ('00000000-0000-4000-8000-0000000000c1', 'https://www.ziprecruiter.com/authn/login', 'owner-bc@example.test', 'made-up-plain', 'failed', null, '{"cookies":[{"name":"made_up","value":"x"}]}'::jsonb, now()),
  ('00000000-0000-4000-8000-0000000000c1', 'www.glassdoor.co.uk', 'owner-bc@example.test', 'apv1:made-up-sealed-2', 'active', null, null, null),
  ('00000000-0000-4000-8000-0000000000c1', 'portal.example.test', 'owner-bc@example.test', 'apv1:made-up-portal-1', 'active', 'added by hand', null, null),
  ('00000000-0000-4000-8000-0000000000c1', 'acmeexample.wd5.myworkdayjobs.com', 'owner-bc@example.test', 'apv1:made-up-portal-2', 'active', null, to_jsonb('apv1:made-up-portal-session'::text), now()),
  ('00000000-0000-4000-8000-0000000000c1', 'monster.wd5.myworkdayjobs.com', 'owner-bc@example.test', 'apv1:made-up-portal-3', 'pending_verification', null, null, null),
  ('00000000-0000-4000-8000-0000000000c2', 'secure.indeed.com', 'member-bc@example.test', 'apv1:made-up-sealed-3', 'active', 'session synced in settings', to_jsonb('apv1:made-up-sealed-session-2'::text), now()),
  ('00000000-0000-4000-8000-0000000000c2', 'MONSTER.COM', 'member-bc@example.test', 'apv1:made-up-sealed-4', 'active', null, null, null),
  ('00000000-0000-4000-8000-0000000000c2', 'notlinkedin.com', 'member-bc@example.test', 'apv1:made-up-portal-4', 'active', null, null, null),
  ('00000000-0000-4000-8000-0000000000c2', 'portal.example.test', 'member-bc@example.test', 'apv1:made-up-portal-5', 'active', null, null, null);

create temporary table kept_before as
  select id, user_id, host, email, password, status, note, session_state, session_updated_at, created_at, last_used_at, job_id
    from public.site_accounts where not public.is_board_host(host);
create temporary table policies_before as
  select policyname, cmd, roles::text, qual, with_check from pg_policies where schemaname = 'public' and tablename = 'site_accounts';
create temporary table grants_before as
  select grantee, privilege_type from information_schema.role_table_grants where table_schema = 'public' and table_name = 'site_accounts';

-- 2. The migration, as it will be published; then once more.
\i supabase/migrations/20261130200000_board_credentials_removed.sql
\i supabase/migrations/20261130200000_board_credentials_removed.sql

do $$
begin
  if exists (select 1 from public.site_accounts where public.is_board_host(host)) then
    raise exception 'FAIL: a board sign-in is still stored';
  end if;
  if exists (select 1 from public.site_accounts where host ~* '(^|[./@])(linkedin|indeed|ziprecruiter|glassdoor|monster)\.(com|co\.uk)([/:]|$)') then
    raise exception 'FAIL: a row on a board''s domain is still stored';
  end if;
  if (select count(*) from public.site_accounts where user_id in ('00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-0000000000c2')) <> 5 then
    raise exception 'FAIL: % of the two people''s rows are left, not their 5 employer-portal sign-ins',
      (select count(*) from public.site_accounts where user_id in ('00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-0000000000c2'));
  end if;
  -- Every other row, of anybody, exactly as it was: nothing gone, nothing changed, nothing new.
  if exists (
    (select id, user_id, host, email, password, status, note, session_state::text, session_updated_at, created_at, last_used_at, job_id from kept_before
     except
     select id, user_id, host, email, password, status, note, session_state::text, session_updated_at, created_at, last_used_at, job_id from public.site_accounts)
    union all
    (select id, user_id, host, email, password, status, note, session_state::text, session_updated_at, created_at, last_used_at, job_id from public.site_accounts
     except
     select id, user_id, host, email, password, status, note, session_state::text, session_updated_at, created_at, last_used_at, job_id from kept_before)
  ) then
    raise exception 'FAIL: a row that is no board''s was removed or changed';
  end if;
  if not exists (select 1 from public.site_accounts where host = 'monster.wd5.myworkdayjobs.com') or not exists (select 1 from public.site_accounts where host = 'notlinkedin.com') then
    raise exception 'FAIL: an employer portal whose name only resembles a board''s was removed';
  end if;
  -- Isolation and grants as they were.
  if exists ((select * from policies_before except select policyname, cmd, roles::text, qual, with_check from pg_policies where schemaname = 'public' and tablename = 'site_accounts')
             union all
             (select policyname, cmd, roles::text, qual, with_check from pg_policies where schemaname = 'public' and tablename = 'site_accounts' except select * from policies_before)) then
    raise exception 'FAIL: the table''s row-level policies changed';
  end if;
  if exists ((select * from grants_before except select grantee, privilege_type from information_schema.role_table_grants where table_schema = 'public' and table_name = 'site_accounts')
             union all
             (select grantee, privilege_type from information_schema.role_table_grants where table_schema = 'public' and table_name = 'site_accounts' except select * from grants_before)) then
    raise exception 'FAIL: the table''s grants changed';
  end if;
  if not (select relrowsecurity from pg_class where oid = 'public.site_accounts'::regclass) then raise exception 'FAIL: row-level security is off'; end if;
end $$;

-- 3. A new board row is refused: for the database's owner, for the service
--    role, and for the person through their own session; and so is moving
--    an employer's row onto a board's host.
do $$ begin
  begin
    insert into public.site_accounts (user_id, host, email, password) values ('00000000-0000-4000-8000-0000000000c1', 'www.linkedin.com', 'owner-bc@example.test', 'made-up');
    raise exception 'FAIL: the owner of the database stored a board sign-in';
  exception when check_violation then null;
  end;
  begin
    update public.site_accounts set host = 'https://secure.indeed.com/auth' where user_id = '00000000-0000-4000-8000-0000000000c1' and host = 'portal.example.test';
    raise exception 'FAIL: a row was moved onto a board''s host';
  exception when check_violation then null;
  end;
end $$;
begin;
set local role service_role;
do $$ begin
  begin
    insert into public.site_accounts (user_id, host, email, password, session_state) values ('00000000-0000-4000-8000-0000000000c2', 'ziprecruiter.com', 'member-bc@example.test', '', '{"cookies":[]}');
    raise exception 'FAIL: the service role stored a board session';
  exception when check_violation then null;
  end;
end $$;
commit;
begin;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000c2';
set local role authenticated;
do $$ begin
  begin
    insert into public.site_accounts (host, email, password) values ('glassdoor.com', 'member-bc@example.test', 'made-up');
    raise exception 'FAIL: a person stored a board sign-in';
  exception when check_violation then null;
  end;
  begin
    insert into public.site_accounts (host, email, password) values ('Monster.co.uk', 'member-bc@example.test', 'made-up');
    raise exception 'FAIL: a person stored a board sign-in under another spelling';
  exception when check_violation then null;
  end;
  -- An employer's portal is stored as before, the person's own.
  insert into public.site_accounts (host, email, password) values ('careers.example.test', 'member-bc@example.test', 'apv1:made-up-portal-6');
  -- 4. Isolation as before: their own rows only, and nobody else's changed.
  if (select count(*) from public.site_accounts) <> 3 then raise exception 'FAIL: a person saw % rows, not their own 3', (select count(*) from public.site_accounts); end if;
  if exists (select 1 from public.site_accounts where user_id <> '00000000-0000-4000-8000-0000000000c2') then raise exception 'FAIL: a person saw another''s sign-in'; end if;
  update public.site_accounts set note = 'changed by another' where user_id = '00000000-0000-4000-8000-0000000000c1';
  delete from public.site_accounts where user_id = '00000000-0000-4000-8000-0000000000c1';
end $$;
commit;
do $$ begin
  if (select count(*) from public.site_accounts where user_id = '00000000-0000-4000-8000-0000000000c1') <> 3 then raise exception 'FAIL: a person removed another''s sign-ins'; end if;
  if exists (select 1 from public.site_accounts where user_id = '00000000-0000-4000-8000-0000000000c1' and note = 'changed by another') then raise exception 'FAIL: a person changed another''s sign-in'; end if;
end $$;
begin;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000c3';
set local role authenticated;
do $$ begin
  if (select count(*) from public.site_accounts) <> 0 then raise exception 'FAIL: a person not approved saw sign-ins'; end if;
end $$;
commit;
begin;
set local role anon;
do $$ begin
  begin
    perform count(*) from public.site_accounts;
    raise exception 'FAIL: nobody signed in read the sign-ins';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.is_board_host('linkedin.com');
    raise exception 'FAIL: nobody signed in was answered by the host rule';
  exception when insufficient_privilege then null;
  end;
end $$;
commit;

-- 5. The record of what a board's own search answered (migration
--    20261130200500): the person's own, counts only, one of the answers it knows.
begin;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000c2';
set local role authenticated;
insert into public.board_search_log (board, outcome, http_status, calls) values ('ziprecruiter', 'refused', 403, 1);
insert into public.board_search_log (board, outcome, http_status, calls, postings, employers, ms) values ('ziprecruiter', 'answered', 200, 4, 17, 6, 2100);
do $$ begin
  begin
    insert into public.board_search_log (board, outcome) values ('linkedin', 'answered');
    raise exception 'FAIL: a search was recorded for a board that has none';
  exception when check_violation then null;
  end;
  begin
    insert into public.board_search_log (board, outcome) values ('ziprecruiter', 'applied');
    raise exception 'FAIL: an answer the search cannot give was recorded';
  exception when check_violation then null;
  end;
  begin
    update public.board_search_log set outcome = 'answered' where outcome = 'refused';
    raise exception 'FAIL: a recorded answer was rewritten';
  exception when insufficient_privilege then null;
  end;
end $$;
commit;
begin;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000c1';
set local role authenticated;
do $$ begin
  if (select count(*) from public.board_search_log) <> 0 then raise exception 'FAIL: a person saw another''s search record'; end if;
end $$;
commit;
-- The wider ways and the fifth board are kept; anything else still is not.
insert into public.jobs (id, user_id, url, title, company, status, ats) values
  ('00000000-0000-4000-8000-00000000c001', '00000000-0000-4000-8000-0000000000c2', 'https://www.glassdoor.com/job-listing/made-up-1', 'Clerk', 'Example Co', 'queued', 'glassdoor')
on conflict do nothing;
insert into public.board_routes (user_id, job_id, board, route, via, dest_ats)
  values ('00000000-0000-4000-8000-0000000000c2', '00000000-0000-4000-8000-00000000c001', 'glassdoor', 'direct', 'employer_tenant', 'greenhouse');
update public.board_routes set via = 'posting_text' where job_id = '00000000-0000-4000-8000-00000000c001';
update public.board_routes set via = 'employer_posting_near' where job_id = '00000000-0000-4000-8000-00000000c001';
do $$ begin
  begin
    update public.board_routes set via = 'board_page' where job_id = '00000000-0000-4000-8000-00000000c001';
    raise exception 'FAIL: a way that is none of the known ones was kept';
  exception when check_violation then null;
  end;
  begin
    update public.board_routes set board = 'craigslist' where job_id = '00000000-0000-4000-8000-00000000c001';
    raise exception 'FAIL: a board not among the five was kept';
  exception when check_violation then null;
  end;
end $$;

select 'board credentials: all checks passed' as result;
