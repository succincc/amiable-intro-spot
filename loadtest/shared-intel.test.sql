-- NEXUS 3: shared_intel through its two functions only (migration 20261213120000). Run by hand on a copy with the migrations applied:
--   psql -d <copy> -At -f loadtest/shared-intel.test.sql
-- Expected: added, 0, kept, confirmed, first_name, quarantined, 0, refused x4, added, refused, ats_board=greenhouse:acme,
-- permission denied for the table, refused, 0, permission denied for the function (anon); everything rolled back.
\set ON_ERROR_STOP 1
begin;
insert into auth.users (id, email) values ('11111111-1111-1111-1111-111111111111','a@nx.test'),('22222222-2222-2222-2222-222222222222','b@nx.test'),('33333333-3333-3333-3333-333333333333','c@nx.test') on conflict do nothing;
insert into public.members (user_id, email, status) values ('11111111-1111-1111-1111-111111111111','a@nx.test','approved'),('22222222-2222-2222-2222-222222222222','b@nx.test','approved') on conflict do nothing;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}', true);
select 'A note field', public.shared_intel_note('field', 'given name', 'first_name', repeat('a', 64));
select 'A get one source', count(*) from public.shared_intel_get('field', array['given name']);
select 'A same source again', public.shared_intel_note('field', 'given name', 'first_name', repeat('a', 64));
select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}', true);
select 'B second source', public.shared_intel_note('field', 'given name', 'first_name', repeat('b', 64));
select 'B get two sources', string_agg(value, ',') from public.shared_intel_get('field', array['given name']);
select 'B disagree', public.shared_intel_note('field', 'given name', 'last_name', repeat('c', 64));
select 'after quarantine', count(*) from public.shared_intel_get('field', array['given name']);
select 'answer refused', public.shared_intel_note('wording', 'do you need sponsorship', 'No', repeat('d', 64));
select 'email refused', public.shared_intel_note('wording', 'x y z', 'me@x.co', repeat('d', 64));
select 'member id as source refused', public.shared_intel_note('field', 'surname', 'last_name', '22222222-2222-2222-2222-222222222222');
select 'unknown field refused', public.shared_intel_note('field', 'nick', 'favourite_colour', repeat('d', 64));
select 'employer own domain', public.shared_intel_note('employer', 'acme.example', 'ats_board=greenhouse:acme', 'https://careers.acme.example/jobs');
select 'employer other domain refused', public.shared_intel_note('employer', 'beta.example', 'ats_board=lever:beta', 'https://evil.example/beta');
select 'employer usable from one own page', string_agg(value, ',') from public.shared_intel_get('employer', array['acme.example', 'beta.example']);
select 'table read refused';
\set ON_ERROR_STOP 0
savepoint s1;
select count(*) from public.shared_intel;
rollback to savepoint s1;
select set_config('request.jwt.claims', '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated"}', true);
select 'non-member note', public.shared_intel_note('field', 'family name', 'last_name', repeat('e', 64));
select 'non-member get', count(*) from public.shared_intel_get('employer', array['acme.example']);
reset role;
set local role anon;
savepoint s2;
select public.shared_intel_get('employer', array['acme.example']);
rollback to savepoint s2;
reset role;
select 'stored kinds', string_agg(kind || ':' || key || '=' || value || ' q=' || quarantined || ' n=' || cardinality(sources), ' | ' order by kind, key) from public.shared_intel;
rollback;
