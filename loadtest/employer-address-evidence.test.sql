-- Structured evidence for a previous employer's address
-- (20261212100000_employer_address_evidence.sql; asr/rec2, owner 3 Dec 2026).
-- Run on the whole structure with every migration, AFTER
-- loadtest/sec-isolation.test.sql in the same database (its made-up owner and
-- members A and B), and after the migration has been applied TWICE:
--
--   psql -v ON_ERROR_STOP=1 -f supabase/migrations/20261212100000_employer_address_evidence.sql   (twice)
--   psql -v ON_ERROR_STOP=1 -qtA -f loadtest/employer-address-evidence.test.sql
--
-- 1. Shape after two runs: the five columns once each, one of each check, one
--    trigger; nothing granted to anon or public; row level security on.
-- 2. Provenance follows the row's status, whoever writes it: a researched row
--    is never "user_confirmed"; the person's confirmation always is; an asked
--    or declined row has none; rows written before the migration are given
--    theirs.
-- 3. The checks hold: an address page that is not https, a provenance that is
--    no provenance, evidence longer than a sentence.
-- 4. Isolation: member A writes and reads A's rows only; B sees none of A's,
--    changes none of A's, and cannot file a row under A; anon reads nothing.
-- An exception fails the run. Nothing here touches a real database.

