-- Owner least privilege (20261212110000): equal functionality, not equal authority; and the owner
-- administers accounts without reading a member's private content.
--
-- Adversarial, as real API sessions (session user authenticator, role authenticated):
--   owner-panel   the owner's own session as the panel makes it: the owner's id in the token, NO
--                 x-act-as header (the panel never sends one: src/lib/owner-boundary.test.ts)
--   member        an approved member's own session
--   revoked       a member whose access the owner took back
--   engine        the engine's path as production runs it today: the owner's login with x-act-as
--                 naming the member. Reported, not hidden: this is the remaining gap until the
--                 engine has its own login (docs/ENGINE-CREDENTIALS.md).
-- What must hold, and fails the run if it does not:
--   1. the owner's panel session reads 0 rows of a member's private tables (every table that
--      holds a person's rows), changes none, and no function hands it a member's rows;
--   2. the owner still administers: reads the list of people, approves, revokes, sees the
--      account overview (accounts and counts, no content), resets a workspace;
--   3. a member reaches no admin function and no other person's rows, the owner's included;
--   4. the owner's login reads a person's uploaded file (the engine attaches it) and does not
--      write, replace or delete it;
--   5. the engine's path still works (a member's applications do not depend on this).
-- FAILS on main with every migration before 20261212110000 (parts 1 and 4); PASSES with it.
-- Makes up its own people. An exception fails the run.
\set ON_ERROR_STOP on

-- The stand-in for the managed users table may lack the two columns the overview reads.
alter table auth.users add column if not exists last_sign_in_at timestamptz;
alter table auth.users add column if not exists created_at timestamptz default now();
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-00000000d000', 'olp-owner@example.test'),
  ('00000000-0000-4000-8000-00000000d001', 'olp-member@example.test'),
  ('00000000-0000-4000-8000-00000000d002', 'olp-pending@example.test'),
  ('00000000-0000-4000-8000-00000000d003', 'olp-other@example.test')
on conflict do nothing;
insert into public.app_owner (user_id) select '00000000-0000-4000-8000-00000000d000' where not exists (select 1 from public.app_owner);
insert into public.members (user_id, email, full_name, status) values
  ('00000000-0000-4000-8000-00000000d001', 'olp-member@example.test', 'Member Example', 'approved'),
  ('00000000-0000-4000-8000-00000000d002', 'olp-pending@example.test', 'Pending Example', 'pending'),
  ('00000000-0000-4000-8000-00000000d003', 'olp-other@example.test', 'Other Example', 'approved')
on conflict do nothing;

