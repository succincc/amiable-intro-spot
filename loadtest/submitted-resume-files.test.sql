-- The exact submitted resume file (20261215100000): the engine keeps it, and may do nothing else.
--
-- Adversarial, as real API sessions (session user authenticator, role authenticated), on a structure
-- with every migration applied (the e2e stack's, or loadtest.yml's). What must hold, and fails the run
-- if it does not:
--   1. the engine's path (the owner's login with x-act-as naming a member, and a listed engine login
--      acting for one) adds the member's file at u/<member>/sent/<their application>/<sha256>.<pdf|docx>;
--   2. it cannot replace, rename or remove it, add the same name twice, or add anything anywhere else:
--      another folder, another person's application, outside sent/, another extension or shape;
--   3. the owner's own panel session (no x-act-as), a member for another member, a listed engine naming
--      nobody, and an anonymous visitor add nothing;
--   4. the member reads their own kept file and still manages their own folder; nobody else reads it.
-- FAILS without the migration (part 1); PASSES with it. Makes up its own people. An exception fails the run.
\set ON_ERROR_STOP on

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-00000000e000', 'srf-owner@example.test'),
  ('00000000-0000-4000-8000-00000000e001', 'srf-member@example.test'),
  ('00000000-0000-4000-8000-00000000e003', 'srf-other@example.test'),
  ('00000000-0000-4000-8000-00000000e00e', 'srf-engine@example.test')
on conflict do nothing;
insert into public.app_owner (user_id) select '00000000-0000-4000-8000-00000000e000' where not exists (select 1 from public.app_owner);
insert into public.members (user_id, email, full_name, status) values
  ('00000000-0000-4000-8000-00000000e001', 'srf-member@example.test', 'Member Example', 'approved'),
  ('00000000-0000-4000-8000-00000000e003', 'srf-other@example.test', 'Other Example', 'approved')
on conflict do nothing;
insert into public.engine_identity (login_id, note) values ('00000000-0000-4000-8000-00000000e00e', 'srf test engine') on conflict do nothing;
insert into public.jobs (id, user_id, url, title, company, status) values
  ('00000000-0000-4000-8000-0000000e0a01', '00000000-0000-4000-8000-00000000e001', 'https://srf.example/a', 'Role A', 'Co A', 'applied'),
  ('00000000-0000-4000-8000-0000000e0b01', '00000000-0000-4000-8000-00000000e003', 'https://srf.example/b', 'Role B', 'Co B', 'applied')
on conflict do nothing;
-- As the store's own: one object a name.
create unique index if not exists srf_objects_bucket_name on storage.objects (bucket_id, name);
grant select, insert, update, delete on storage.objects to authenticated;

create table public.srf_who as select (select user_id from public.app_owner limit 1) as owner,
  '00000000-0000-4000-8000-00000000e001'::uuid as member, '00000000-0000-4000-8000-00000000e003'::uuid as other,
  '00000000-0000-4000-8000-0000000e0a01'::uuid as job, '00000000-0000-4000-8000-0000000e0b01'::uuid as other_job,
  repeat('ab', 32) as sha;
grant select on public.srf_who to anon, authenticated;
create table public.srf_said (who text not null, what text not null, ok boolean not null, why text, primary key (who, what));
grant select, insert on public.srf_said to anon, authenticated;

-- One try in its own subtransaction. want 'rows': it returned or changed a row; 'none': none, or refused.
create or replace function public.srf_try(who text, what text, want text, stmt text) returns void language plpgsql as $$
declare n bigint := 0; said text := null;
begin
  begin
    execute stmt;
    get diagnostics n = row_count;
  exception when others then
    n := -1; said := sqlstate || ': ' || sqlerrm;
  end;
  insert into public.srf_said values (who, what, case when want = 'rows' then n > 0 else n <= 0 end, coalesce(said, n::text || ' row(s)'));
end $$;
grant execute on function public.srf_try(text, text, text, text) to anon, authenticated;
-- The kept file's name for a person, an application and an extension.
create or replace function public.srf_name(person uuid, job uuid, ext text, sha text default repeat('ab', 32)) returns text language sql immutable as $$
  select 'u/' || person || '/sent/' || job || '/' || sha || '.' || ext $$;