create or replace function pg_temp.as_user(who uuid) returns void
language plpgsql as $$
begin
  if who is null then
    perform set_config('request.jwt.claims', '', true);
    perform set_config('request.jwt.claim.sub', '', true);
    perform set_config('request.headers', '{}', true);
    execute 'set local role anon';
  else
    perform set_config('request.jwt.claims', json_build_object('sub', who, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', who::text, true);
    perform set_config('request.headers', '{}', true);
    execute 'set local role authenticated';
  end if;
end $$;
create or replace function pg_temp.check(ok boolean, what text) returns void
language plpgsql as $$ begin if not coalesce(ok, false) then raise exception 'FAILED: %', what; end if; raise notice 'ok: %', what; end $$;
create or replace function pg_temp.refused(q text) returns boolean
language plpgsql as $$ begin execute q; return false; exception when others then return true; end $$;

-- 1. Shape.
do $$
begin
  perform pg_temp.check((select count(*) = 5 from information_schema.columns where table_schema = 'public' and table_name = 'employer_addresses'
    and column_name in ('source_url', 'provenance', 'verified_at', 'evidence', 'research_method')), 'address evidence: the five columns, once each');
  perform pg_temp.check((select count(*) = 4 from pg_constraint where conrelid = 'public.employer_addresses'::regclass
    and conname in ('employer_addresses_source_url_shape', 'employer_addresses_provenance_known', 'employer_addresses_evidence_short', 'employer_addresses_method_shape')), 'address evidence: one of each check after two runs');
  perform pg_temp.check((select count(*) = 1 from pg_trigger where tgrelid = 'public.employer_addresses'::regclass and tgname = 'trg_employer_address_provenance' and not tgisinternal), 'address evidence: one trigger after two runs');
  perform pg_temp.check(not has_table_privilege('anon', 'public.employer_addresses', 'select') and not has_table_privilege('anon', 'public.employer_addresses', 'insert')
    and not has_function_privilege('anon', 'public.employer_address_provenance()', 'execute'), 'address evidence: nothing granted to anon');
  perform pg_temp.check((select relrowsecurity from pg_class where oid = 'public.employer_addresses'::regclass), 'address evidence: row level security is on');
end $$;

-- 2 and 3. Provenance by status; the checks. As the table's owner (the engine's writes go through the same trigger).
begin;
do $$
declare a uuid := '00000000-0000-4000-8000-00000000f002'; p text;
begin
  delete from public.employer_addresses where user_id = a and employer_key like 'evi-%';
  insert into public.employer_addresses (user_id, employer_key, employer, branch_key, status, street, city, region, postal_code, source, reason, source_url, verified_at, evidence, research_method, provenance)
    values (a, 'evi-researched', 'Example One', 'hartsdale|NJ', 'resolved', '3140 Route 35', 'Hartsdale', 'NJ', '07730', 'employer_site', 'researched', 'https://stores.example.test/nj/hartsdale/3140-route-35', now(), 'the page shows this street in Hartsdale, NJ 07730', 'place_page', 'user_confirmed');
  select provenance into p from public.employer_addresses where user_id = a and employer_key = 'evi-researched';
  perform pg_temp.check(p = 'researched', 'address evidence: a researched row written as user_confirmed is stored as researched');
  insert into public.employer_addresses (user_id, employer_key, employer, branch_key, status, street, city, region, source)
    values (a, 'evi-own', 'Example Two', 'hartsdale|NJ', 'resolved', '9 Mill Rd', 'Hartsdale', 'NJ', 'person');
  select provenance into p from public.employer_addresses where user_id = a and employer_key = 'evi-own';
  perform pg_temp.check(p = 'user_entered', 'address evidence: the person''s own address for a role is user_entered');
  update public.employer_addresses set status = 'confirmed', confirmed_at = now() where user_id = a and employer_key = 'evi-researched';
  select provenance into p from public.employer_addresses where user_id = a and employer_key = 'evi-researched';
  perform pg_temp.check(p = 'user_confirmed', 'address evidence: the person''s confirmation makes it user_confirmed, whatever was there');
  update public.employer_addresses set provenance = 'researched' where user_id = a and employer_key = 'evi-researched';
  select provenance into p from public.employer_addresses where user_id = a and employer_key = 'evi-researched';
  perform pg_temp.check(p = 'user_confirmed', 'address evidence: a confirmed row cannot be written back to researched');
  insert into public.employer_addresses (user_id, employer_key, employer, branch_key, status, provenance, reason) values (a, 'evi-asked', 'Example Three', '', 'asked', 'researched', 'researched: two locations in the town');
  select provenance into p from public.employer_addresses where user_id = a and employer_key = 'evi-asked';
  perform pg_temp.check(p is null, 'address evidence: an asked row has no provenance');
  -- A row from before the migration: the trigger off for the write, then the migration's own backfill statement.
  alter table public.employer_addresses disable trigger trg_employer_address_provenance;
  insert into public.employer_addresses (user_id, employer_key, employer, branch_key, status, street, city, region, source, reason) values (a, 'evi-old', 'Example Four', 'hartsdale|NJ', 'resolved', '1 Old Rd', 'Hartsdale', 'NJ', 'employer_site', 'the only published location in the town on the person''s history');
  alter table public.employer_addresses enable trigger trg_employer_address_provenance;
  update public.employer_addresses set provenance = provenance
   where (status = 'confirmed' and provenance is distinct from 'user_confirmed') or (status = 'resolved' and provenance is null) or (status in ('asked', 'declined') and provenance is not null);
  select provenance into p from public.employer_addresses where user_id = a and employer_key = 'evi-old';
  perform pg_temp.check(p = 'researched' and (select reason like 'the only published%' from public.employer_addresses where user_id = a and employer_key = 'evi-old'), 'address evidence: a row from before is given its provenance, its reason kept as written');
  perform pg_temp.check(pg_temp.refused($q$update public.employer_addresses set source_url = 'http://plain.example.test/x' where employer_key = 'evi-own'$q$), 'address evidence: a page that is not https is refused');
  perform pg_temp.check(pg_temp.refused($q$update public.employer_addresses set source_url = 'javascript:alert(1)' where employer_key = 'evi-own'$q$), 'address evidence: an address that is no page is refused');
  perform pg_temp.check(pg_temp.refused($q$update public.employer_addresses set research_method = 'Not A Method!' where employer_key = 'evi-own'$q$), 'address evidence: a method that is no method is refused');
  perform pg_temp.check(pg_temp.refused($q$update public.employer_addresses set evidence = repeat('x', 301) where employer_key = 'evi-own'$q$), 'address evidence: evidence longer than a sentence is refused');
end $$;
commit;

-- 4. Isolation, each as the person's own session.
begin;
do $$
declare a uuid := '00000000-0000-4000-8000-00000000f002'; b uuid := '00000000-0000-4000-8000-00000000f003'; n int;
begin
  perform pg_temp.as_user(a);
  select count(*) into n from public.employer_addresses where employer_key like 'evi-%';
  perform pg_temp.check(n = 4, 'address evidence: member A reads A''s own four rows, evidence and all');
  update public.employer_addresses set evidence = 'seen by A' where employer_key = 'evi-own';
  get diagnostics n = row_count;
  perform pg_temp.check(n = 1, 'address evidence: member A changes A''s own row');
  reset role;
  perform pg_temp.as_user(b);
  select count(*) into n from public.employer_addresses where employer_key like 'evi-%';
  perform pg_temp.check(n = 0, 'address evidence: member B reads none of A''s rows');
  update public.employer_addresses set evidence = 'B was here', source_url = 'https://b.example.test/x' where employer_key like 'evi-%';
  get diagnostics n = row_count;
  perform pg_temp.check(n = 0, 'address evidence: member B changes none of A''s rows');
  perform pg_temp.check(pg_temp.refused(format($q$insert into public.employer_addresses (user_id, employer_key, employer, status, provenance) values (%L, 'evi-b-in-a', 'x', 'asked', null)$q$, a)), 'address evidence: member B cannot file a row under A');
  reset role;
  perform pg_temp.as_user(null);
  perform pg_temp.check(pg_temp.refused('select count(*) from public.employer_addresses'), 'address evidence: anon reads nothing');
  reset role;
  perform pg_temp.check((select evidence = 'seen by A' and source_url is null from public.employer_addresses where user_id = a and employer_key = 'evi-own'), 'address evidence: A''s row is as A left it');
  delete from public.employer_addresses where user_id = a and employer_key like 'evi-%';
end $$;
commit;

select 'address-evidence: all checks passed';