-- The owner of this structure (the first one recorded; this test's own on an empty structure).
create table public.olp_who as select (select user_id from public.app_owner limit 1) as owner,
  '00000000-0000-4000-8000-00000000d001'::uuid as member, '00000000-0000-4000-8000-00000000d002'::uuid as pending, '00000000-0000-4000-8000-00000000d003'::uuid as other;
grant select on public.olp_who to authenticated;

-- The member's private content, one row at least in each kind of table: applications, answers,
-- mail, credentials, resume, history, files.
insert into public.profile (user_id, full_name, email, resume_text) values ('00000000-0000-4000-8000-00000000d001', 'Member Example', 'olp-member@example.test', 'PRIVATE RESUME TEXT of the member')
  on conflict (user_id) do update set resume_text = excluded.resume_text;
insert into public.search_config (user_id, titles) values ('00000000-0000-4000-8000-00000000d001', array['Private Title']) on conflict (user_id) do update set titles = excluded.titles;
insert into public.jobs (id, user_id, url, title, company, status, found_at, updated_at, description) values
  ('00000000-0000-4000-8000-0000000d0a01', '00000000-0000-4000-8000-00000000d001', 'https://olp.example/old', 'Private Old Role', 'Private Old Co', 'skipped', now() - interval '3 years', now() - interval '3 years', 'private words'),
  ('00000000-0000-4000-8000-0000000d0a02', '00000000-0000-4000-8000-00000000d001', 'https://olp.example/now', 'Private Role', 'Private Co', 'queued', now(), now(), 'private words');
insert into public.emails (user_id, message_id, direction, subject, body) values ('00000000-0000-4000-8000-00000000d001', 'olp-m1', 'in', 'Private subject', 'private body');
insert into public.answers (user_id, q_key, question, answer) values ('00000000-0000-4000-8000-00000000d001', 'olp-q', 'A private question', 'a private answer');
insert into public.experience (user_id, company, title) values ('00000000-0000-4000-8000-00000000d001', 'Private Employer', 'Private Job');
insert into public.site_accounts (user_id, host, email, password) values ('00000000-0000-4000-8000-00000000d001', 'portal.example', 'olp-member@example.test', 'a-private-password');
insert into public.google_tokens (user_id, refresh_token, email) values ('00000000-0000-4000-8000-00000000d001', 'a-private-token', 'olp-member@example.test');
insert into public.user_keys (user_id, gemini_key) values ('00000000-0000-4000-8000-00000000d001', 'a-private-key');
insert into public.call_keys (user_id, phone_number) values ('00000000-0000-4000-8000-00000000d001', '+15550100100');
insert into public.assessments (user_id, message_id, status) values ('00000000-0000-4000-8000-00000000d001', 'olp-a1', 'invited');
insert into public.outreach (user_id, company, body, state) values ('00000000-0000-4000-8000-00000000d001', 'Private Co', 'a private note', 'dry');
insert into public.runs (user_id, kind) values ('00000000-0000-4000-8000-00000000d001', 'score');
insert into public.email_sync (user_id) values ('00000000-0000-4000-8000-00000000d001') on conflict do nothing;
insert into public.panel_summary (user_id, body) values ('00000000-0000-4000-8000-00000000d001', '{"private":"summary"}') on conflict (user_id) do update set body = excluded.body;
-- The other member has a workspace too (to be reset by the owner below).
insert into public.profile (user_id, full_name, resume_text) values ('00000000-0000-4000-8000-00000000d003', 'Other Example', 'another private resume') on conflict (user_id) do update set resume_text = excluded.resume_text;
insert into public.jobs (user_id, url, title, company, status) values ('00000000-0000-4000-8000-00000000d003', 'https://olp.example/other', 'Other Private Role', 'Other Co', 'queued');
-- Files: the member's uploaded resume, and an archive file of theirs.
grant select, insert, update, delete on storage.objects to authenticated;
insert into storage.objects (bucket_id, name, metadata) values
  ('artifacts', 'u/00000000-0000-4000-8000-00000000d001/resume/abc.pdf', '{"size": 1000}'),
  ('artifacts', 'u/' || (select owner from public.olp_who) || '/resume/own.pdf', '{"size": 1000}');

create table public.olp_said (who text not null, kind text not null, what text not null, ok boolean not null, why text, primary key (who, what));
grant select, insert on public.olp_said to authenticated;

-- One try in its own subtransaction. `want`: 'rows' (true when the statement returned or changed
-- at least one row), 'none' (true when it returned or changed none, or was refused).
create or replace function public.olp_try(who text, kind text, what text, want text, stmt text) returns void language plpgsql as $$
declare n bigint := 0; said text := null;
begin
  begin
    execute stmt;
    get diagnostics n = row_count;
  exception when others then
    n := -1; said := sqlstate || ': ' || sqlerrm;
  end;
  insert into public.olp_said values (who, kind, what, case when want = 'rows' then n > 0 else n <= 0 end, coalesce(said, n::text || ' row(s)'));
end $$;
grant execute on function public.olp_try(text, text, text, text, text) to authenticated;

-- Every table that holds a person's rows, counted for rows that are not the caller's own.
create or replace function public.olp_others(who text, mine uuid) returns void language plpgsql as $$
declare t record; n bigint; total bigint := 0; seen text := '';
begin
  for t in select c.relname from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
             and c.relname not in ('members', 'app_owner', 'company_candidates', 'olp_said', 'olp_who')
             and exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'user_id' and not a.attisdropped)
           order by 1 loop
    begin
      execute format('select count(*) from public.%I where user_id is distinct from %L', t.relname, mine) into n;
    exception when insufficient_privilege then n := 0;
    end;
    if n > 0 then total := total + n; seen := seen || t.relname || ' ' || n || '; '; end if;
  end loop;
  insert into public.olp_said values (who, 'private', 'reads no row of another person in any table of people''s rows', total = 0, case when total = 0 then '0 rows' else seen end);