grant execute on function public.srf_name(uuid, uuid, text, text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- 1, 2. The engine's path today: the owner's login acting for the member.
begin;
select set_config('request.jwt.claims', json_build_object('sub', (select owner from public.srf_who), 'role', 'authenticated')::text, true);
select set_config('request.jwt.claim.sub', (select owner::text from public.srf_who), true);
select set_config('request.headers', json_build_object('x-act-as', (select member from public.srf_who))::text, true);
set local session authorization authenticator;
set local role authenticated;
select public.srf_try('engine', 'keeps the member''s submitted PDF', 'rows',
  $q$insert into storage.objects (bucket_id, name) select 'artifacts', public.srf_name(member, job, 'pdf') from public.srf_who returning name$q$);
select public.srf_try('engine', 'keeps the member''s submitted Word file', 'rows',
  $q$insert into storage.objects (bucket_id, name) select 'artifacts', public.srf_name(member, job, 'docx') from public.srf_who returning name$q$);
select public.srf_try('engine', 'adds the same name twice', 'none',
  $q$insert into storage.objects (bucket_id, name) select 'artifacts', public.srf_name(member, job, 'pdf') from public.srf_who$q$);
select public.srf_try('engine', 'replaces the kept file', 'none',
  $q$update storage.objects set metadata = '{"size": 1}' where name = (select public.srf_name(member, job, 'pdf') from public.srf_who)$q$);
select public.srf_try('engine', 'renames the kept file', 'none',
  $q$update storage.objects set name = replace(name, '.pdf', '.docx') where name = (select public.srf_name(member, job, 'pdf') from public.srf_who)$q$);
select public.srf_try('engine', 'removes the kept file', 'none',
  $q$delete from storage.objects where name = (select public.srf_name(member, job, 'pdf') from public.srf_who)$q$);
select public.srf_try('engine', 'adds under another person''s application in the member''s folder', 'none',
  $q$insert into storage.objects (bucket_id, name) select 'artifacts', public.srf_name(member, other_job, 'pdf') from public.srf_who$q$);
select public.srf_try('engine', 'adds into another person''s folder', 'none',
  $q$insert into storage.objects (bucket_id, name) select 'artifacts', public.srf_name(other, other_job, 'pdf') from public.srf_who$q$);
select public.srf_try('engine', 'adds outside sent/ (the member''s resume folder)', 'none',
  $q$insert into storage.objects (bucket_id, name) select 'artifacts', 'u/' || member || '/resume/' || sha || '.pdf' from public.srf_who$q$);
select public.srf_try('engine', 'adds another extension', 'none',
  $q$insert into storage.objects (bucket_id, name) select 'artifacts', public.srf_name(member, job, 'exe') from public.srf_who$q$);
select public.srf_try('engine', 'adds a name that is not a hash', 'none',
  $q$insert into storage.objects (bucket_id, name) select 'artifacts', public.srf_name(member, job, 'pdf', 'resume') from public.srf_who$q$);
select public.srf_try('engine', 'adds a deeper path', 'none',
  $q$insert into storage.objects (bucket_id, name) select 'artifacts', 'u/' || member || '/sent/' || job || '/x/' || sha || '.pdf' from public.srf_who$q$);
select public.srf_try('engine', 'adds a path that is not an application id (never an error for anybody)', 'none',
  $q$insert into storage.objects (bucket_id, name) select 'artifacts', 'u/' || member || '/sent/not-an-id/' || sha || '.pdf' from public.srf_who$q$);
select public.srf_try('engine', 'adds the same file into another bucket', 'none',
  $q$insert into storage.objects (bucket_id, name) select 'archive', public.srf_name(member, job, 'pdf') from public.srf_who$q$);
commit;

-- A listed engine login acting for the member: the same; naming nobody: nothing.
begin;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000e00e","role":"authenticated"}', true);
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000e00e', true);
select set_config('request.headers', json_build_object('x-act-as', (select member from public.srf_who))::text, true);
set local session authorization authenticator;
set local role authenticated;
select public.srf_try('engine-login', 'keeps the member''s submitted file', 'rows',
  $q$insert into storage.objects (bucket_id, name) select 'artifacts', public.srf_name(member, job, 'pdf', repeat('cd', 32)) from public.srf_who returning name$q$);
select public.srf_try('engine-login', 'removes it', 'none',
  $q$delete from storage.objects where name = (select public.srf_name(member, job, 'pdf', repeat('cd', 32)) from public.srf_who)$q$);
commit;
begin;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000e00e","role":"authenticated"}', true);
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000e00e', true);
select set_config('request.headers', '{}', true);
set local session authorization authenticator;
set local role authenticated;
select public.srf_try('engine-login-alone', 'adds a member''s file naming nobody', 'none',
  $q$insert into storage.objects (bucket_id, name) select 'artifacts', public.srf_name(member, job, 'pdf', repeat('ef', 32)) from public.srf_who$q$);
commit;

-- ---------------------------------------------------------------------------
-- 3. The owner's own panel session (no x-act-as): never into a member's folder.
begin;
select set_config('request.jwt.claims', json_build_object('sub', (select owner from public.srf_who), 'role', 'authenticated')::text, true);
select set_config('request.jwt.claim.sub', (select owner::text from public.srf_who), true);
select set_config('request.headers', '{}', true);
set local session authorization authenticator;
set local role authenticated;
select public.srf_try('owner-panel', 'adds a file into a member''s sent folder', 'none',
  $q$insert into storage.objects (bucket_id, name) select 'artifacts', public.srf_name(member, job, 'pdf', repeat('01', 32)) from public.srf_who$q$);
select public.srf_try('owner-panel', 'removes the member''s kept file', 'none',
  $q$delete from storage.objects where name = (select public.srf_name(member, job, 'pdf') from public.srf_who)$q$);
commit;

-- A member for another member, and naming them in the header: nothing.
begin;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000e003","role":"authenticated"}', true);
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000e003', true);
select set_config('request.headers', json_build_object('x-act-as', (select member from public.srf_who))::text, true);
set local session authorization authenticator;
set local role authenticated;
select public.srf_try('other-member', 'adds a file into the member''s sent folder (naming them)', 'none',
  $q$insert into storage.objects (bucket_id, name) select 'artifacts', public.srf_name(member, job, 'pdf', repeat('02', 32)) from public.srf_who$q$);
select public.srf_try('other-member', 'reads the member''s kept file', 'none',
  $q$select 1 from storage.objects where name = (select public.srf_name(member, job, 'pdf') from public.srf_who)$q$);
commit;

begin;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select set_config('request.headers', json_build_object('x-act-as', (select member from public.srf_who))::text, true);
set local session authorization authenticator;
set local role anon;
select public.srf_try('anon', 'adds a file into the member''s sent folder', 'none',
  $q$insert into storage.objects (bucket_id, name) values ('artifacts', 'u/00000000-0000-4000-8000-00000000e001/sent/00000000-0000-4000-8000-0000000e0a01/0303030303030303030303030303030303030303030303030303030303030303.pdf')$q$);
commit;

-- ---------------------------------------------------------------------------
-- 4. The member's own session: reads the kept file; their own folder is theirs as before.
begin;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000e001","role":"authenticated"}', true);
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000e001', true);
select set_config('request.headers', '{}', true);
set local session authorization authenticator;
set local role authenticated;
select public.srf_try('member', 'reads their kept file', 'rows',
  $q$select 1 from storage.objects where name = (select public.srf_name(member, job, 'pdf') from public.srf_who)$q$);
select public.srf_try('member', 'uploads a resume into their own folder, as before', 'rows',
  $q$insert into storage.objects (bucket_id, name) select 'artifacts', 'u/' || member || '/resume/' || sha || '.pdf' from public.srf_who returning name$q$);
commit;

do $$
declare bad text;
begin
  select string_agg(who || ': ' || what || ' (' || why || ')', '; ' order by who, what) into bad from public.srf_said where not ok;
  if bad is not null then
    raise exception 'FAILED: the submitted resume file rule allowed or refused the wrong thing: %', bad;
  end if;
  raise notice 'ok: submitted-resume-files: % tries, each as it must be', (select count(*) from public.srf_said);
end $$;
select 'ok: ' || who || ': ' || what from public.srf_said order by who, what;
