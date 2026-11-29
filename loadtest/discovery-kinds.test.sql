-- discovery_sources takes the three new kinds of source (migration
-- 20261130190000) and still refuses a word that is none; a row of an older
-- kind stands as it was; a person still sees only their own.
insert into auth.users (id, email) values ('00000000-0000-4000-8000-000000000001', 'o@example.test'), ('00000000-0000-4000-8000-00000000000a', 'a@example.test'), ('00000000-0000-4000-8000-00000000000b', 'b@example.test');
insert into public.app_owner (user_id) values ('00000000-0000-4000-8000-000000000001');
insert into public.members (user_id, email, full_name, status) values
  ('00000000-0000-4000-8000-00000000000a', 'a@example.test', 'A', 'approved'),
  ('00000000-0000-4000-8000-00000000000b', 'b@example.test', 'B', 'approved');
insert into public.discovery_sources (user_id, url, kind, source_kind) values ('00000000-0000-4000-8000-00000000000b', 'https://jobs.example-county.test/feed.rss', 'rss', 'government');

begin;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-00000000000a';
set local role authenticated;
insert into public.discovery_sources (url, kind, source_kind) values
  ('https://jobs.example-college.test/postings/search.atom', 'atom', 'education'),
  ('https://careers.example-hospital.test/feed.rss', 'rss', 'health'),
  ('https://www.example-staffing.test/jobs.xml', 'xml', 'staffing'),
  ('https://jobs.example-city.test/feed.rss', 'rss', 'government');
do $$ begin
  if (select count(*) from public.discovery_sources) <> 4 then raise exception 'FAIL: a member sees % sources (own: 4)', (select count(*) from public.discovery_sources); end if;
  begin
    insert into public.discovery_sources (url, source_kind) values ('https://x.example.test/feed', 'aggregator');
    raise exception 'FAIL: an unknown kind of source kept';
  exception when check_violation then null;
  end;
  begin
    update public.discovery_sources set source_kind = 'recruiter' where source_kind = 'staffing';
    raise exception 'FAIL: a source changed to an unknown kind';
  exception when check_violation then null;
  end;
end $$;
commit;

do $$ begin
  if (select count(*) from public.discovery_sources where source_kind = 'government') <> 2 then raise exception 'FAIL: the older kind did not stand'; end if;
  if not (select convalidated from pg_constraint where conname = 'discovery_sources_source_kind_check' and conrelid = 'public.discovery_sources'::regclass) then raise exception 'FAIL: the check was left unvalidated'; end if;
  if exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'discovery_sources' and policyname <> 'own_rows') then raise exception 'FAIL: a policy was added'; end if;
end $$;
select 'discovery kinds: ok' as result;