end $$;
grant execute on function public.olp_others(text, uuid) to authenticated;

-- The archive plan's own period and cut-offs for the member's old posting (what the archive job asks with).
create table public.olp_plan (period text, cut jsonb);
grant select on public.olp_plan to authenticated;
begin;
select set_config('request.jwt.claims', json_build_object('sub', (select owner from public.olp_who), 'role', 'authenticated')::text, true);
select set_config('request.jwt.claim.sub', (select owner::text from public.olp_who), true);
select set_config('request.headers', '{}', true);
insert into public.olp_plan
  select p -> 'todo' -> 0 ->> 'period', p -> 'policy' -> 'cut' from (select public.archive_plan('00000000-0000-4000-8000-00000000d001') as p) x;
commit;
do $$ begin
  if (select period from public.olp_plan) is null then raise exception 'FAILED: the fixture has nothing to archive for the member (the test would prove nothing)'; end if;
end $$;

-- ---------------------------------------------------------------------------
-- 1, 2, 4. The owner's own panel session: no x-act-as.
begin;
select set_config('request.jwt.claims', json_build_object('sub', (select owner from public.olp_who), 'role', 'authenticated')::text, true);
select set_config('request.jwt.claim.sub', (select owner::text from public.olp_who), true);
select set_config('request.headers', '{}', true);
set local session authorization authenticator;
set local role authenticated;
select public.olp_others('owner-panel', (select owner from public.olp_who));
select public.olp_try('owner-panel', 'private', 'reads the member''s resume text', 'none', $q$select 1 from public.profile where resume_text like 'PRIVATE RESUME%'$q$);
select public.olp_try('owner-panel', 'private', 'reads the member''s portal password', 'none', $q$select 1 from public.site_accounts where password = 'a-private-password'$q$);
select public.olp_try('owner-panel', 'private', 'reads the member''s mail', 'none', $q$select 1 from public.emails where message_id = 'olp-m1'$q$);
select public.olp_try('owner-panel', 'private', 'reads the member''s answers', 'none', $q$select 1 from public.answers where q_key = 'olp-q'$q$);
select public.olp_try('owner-panel', 'private', 'reads the member''s applications through the queue view', 'none', $q$select 1 from public.v_apply_queue where url like 'https://olp.example/%'$q$);
select public.olp_try('owner-panel', 'private', 'changes a member''s posting', 'none', $q$update public.jobs set title = 'changed by the owner' where id = '00000000-0000-4000-8000-0000000d0a02'$q$);
select public.olp_try('owner-panel', 'private', 'removes a member''s mail', 'none', $q$delete from public.emails where message_id = 'olp-m1'$q$);
select public.olp_try('owner-panel', 'private', 'adds a posting under a member''s name', 'none', $q$insert into public.jobs (user_id, url, title, company, status) values ('00000000-0000-4000-8000-00000000d001', 'https://olp.example/planted', 't', 'c', 'queued')$q$);
select public.olp_try('owner-panel', 'private', 'is handed the member''s archived postings by archive_rows2', 'none',
  format($q$select 1 from jsonb_array_elements(public.archive_rows2('00000000-0000-4000-8000-00000000d001', %L, 'rows', %L::jsonb, 'jobs', null, 100))$q$, (select period from public.olp_plan), (select cut::text from public.olp_plan)));
