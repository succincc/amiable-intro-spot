-- Discovery's tables (migration 20261130120000) on the production structure:
-- each person's own rows only, the owner acting for a member through
-- x-act-as only, bad rows refused, thirty days kept.
insert into auth.users (id, email) values ('00000000-0000-4000-8000-000000000001', 'o@example.test'), ('00000000-0000-4000-8000-00000000000a', 'a@example.test'), ('00000000-0000-4000-8000-00000000000b', 'b@example.test');
insert into public.app_owner (user_id) values ('00000000-0000-4000-8000-000000000001');
insert into public.members (user_id, email, full_name, status) values
  ('00000000-0000-4000-8000-00000000000a', 'a@example.test', 'A', 'approved'),
  ('00000000-0000-4000-8000-00000000000b', 'b@example.test', 'B', 'approved');
insert into public.discovery_rounds (user_id, started_at, mode, by_source) values
  ('00000000-0000-4000-8000-00000000000a', now() - interval '40 days', 'report', '{}'),
  ('00000000-0000-4000-8000-00000000000b', now() - interval '40 days', 'report', '{}');
insert into public.discovery_sources (user_id, url, kind, source_kind) values ('00000000-0000-4000-8000-00000000000b', 'https://jobs.example-county.test/feed.rss', 'rss', 'government');

begin;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-00000000000a';
set local role authenticated;
insert into public.discovery_rounds (started_at, mode, sites, by_source, systems, unfamiliar) values (now(), 'save', 3, '{"employer_site":{"listed":4}}', '{"peoplesoft":1}', '{"newats.test":1}');
insert into public.discovery_sources (url, kind, source_kind, field_map) values ('https://data.example-city.test/resource/jobs.json', 'json', 'government', '{"title":"business_title"}');
do $$ begin
  if (select count(*) from public.discovery_rounds) <> 1 then raise exception 'FAIL: a member sees % rounds (own, trimmed: 1)', (select count(*) from public.discovery_rounds); end if;
  if (select count(*) from public.discovery_sources) <> 1 then raise exception 'FAIL: a member sees another''s sources'; end if;
  if (select user_id from public.discovery_rounds) <> '00000000-0000-4000-8000-00000000000a' then raise exception 'FAIL: the round is not the member''s'; end if;
  begin
    insert into public.discovery_rounds (user_id, started_at) values ('00000000-0000-4000-8000-00000000000b', now());
    raise exception 'FAIL: a round written for someone else';
  exception when insufficient_privilege then null; when check_violation then null;
  end;
  begin
    update public.discovery_rounds set saved = 99;
    raise exception 'FAIL: a round changed';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.discovery_sources (url) values ('http://plain.example.test/feed');
    raise exception 'FAIL: an address not over https kept';
  exception when check_violation then null;
  end;
  begin
    insert into public.discovery_sources (url, kind) values ('https://x.example.test/feed', 'html');
    raise exception 'FAIL: an unknown kind kept';
  exception when check_violation then null;
  end;
  begin
    insert into public.discovery_rounds (started_at, mode) values (now(), 'apply');
    raise exception 'FAIL: an unknown mode kept';
  exception when check_violation then null;
  end;
end $$;
-- A member cannot act as another through the header.
set local request.headers = '{"x-act-as":"00000000-0000-4000-8000-00000000000b"}';
do $$ begin
  if (select count(*) from public.discovery_sources) <> 1 or exists (select 1 from public.discovery_sources where user_id = '00000000-0000-4000-8000-00000000000b') then raise exception 'FAIL: x-act-as honoured for a member'; end if;
end $$;
commit;

begin;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
set local request.headers = '{"x-act-as":"00000000-0000-4000-8000-00000000000b"}';
set local role authenticated;
do $$ begin
  if (select count(*) from public.discovery_sources) <> 1 or (select url from public.discovery_sources) <> 'https://jobs.example-county.test/feed.rss' then raise exception 'FAIL: the owner acting for B does not see B''s source alone'; end if;
end $$;
insert into public.discovery_rounds (started_at, mode) values (now(), 'report');
commit;
do $$ begin
  if (select count(*) from public.discovery_rounds where user_id = '00000000-0000-4000-8000-00000000000b') <> 1 then raise exception 'FAIL: B''s old round not trimmed, or the new one not B''s'; end if;
  if exists (select 1 from public.discovery_rounds where started_at < now() - interval '30 days') then raise exception 'FAIL: rounds older than 30 days kept'; end if;
end $$;
-- anon reads nothing.
begin;
set local role anon;
do $$ begin
  begin
    perform 1 from public.discovery_rounds;
    raise exception 'FAIL: anon reads rounds';
  exception when insufficient_privilege then null;
  end;
end $$;
commit;
select 'discovery: all checks passed' as result;