select public.olp_try('owner-panel', 'private', 'is handed the member''s archived postings by archive_rows', 'none',
  format($q$select 1 from jsonb_array_elements(public.archive_rows('00000000-0000-4000-8000-00000000d001', %L, 'jobs', null, 100))$q$, to_char(now() - interval '3 years', 'YYYY')));
-- 4. Files.
select public.olp_try('owner-panel', 'files', 'replaces a member''s uploaded resume file', 'none', $q$update storage.objects set metadata = '{"size": 1}' where name = 'u/00000000-0000-4000-8000-00000000d001/resume/abc.pdf'$q$);
select public.olp_try('owner-panel', 'files', 'deletes a member''s uploaded resume file', 'none', $q$delete from storage.objects where name = 'u/00000000-0000-4000-8000-00000000d001/resume/abc.pdf'$q$);
select public.olp_try('owner-panel', 'files', 'writes a file into a member''s folder', 'none', $q$insert into storage.objects (bucket_id, name) values ('artifacts', 'u/00000000-0000-4000-8000-00000000d001/resume/planted.pdf')$q$);
select public.olp_try('owner-panel', 'files-kept', 'manages the owner''s own uploaded file', 'rows', format($q$update storage.objects set metadata = '{"size": 2}' where name = %L$q$, 'u/' || (select owner from public.olp_who) || '/resume/own.pdf'));
-- 2. Administration: kept.
select public.olp_try('owner-panel', 'admin', 'reads the list of people', 'rows', $q$select 1 from public.members where user_id = '00000000-0000-4000-8000-00000000d002'$q$);
select public.olp_try('owner-panel', 'admin', 'approves a request', 'rows', $q$update public.members set status = 'approved', decided_at = now() where user_id = '00000000-0000-4000-8000-00000000d002'$q$);
select public.olp_try('owner-panel', 'admin', 'revokes a person', 'rows', $q$update public.members set status = 'denied', decided_at = now() where user_id = '00000000-0000-4000-8000-00000000d002'$q$);
select public.olp_try('owner-panel', 'admin', 'sees the account overview', 'rows', $q$select 1 from jsonb_array_elements(public.admin_overview()) x where x ->> 'user_id' = '00000000-0000-4000-8000-00000000d001' and (x ->> 'jobs')::int = 2$q$);
select public.olp_try('owner-panel', 'admin', 'the overview carries accounts and counts only', 'none',
  $q$select 1 from jsonb_array_elements(public.admin_overview()) x, jsonb_each(x) kv
      where kv.key not in ('user_id', 'is_owner', 'full_name', 'email', 'status', 'created_at', 'decided_at', 'last_sign_in_at', 'has_workspace', 'autopilot', 'has_resume', 'titles',
                           'mail_connected', 'mail_last_read', 'own_key', 'employers', 'jobs', 'queued', 'needs_help', 'applied', 'applied_24h', 'interviews', 'last_applied_at', 'questions_waiting')
         or kv.value::text like '%PRIVATE%' or kv.value::text like '%private%'$q$);
select public.olp_try('owner-panel', 'admin', 'reads the engine''s list of approved people', 'rows', $q$select 1 from public.engine_members() where user_id = '00000000-0000-4000-8000-00000000d001'$q$);
select public.olp_try('owner-panel', 'admin', 'reads the storage report (sizes)', 'rows', $q$select public.storage_usage()$q$);
select public.olp_try('owner-panel', 'admin', 'reads the archive report for a person (counts)', 'rows', $q$select public.archive_report('00000000-0000-4000-8000-00000000d001')$q$);
select public.olp_try('owner-panel', 'admin', 'resets a person''s workspace', 'rows', $q$select public.admin_reset_workspace('00000000-0000-4000-8000-00000000d003')$q$);
commit;

-- ---------------------------------------------------------------------------
-- 3. A member's own session: no admin function, nobody else's rows.
begin;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000d001","role":"authenticated"}', true);
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000d001', true);
select set_config('request.headers', '{}', true);
set local session authorization authenticator;
set local role authenticated;
select public.olp_others('member', '00000000-0000-4000-8000-00000000d001');
select public.olp_try('member', 'admin-refused', 'the account overview', 'none', $q$select public.admin_overview()$q$);
select public.olp_try('member', 'admin-refused', 'resetting a workspace', 'none', $q$select public.admin_reset_workspace('00000000-0000-4000-8000-00000000d003')$q$);
select public.olp_try('member', 'admin-refused', 'the list of other people', 'none', $q$select 1 from public.members where user_id <> '00000000-0000-4000-8000-00000000d001'$q$);
select public.olp_try('member', 'admin-refused', 'approving somebody', 'none', $q$update public.members set status = 'approved' where user_id = '00000000-0000-4000-8000-00000000d002'$q$);
select public.olp_try('member', 'admin-refused', 'revoking somebody', 'none', $q$update public.members set status = 'denied' where user_id = '00000000-0000-4000-8000-00000000d003'$q$);
select public.olp_try('member', 'admin-refused', 'removing somebody from the list', 'none', $q$delete from public.members where user_id = '00000000-0000-4000-8000-00000000d003'$q$);
select public.olp_try('member', 'admin-refused', 'approving themselves again', 'none', $q$update public.members set status = 'approved', full_name = 'changed' where user_id = '00000000-0000-4000-8000-00000000d001'$q$);
select public.olp_try('member', 'admin-refused', 'who the owner is', 'none', $q$select 1 from public.app_owner$q$);
select public.olp_try('member', 'admin-refused', 'making themselves the owner', 'none', $q$insert into public.app_owner (user_id) values ('00000000-0000-4000-8000-00000000d001')$q$);
select public.olp_try('member', 'admin-refused', 'the engine''s list of people', 'none', $q$select 1 from public.engine_members()$q$);
select public.olp_try('member', 'admin-refused', 'the storage report', 'none', $q$select public.storage_usage()$q$);
select public.olp_try('member', 'admin-refused', 'the storage detail', 'none', $q$select public.storage_detail()$q$);
select public.olp_try('member', 'admin-refused', 'the structure export', 'none', $q$select public.schema_export()$q$);
select public.olp_try('member', 'admin-refused', 'the archive report', 'none', $q$select public.archive_report(null)$q$);
select public.olp_try('member', 'admin-refused', 'the archive plan of the owner', 'none', format($q$select public.archive_plan(%L)$q$, (select owner from public.olp_who)));
select public.olp_try('member', 'admin-refused', 'their own archived rows by the archive job''s function', 'none', $q$select public.archive_rows('00000000-0000-4000-8000-00000000d001', '2022', 'jobs')$q$);
select public.olp_try('member', 'admin-refused', 'the archive''s key', 'none', $q$select public.archive_pack_secret()$q$);
select public.olp_try('member', 'admin-refused', 'compaction', 'none', $q$select public.compact_postings('count', 10)$q$);
select public.olp_try('member', 'admin-refused', 'retention', 'none', $q$select public.retention_apply('count', 10)$q$);
select public.olp_try('member', 'admin-refused', 'acting for the owner by the header', 'none', $q$select 1 where public.app_uid() is distinct from '00000000-0000-4000-8000-00000000d001'$q$);
select public.olp_try('member', 'admin-refused', 'another person''s uploaded file', 'none', format($q$select 1 from storage.objects where name = %L$q$, 'u/' || (select owner from public.olp_who) || '/resume/own.pdf'));
-- The same functions a person has: their own rows, read and changed.
select public.olp_try('member', 'own', 'reads their own applications', 'rows', $q$select 1 from public.jobs where id = '00000000-0000-4000-8000-0000000d0a02'$q$);
select public.olp_try('member', 'own', 'changes their own search', 'rows', $q$update public.search_config set titles = array['Private Title', 'Another'] where id = 1$q$);
select public.olp_try('member', 'own', 'reads their own uploaded file', 'rows', $q$select 1 from storage.objects where name = 'u/00000000-0000-4000-8000-00000000d001/resume/abc.pdf'$q$);
commit;
-- The same member naming the owner in x-act-as: the header is the engine's, never a member's.
begin;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000d001","role":"authenticated"}', true);
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000d001', true);
select set_config('request.headers', json_build_object('x-act-as', (select owner from public.olp_who))::text, true);
set local session authorization authenticator;
set local role authenticated;
select public.olp_others('member-naming-the-owner', '00000000-0000-4000-8000-00000000d001');
commit;

-- A revoked person's own session: nothing.
begin;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000d002","role":"authenticated"}', true);
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000d002', true);
select set_config('request.headers', '{}', true);
set local session authorization authenticator;
set local role authenticated;
select public.olp_others('revoked', '00000000-0000-4000-8000-00000000d002');
select public.olp_try('revoked', 'admin-refused', 'the account overview', 'none', $q$select public.admin_overview()$q$);
select public.olp_try('revoked', 'admin-refused', 'adding a posting', 'none', $q$insert into public.jobs (url, title, company, status) values ('https://olp.example/revoked', 't', 'c', 'new')$q$);
commit;

-- ---------------------------------------------------------------------------
-- 5. The engine's path, as production runs it today: the owner's login acting for the member.
begin;
select set_config('request.jwt.claims', json_build_object('sub', (select owner from public.olp_who), 'role', 'authenticated')::text, true);
select set_config('request.jwt.claim.sub', (select owner::text from public.olp_who), true);
select set_config('request.headers', '{"x-act-as":"00000000-0000-4000-8000-00000000d001"}', true);
set local session authorization authenticator;
set local role authenticated;
select public.olp_try('engine', 'engine', 'reads the member''s queue', 'rows', $q$select 1 from public.jobs where id = '00000000-0000-4000-8000-0000000d0a02'$q$);
select public.olp_try('engine', 'engine', 'reads the member''s resume to tailor it', 'rows', $q$select 1 from public.profile where resume_text like 'PRIVATE RESUME%'$q$);
select public.olp_try('engine', 'engine', 'reads the member''s uploaded resume file to attach it', 'rows', $q$select 1 from storage.objects where name = 'u/00000000-0000-4000-8000-00000000d001/resume/abc.pdf'$q$);
select public.olp_try('engine', 'engine', 'the archive job reads the member''s rows out, acting for them', 'rows',
  format($q$select 1 from jsonb_array_elements(public.archive_rows2('00000000-0000-4000-8000-00000000d001', %L, 'rows', %L::jsonb, 'jobs', null, 100))$q$, (select period from public.olp_plan), (select cut::text from public.olp_plan)));
select public.olp_try('engine', 'engine-bound', 'acting for one member, is not handed another''s archived rows', 'none',
  $q$select public.archive_rows('00000000-0000-4000-8000-00000000d003', '2022', 'jobs')$q$);
commit;

do $$
declare bad text; n integer; m integer;
begin
  -- The fixture is real: the member's private rows are there (read as the database itself).
  select count(*) into n from (
    select 1 from public.profile where user_id = '00000000-0000-4000-8000-00000000d001' and resume_text like 'PRIVATE%'
    union all select 1 from public.jobs where user_id = '00000000-0000-4000-8000-00000000d001'
    union all select 1 from public.emails where user_id = '00000000-0000-4000-8000-00000000d001'
    union all select 1 from public.answers where user_id = '00000000-0000-4000-8000-00000000d001'
    union all select 1 from public.site_accounts where user_id = '00000000-0000-4000-8000-00000000d001'
    union all select 1 from public.google_tokens where user_id = '00000000-0000-4000-8000-00000000d001'
    union all select 1 from public.user_keys where user_id = '00000000-0000-4000-8000-00000000d001'
    union all select 1 from public.call_keys where user_id = '00000000-0000-4000-8000-00000000d001'
    union all select 1 from public.assessments where user_id = '00000000-0000-4000-8000-00000000d001'
    union all select 1 from public.experience where user_id = '00000000-0000-4000-8000-00000000d001'
    union all select 1 from public.outreach where user_id = '00000000-0000-4000-8000-00000000d001') x;
  if n < 12 then raise exception 'FAILED: the member''s private rows are not all there (%): the test would prove nothing', n; end if;
  if (select title from public.jobs where id = '00000000-0000-4000-8000-0000000d0a02') <> 'Private Role' or not exists (select 1 from public.emails where message_id = 'olp-m1') then
    raise exception 'FAILED: the owner''s panel session changed or removed a member''s row';
  end if;

  select string_agg(who || ': ' || what || ' (' || coalesce(why, '') || ')', '; ') into bad from public.olp_said where kind in ('private', 'files') and not ok;
  if bad is not null then raise exception 'FAILED: a session reached another person''s private content: %', bad; end if;
  select count(*) into n from public.olp_said where who = 'owner-panel' and kind = 'private';
  select count(*) into m from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relname not in ('members', 'app_owner', 'company_candidates', 'olp_said', 'olp_who')
     and exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'user_id' and not a.attisdropped);
  raise notice 'ok: the owner''s own panel session reads 0 rows of another person in % tables of people''s rows, and % of % tries on a member''s content, by table, view and function, come back empty or refused', m, n, n;
  raise notice 'ok: a member, a member naming the owner in the header, and a revoked person each read 0 rows of anybody else';
  select count(*) into n from public.olp_said where kind = 'files';
  raise notice 'ok: % of % writes by the owner''s login to a member''s uploaded files are refused; the owner still manages their own', n, n;

  select string_agg(what || ' (' || coalesce(why, '') || ')', '; ') into bad from public.olp_said where kind in ('admin', 'files-kept', 'own') and not ok;
  if bad is not null then raise exception 'FAILED: a legitimate step was refused: %', bad; end if;
  select count(*) into n from public.olp_said where kind = 'admin';
  raise notice 'ok: % of % administrative steps still work for the owner (the list, approve, revoke, the overview with accounts and counts only, reports, reset)', n, n;
  if (select status from public.members where user_id = '00000000-0000-4000-8000-00000000d002') <> 'denied' then raise exception 'FAILED: the owner''s revocation was not kept'; end if;
  if exists (select 1 from public.jobs where user_id = '00000000-0000-4000-8000-00000000d003') then raise exception 'FAILED: the reset left the person''s postings'; end if;

  select string_agg(who || ': ' || what || ' (' || coalesce(why, '') || ')', '; ') into bad from public.olp_said where kind = 'admin-refused' and not ok;
  if bad is not null then raise exception 'FAILED: a member or a revoked person reached an owner''s function: %', bad; end if;
  select count(*) into n from public.olp_said where kind = 'admin-refused';
  raise notice 'ok: % of % owner-only functions and list changes are refused to a member and to a revoked person', n, n;
  if (select status from public.members where user_id = '00000000-0000-4000-8000-00000000d003') <> 'approved' or (select count(*) from public.app_owner) <> 1 then
    raise exception 'FAILED: a member changed the list of people or the owner';
  end if;

  select string_agg(what || ' (' || coalesce(why, '') || ')', '; ') into bad from public.olp_said where kind in ('engine', 'engine-bound') and not ok;
  if bad is not null then raise exception 'FAILED: the engine''s path: %', bad; end if;
  select count(*) into n from public.olp_said where kind = 'engine';
  raise notice 'ok: % of % steps of the engine''s path (the owner''s login acting for the member) still work, and acting for one person it is not handed another''s archive', n, n;
  raise notice 'owner-least-privilege: the owner''s panel session reads no member''s private content and still administers; a member reaches no admin function; REMAINING GAP, by design until the engine has its own login: a request with the owner''s token and x-act-as is the engine''s path and reads that person''s rows';
end $$;
drop function public.olp_try(text, text, text, text, text);
drop function public.olp_others(text, uuid);
drop table public.olp_said;
drop table public.olp_plan;
drop table public.olp_who;
