-- Adaptive archival (migration 20261129100000) on made-up rows, on the
-- production structure (supabase/baseline + the shim + every migration
-- from 20261128060000). An exception fails the run. The database's size the
-- policy sees is set per check (app.archive_db_bytes, which nobody signed in
-- can set); dates are relative to today.
--
-- o: owner, a and b: two approved people.
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000000001', 'owner@example.test'),
  ('00000000-0000-4000-8000-00000000000a', 'a@example.test'),
  ('00000000-0000-4000-8000-00000000000b', 'b@example.test');
insert into public.app_owner (user_id) values ('00000000-0000-4000-8000-000000000001');
insert into public.members (user_id, email, full_name, status) values
  ('00000000-0000-4000-8000-00000000000a', 'a@example.test', 'Person A', 'approved'),
  ('00000000-0000-4000-8000-00000000000b', 'b@example.test', 'Person B', 'approved');
grant select, insert, update, delete on storage.objects to authenticated;
-- As the archive job asks (archive.mjs, since 20261212110000): the owner's login acting for the
-- person whose rows are read out (x-act-as), and for nobody afterwards.
create function pg_temp.act_for(u uuid) returns void language sql as $$
  select set_config('request.headers', case when u is null then '{}' else json_build_object('x-act-as', u)::text end, false)
$$;

-- 1. The levels, at their edges, and the policy's cutoffs.
do $$
declare
  mb bigint := 1048576;
  p jsonb;
begin
  if public.archive_policy_for(0) ->> 'level' <> 'calm' or public.archive_policy_for(210 * mb - 1) ->> 'level' <> 'calm'
     or public.archive_policy_for(210 * mb) ->> 'level' <> 'warm' or public.archive_policy_for(297 * mb) ->> 'level' <> 'high'
     or public.archive_policy_for(350 * mb - 1) ->> 'level' <> 'high' or public.archive_policy_for(350 * mb) ->> 'level' <> 'over'
     or public.archive_policy_for(425 * mb - 1) ->> 'level' <> 'over' or public.archive_policy_for(425 * mb) ->> 'level' <> 'critical'
     or public.archive_policy_for(900 * mb) ->> 'level' <> 'critical' then
    raise exception 'FAIL: levels';
  end if;
  -- As archive.mjs's LEVELS (unit.mjs checks those).
  if public.archive_policy_for(0) - 'target_bytes' - 'limit_bytes' <> '{"level": "calm", "slim_days": 365, "evidence_days": 1095, "low_days": 365, "queue_days": null}'::jsonb
     or public.archive_policy_for(210 * mb) - 'target_bytes' - 'limit_bytes' <> '{"level": "warm", "slim_days": 180, "evidence_days": 365, "low_days": 180, "queue_days": 180}'::jsonb
     or public.archive_policy_for(297 * mb) - 'target_bytes' - 'limit_bytes' <> '{"level": "high", "slim_days": 90, "evidence_days": 180, "low_days": 90, "queue_days": 90}'::jsonb
     or public.archive_policy_for(400 * mb) - 'target_bytes' - 'limit_bytes' <> '{"level": "over", "slim_days": 30, "evidence_days": 90, "low_days": 30, "queue_days": 45}'::jsonb
     or public.archive_policy_for(425 * mb) - 'target_bytes' - 'limit_bytes' <> '{"level": "critical", "slim_days": 7, "evidence_days": 30, "low_days": 14, "queue_days": 21}'::jsonb then
    raise exception 'FAIL: ages %', public.archive_policy_for(0);
  end if;
  -- Ages never grow as the database fills.
  if exists (select 1 from generate_series(0, 600, 10) s
             where (public.archive_policy_for((s + 10) * mb) ->> 'evidence_days')::int > (public.archive_policy_for(s * mb) ->> 'evidence_days')::int
                or (public.archive_policy_for((s + 10) * mb) ->> 'slim_days')::int > (public.archive_policy_for(s * mb) ->> 'slim_days')::int
                or (public.archive_policy_for(s * mb) ->> 'slim_days')::int > (public.archive_policy_for(s * mb) ->> 'evidence_days')::int) then
    raise exception 'FAIL: ages grow with the size, or slim comes after archiving';
  end if;
end $$;

set request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
set app.archive_db_bytes = '400000000';
do $$
declare p jsonb := public.archive_policy();
begin
  if p ->> 'level' <> 'over' or (p ->> 'db_bytes')::bigint <> 400000000 or not (p ->> 'may_write')::boolean then raise exception 'FAIL: policy %', p; end if;
  if abs(extract(epoch from (now() - interval '90 days') - (p -> 'cut' ->> 'evidence_before')::timestamptz)) > 5
     or abs(extract(epoch from (now() - interval '45 days') - (p -> 'cut' ->> 'queue_before')::timestamptz)) > 5 then raise exception 'FAIL: cutoffs %', p -> 'cut'; end if;
  -- A calm database never empties the queue.
  perform set_config('app.archive_db_bytes', '1000', true);
  if (public.archive_policy() -> 'cut' ->> 'queue_before')::timestamptz <> '-infinity' then raise exception 'FAIL: a calm queue cutoff'; end if;
  perform set_config('app.archive_db_bytes', '400000000', true);
end $$;
-- The store nine tenths full: no new file.
insert into storage.objects (bucket_id, name, metadata) values ('artifacts', 'u/x/resume/big.pdf', jsonb_build_object('size', 1024 * 1048576::bigint * 9 / 10));
do $$ begin
  if (public.archive_policy() ->> 'may_write')::boolean then raise exception 'FAIL: room in a full store'; end if;
end $$;
delete from storage.objects where name = 'u/x/resume/big.pdf';

-- 2. A person is refused every step; the ledger, the stubs and the
-- internal list are not theirs to write; the retired steps are nobody's.
reset request.jwt.claim.sub;
begin;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-00000000000a';
set local role authenticated;
do $$
declare
  calls text[] := array[
    'select public.archive_policy()',
    'select public.archive_plan(''00000000-0000-4000-8000-00000000000a'')',
    'select public.archive_rows2(''00000000-0000-4000-8000-00000000000a'', ''2025-01'', ''rows'', ''{}'', ''jobs'')',
    'select public.archive_record2(''00000000-0000-4000-8000-00000000000a'', ''rows'', ''2025-01'', ''{}'', ''{}'', 1, 1, repeat(''0'', 64), ''x'')',
    'select public.archive_apply(''00000000-0000-4000-8000-00000000000a'', ''rows'', ''2025-01'', 1)',
    'select public.posting_texts_gc(10, false)'];
  c text;
begin
  foreach c in array calls loop
    begin
      execute c;
      raise exception 'FAIL: a person ran %', c;
    exception when raise_exception then
      if sqlerrm like 'FAIL%' then raise; end if;
      if sqlerrm <> 'owner only' then raise exception 'FAIL: % refused for another reason: %', c, sqlerrm; end if;
    end;
  end loop;
  foreach c in array array['select public.archive_slim(null)', 'select public.archive_mail(null)', 'select public.archive_set2(null, ''all'', ''rows'', ''{}'')', 'select public.archive_sizes()'] loop
    begin
      execute c;
      raise exception 'FAIL: a person ran %', c;
    exception when insufficient_privilege then null;
    end;
  end loop;
  begin
    insert into public.archive_stubs (user_id, job_id, url_hash, status, ledger_id) values ('00000000-0000-4000-8000-00000000000a', gen_random_uuid(), 1, 'applied', 1);
    raise exception 'FAIL: a person wrote a stub';
  exception when insufficient_privilege then null;
  end;
  begin
    delete from public.archive_stubs;
    raise exception 'FAIL: a person removed stubs';
  exception when insufficient_privilege then null;
  end;
end $$;
rollback;

-- 3. Rows. A: applications 200 days old (quiet), one 200 days old with an
-- interview 10 days ago, one 20 days old, one being applied to; postings
-- set aside 60 days ago; alerts 60 days ago; a reply being written. B: the
-- same address as one of A's, whole.
insert into public.jobs (url, title, company, location, status, description, found_at, user_id)
select 'a/' || g, 'Cashier ' || g, 'Employer', 'Hazlet, NJ', 'new', repeat('posting ' || g || ' ', 200), now() - interval '201 days', '00000000-0000-4000-8000-00000000000a'
from generate_series(1, 10) g;
insert into public.jobs (url, title, company, location, status, description, found_at, user_id)
values ('a/1', 'Cashier 1', 'Employer', 'Hazlet, NJ', 'new', repeat('posting 1 ', 200), now() - interval '201 days', '00000000-0000-4000-8000-00000000000b');
update public.jobs set status = 'applied', applied_at = now() - interval '200 days', tailored_resume = 'resume ' || title
 where user_id = '00000000-0000-4000-8000-00000000000a' and title in ('Cashier 1', 'Cashier 2', 'Cashier 3', 'Cashier 4');
update public.jobs set status = 'applied', applied_at = now() - interval '20 days' where user_id = '00000000-0000-4000-8000-00000000000a' and title = 'Cashier 5';
update public.jobs set status = 'applying', found_at = now() - interval '200 days' where user_id = '00000000-0000-4000-8000-00000000000a' and title = 'Cashier 6';
-- Two left in the queue 200 days: one never tried, one tried once.
insert into public.jobs (url, title, company, location, status, description, found_at, user_id, attempts)
values ('a/q-untried', 'Queued untried', 'Employer', 'Hazlet, NJ', 'queued', 'q', now() - interval '200 days', '00000000-0000-4000-8000-00000000000a', 0),
       ('a/q-tried', 'Queued tried', 'Employer', 'Hazlet, NJ', 'queued', 'q', now() - interval '200 days', '00000000-0000-4000-8000-00000000000a', 1);
update public.jobs set status = 'skipped', skip_reason = 'closed', found_at = now() - interval '60 days' where user_id = '00000000-0000-4000-8000-00000000000a' and title in ('Cashier 7', 'Cashier 8');
update public.jobs set status = 'applied', applied_at = now() - interval '200 days' where user_id = '00000000-0000-4000-8000-00000000000a' and title in ('Cashier 9', 'Cashier 10');
insert into public.emails (message_id, job_id, user_id, direction, category, kind, reply_state, subject, body, received_at)
select v.mid, (select id from public.jobs where user_id = '00000000-0000-4000-8000-00000000000a' and title = v.t), '00000000-0000-4000-8000-00000000000a',
       'in', v.cat, v.kind, v.rs, 's', 'a body', now() - v.ago
from (values
  ('m-receipt-1', 'Cashier 1', 'confirmation', 'acknowledgement', 'none', interval '199 days'),
  ('m-interview-9', 'Cashier 9', 'interview', 'interview_invitation', 'none', interval '10 days'),
  ('m-alert-1', null, 'other', 'other', 'none', interval '60 days'),
  ('m-alert-2', null, 'other', 'other', 'none', interval '61 days'),
  ('m-receipt-unlinked', null, 'confirmation', 'acknowledgement', 'none', interval '60 days'),
  ('m-reply-writing', null, 'other', 'other', 'draft', interval '60 days')
) as v(mid, t, cat, kind, rs, ago);
update public.job_events ev set at = coalesce(j.applied_at, j.found_at) from public.jobs j where j.id = ev.job_id and ev.kind <> 'interview';
update public.job_events ev set at = now() - interval '10 days' where ev.kind = 'interview';
-- Lean storage's text cut, as compact_postings makes it: the application's own copy is 600 characters, the catalogue whole.
set app.lean_trim = 'on';
update public.jobs set description = left(description, 600) where user_id = '00000000-0000-4000-8000-00000000000a' and title = 'Cashier 2';
reset app.lean_trim;

set request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
create temporary table cut as select (public.archive_policy() -> 'cut') as c,
  to_char((now() - interval '200 days') at time zone 'UTC', 'YYYY-MM') as old_p;
-- Only if the 200-day applications fall in one month (they do, all at one instant).
do $$
declare
  a uuid := '00000000-0000-4000-8000-00000000000a';
  c jsonb := (select c from cut);
  p text := (select old_p from cut);
  d jsonb := public.archive_digest2(a, p, 'rows', c);
  r jsonb;
begin
  -- Quiet sent applications (1-4, 10; not 9 in an interview, not 5 too recent), the one left untried in the queue, not the one tried, not the one being applied to; their mail and events.
  if (d -> 'jobs' ->> 'rows')::int <> 6 or (d -> 'emails' ->> 'rows')::int <> 1 or (d -> 'job_events' ->> 'rows')::int <> 7 then raise exception 'FAIL: rows digest %', d; end if;
  -- The application's file carries the catalogue's whole text where its own copy was cut.
  perform pg_temp.act_for(a);
  r := public.archive_rows2(a, p, 'rows', c, 'jobs', null, 100);
  if (select count(*) from jsonb_array_elements(r) e where e -> 'x' ? 'catalogue_text') <> 1
     or (select length(e -> 'x' ->> 'catalogue_text') from jsonb_array_elements(r) e where e -> 'r' ->> 'title' = 'Cashier 2') <> 2000 then
    raise exception 'FAIL: the cut copy''s whole text is not in the file';
  end if;
  if exists (select 1 from jsonb_array_elements(r) e where e -> 'r' ->> 'user_id' <> a::text or e ->> 'v' is null) then raise exception 'FAIL: another person''s row, or a row without its version'; end if;
  -- Later cutoffs than the policy allows, or none: refused.
  begin
    perform public.archive_rows2(a, p, 'rows', jsonb_set(c, '{evidence_before}', to_jsonb(now())), 'jobs');
    raise exception 'FAIL: rows with cutoffs too late';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if;
  end;
  begin
    perform public.archive_rows2(a, p, 'rows', '{}', 'jobs');
    raise exception 'FAIL: rows with no cutoffs';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if;
  end;
  -- The same request when the database is calmer: refused (the policy now decides).
  perform set_config('app.archive_db_bytes', '1000', true);
  begin
    perform public.archive_rows2(a, p, 'rows', c, 'jobs');
    raise exception 'FAIL: over-target cutoffs used on a calm database';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if;
  end;
  perform set_config('app.archive_db_bytes', '400000000', true);
  perform pg_temp.act_for(null);
end $$;
set app.archive_db_bytes = '400000000';

-- 4. Nothing recorded that is not stored, not the size, not the rows, not
-- the person's path, not the part due; nothing acted on before recorded.
do $$
declare
  a uuid := '00000000-0000-4000-8000-00000000000a';
  c jsonb := (select c from cut);
  p text := (select old_p from cut);
  d jsonb := public.archive_digest2(a, p, 'rows', c);
  path text := public.archive_object_path(a, 'rows', p, 1);
  t text;
begin
  begin
    perform public.archive_apply(a, 'rows', p, 1);
    raise exception 'FAIL: acted on before recorded';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if;
  end;
  begin
    perform public.archive_record2(a, 'rows', p, c, d, 100, 500, repeat('a', 64), path);
    raise exception 'FAIL: recorded a file not stored';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if;
  end;
  insert into storage.objects (bucket_id, name, metadata) values ('archive', path, '{"size": 100}');
  foreach t in array array[
    format('select public.archive_record2(%L, ''rows'', %L, %L, %L, 99, 500, repeat(''a'', 64), %L)', a, p, c, d, path),
    format('select public.archive_record2(%L, ''rows'', %L, %L, %L, 100, 500, repeat(''a'', 64), %L)', a, p, c, jsonb_set(d, '{jobs,md5}', to_jsonb(md5('x'))), path),
    format('select public.archive_record2(%L, ''rows'', %L, %L, %L, 100, 500, repeat(''a'', 64), %L)', a, p, c, d, public.archive_object_path('00000000-0000-4000-8000-00000000000b', 'rows', p, 1)),
    format('select public.archive_record2(%L, ''rows'', %L, %L, %L, 100, 500, repeat(''a'', 64), %L)', a, p, c, d, public.archive_object_path(a, 'rows', p, 2)),
    format('select public.archive_record2(%L, ''slim'', %L, %L, %L, 100, 500, repeat(''a'', 64), %L)', a, p, c, d, path)] loop
    begin
      execute t;
      raise exception 'FAIL: recorded: %', right(t, 120);
    exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if;
    end;
  end loop;
end $$;

-- 5. A row that changes between the file and the removal is kept.
do $$
declare
  a uuid := '00000000-0000-4000-8000-00000000000a';
  c jsonb := (select c from cut);
  p text := (select old_p from cut);
  r jsonb;
  i int := 0;
begin
  perform public.archive_record2(a, 'rows', p, c, public.archive_digest2(a, p, 'rows', c), 100, 500, repeat('a', 64), public.archive_object_path(a, 'rows', p, 1));
  -- The first call fixes the list; one row a call.
  r := public.archive_apply(a, 'rows', p, 1, 1);
  if (r ->> 'fingerprints')::int <> 6 or (r ->> 'stubs')::int <> 5 or (r ->> 'jobs')::int <> 0 then raise exception 'FAIL: first call %', r; end if;
  -- Now Cashier 3 changes (a late note): it stays, and so does nothing else of it be lost.
  update public.jobs set call_note = 'late' where user_id = a and title = 'Cashier 3';
  loop
    r := public.archive_apply(a, 'rows', p, 1, 1);
    i := i + 1;
    exit when r ->> 'state' = 'removed' or i > 50;
  end loop;
  if r ->> 'state' <> 'removed' then raise exception 'FAIL: not finished %', r; end if;
  if not exists (select 1 from public.jobs where user_id = a and title = 'Cashier 3' and call_note = 'late') then raise exception 'FAIL: a row changed since the file was removed'; end if;
  if (select kept from public.archive_ledger where user_id = a and kind = 'rows' and period = p) <> 1 then raise exception 'FAIL: kept count'; end if;
  if exists (select 1 from public.jobs where user_id = a and title in ('Cashier 1', 'Cashier 2', 'Cashier 4', 'Cashier 10')) then raise exception 'FAIL: archived postings stayed'; end if;
  if exists (select 1 from public.jobs where user_id = a and title = 'Queued untried') then raise exception 'FAIL: the untried queued posting stayed'; end if;
  if (select why from public.posting_seen where user_id = a and url_hash = public.url_fingerprint('a/q-untried')) <> 'scored' then raise exception 'FAIL: the untried queued posting is not remembered for 45 days only'; end if;
  foreach p in array array['Cashier 5', 'Cashier 6', 'Cashier 9', 'Queued tried'] loop
    if not exists (select 1 from public.jobs where user_id = a and title = p) then raise exception 'FAIL: % was removed', p; end if;
  end loop;
  -- Stubs and fingerprints: for every application the file holds, Cashier 3 too (it is in the file).
  if (select count(*) from public.archive_stubs where user_id = a) <> 5 or (select count(*) from public.posting_seen where user_id = a and why = 'archived') <> 5 then raise exception 'FAIL: stubs or fingerprints'; end if;
  -- The queued posting's 45-day memory holds it back now, and lets it go with the others.
  insert into public.jobs (url, title, status, user_id) values ('a/q-untried', 't', 'new', a) on conflict do nothing;
  if exists (select 1 from public.jobs where user_id = a and url = 'a/q-untried') then raise exception 'FAIL: an expired queued posting saved again within 45 days'; end if;
  -- B's posting at the same address keeps its description; A's own go.
  if not exists (select 1 from public.posting_texts where url_hash = public.url_fingerprint('a/1')) then raise exception 'FAIL: B lost a description'; end if;
  if exists (select 1 from public.posting_texts where url_hash = public.url_fingerprint('a/2')) then raise exception 'FAIL: a description nobody holds stayed'; end if;
  if not exists (select 1 from public.posting_texts where url_hash = public.url_fingerprint('a/3')) then raise exception 'FAIL: the kept posting lost its description'; end if;
end $$;

-- A second file of the same month takes the next part.
do $$
declare
  a uuid := '00000000-0000-4000-8000-00000000000a';
  p text := (select old_p from cut);
begin
  if public.archive_next_part(a, 'rows', p) <> 2 then raise exception 'FAIL: next part %', public.archive_next_part(a, 'rows', p); end if;
  if (public.archive_digest2(a, p, 'rows', (select c from cut)) -> 'jobs' ->> 'rows')::int <> 1 then raise exception 'FAIL: the changed posting is not due again'; end if;
end $$;

-- 6. Slim of the recent application's month, under the most pressing level:
-- the 20-day application is younger than 30 days: not taken. The alerts:
-- slim at 30 days; the reply being written never.
do $$
declare
  a uuid := '00000000-0000-4000-8000-00000000000a';
  c jsonb := (select c from cut);
  p text := to_char((now() - interval '60 days') at time zone 'UTC', 'YYYY-MM');
  d jsonb;
  r jsonb;
begin
  d := public.archive_digest2(a, p, 'slim', c);
  perform pg_temp.act_for(a);
  r := public.archive_rows2(a, p, 'slim', c, 'emails', null, 100);
  perform pg_temp.act_for(null);
  if exists (select 1 from jsonb_array_elements(r) e where e -> 'k' ->> 'message_id' = 'm-reply-writing') then raise exception 'FAIL: a reply being written would be slimmed'; end if;
  if (select count(*) from jsonb_array_elements(r) e where e -> 'f' ->> 'body' = 'a body') <> (d -> 'emails' ->> 'rows')::int then raise exception 'FAIL: slim entries %', r; end if;
  insert into storage.objects (bucket_id, name, metadata) values ('archive', public.archive_object_path(a, 'slim', p, 1), '{"size": 50}');
  perform public.archive_record2(a, 'slim', p, c, d, 50, 200, repeat('b', 64), public.archive_object_path(a, 'slim', p, 1));
  r := public.archive_apply(a, 'slim', p, 1);
  if r ->> 'state' <> 'removed' or (r ->> 'emails')::int <> (d -> 'emails' ->> 'rows')::int then raise exception 'FAIL: slim %', r; end if;
  if exists (select 1 from public.emails where message_id in ('m-alert-1', 'm-receipt-unlinked') and (body is not null or archive_ref is null)) then raise exception 'FAIL: slimmed mail kept its body or lost its pointer'; end if;
  if not exists (select 1 from public.emails where message_id = 'm-reply-writing' and body is not null and archive_ref is null) then raise exception 'FAIL: the reply being written was slimmed'; end if;
end $$;

-- 7. The catalogue: a report changes nothing; a text a day old or less, or
-- one any posting still whole refers to, stays; one only a slimmed posting
-- refers to goes, as does one nothing refers to.
insert into public.posting_texts (url_hash, description, first_seen) values
  (public.url_fingerprint('gone/old'), 'nobody', now() - interval '3 days'),
  (public.url_fingerprint('gone/new'), 'nobody yet', now());
insert into public.jobs (url, title, status, applied_at, description, user_id, archive_ref) values ('a/slimmed', 't', 'applied', now() - interval '400 days', null, '00000000-0000-4000-8000-00000000000a', 1);
insert into public.posting_texts (url_hash, description, first_seen) values (public.url_fingerprint('a/slimmed'), 'in the file', now() - interval '3 days')
  on conflict (url_hash) do update set first_seen = excluded.first_seen;
update public.posting_texts set first_seen = now() - interval '3 days' where url_hash in (public.url_fingerprint('a/1'), public.url_fingerprint('a/3'), public.url_fingerprint('a/5'));
do $$
declare
  n bigint := (select count(*) from public.posting_texts);
  r jsonb := public.posting_texts_gc(100, true);
begin
  if (r ->> 'candidates')::int <> 2 or (select count(*) from public.posting_texts) <> n then raise exception 'FAIL: report %', r; end if;
  r := public.posting_texts_gc(100, false);
  if (r ->> 'removed')::int <> 2 then raise exception 'FAIL: gc %', r; end if;
  if exists (select 1 from public.posting_texts where url_hash in (public.url_fingerprint('gone/old'), public.url_fingerprint('a/slimmed'))) then raise exception 'FAIL: texts nothing whole needs stayed'; end if;
  if (select count(*) from public.posting_texts where url_hash in (public.url_fingerprint('gone/new'), public.url_fingerprint('a/1'), public.url_fingerprint('a/3'), public.url_fingerprint('a/5'))) <> 4 then
    raise exception 'FAIL: a text still needed, or a new one, was let go';
  end if;
  if (public.posting_texts_gc(100, false) ->> 'removed')::int <> 0 then raise exception 'FAIL: gc twice'; end if;
end $$;
delete from public.jobs where url = 'a/slimmed';

-- 8. Each person reads only their own stubs and ledger rows and files; the
-- owner writes the new names; a file rows were removed against stays.
begin;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-00000000000a';
set local role authenticated;
do $$ begin
  if (select count(*) from public.archive_stubs) <> 5 then raise exception 'FAIL: A sees % stubs', (select count(*) from public.archive_stubs); end if;
  if (select count(*) from public.archive_ledger) <> 2 then raise exception 'FAIL: A sees % ledger rows', (select count(*) from public.archive_ledger); end if;
  if (select count(*) from storage.objects where bucket_id = 'archive') <> 2 then raise exception 'FAIL: A sees % files', (select count(*) from storage.objects where bucket_id = 'archive'); end if;
end $$;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-00000000000b';
do $$ begin
  if (select count(*) from public.archive_stubs) <> 0 or (select count(*) from public.archive_ledger) <> 0 or (select count(*) from storage.objects where bucket_id = 'archive') <> 0 then
    raise exception 'FAIL: B sees A''s archive';
  end if;
end $$;
rollback;
begin;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
set local role authenticated;
insert into storage.objects (bucket_id, name, metadata) values ('archive', '00000000-0000-4000-8000-00000000000b/2025-02.slim.p3.jsonl.gz', '{"size": 1}');
do $$ begin
  begin
    insert into storage.objects (bucket_id, name) values ('archive', '00000000-0000-4000-8000-00000000000b/2025-13.jsonl.gz');
    raise exception 'FAIL: the owner stored a file under a name that is no period';
  exception when insufficient_privilege then null;
  end;
end $$;
update storage.objects set metadata = '{"size": 2}' where bucket_id = 'archive' and name like '00000000-0000-4000-8000-00000000000a/%';
delete from storage.objects where bucket_id = 'archive' and name like '00000000-0000-4000-8000-00000000000a/%';
commit;
do $$ begin
  if (select count(*) from storage.objects where bucket_id = 'archive' and name like '00000000-0000-4000-8000-00000000000a/%' and metadata ->> 'size' <> '2') <> 2 then
    raise exception 'FAIL: the owner changed or removed a file rows were removed against';
  end if;
  if not exists (select 1 from storage.objects where name = '00000000-0000-4000-8000-00000000000b/2025-02.slim.p3.jsonl.gz') then raise exception 'FAIL: the owner could not store a new name'; end if;
end $$;

-- 9. Never twice: A's archived addresses are not saved again in any status
-- but as an application record; B is free to; the fingerprints and stubs
-- outlive a search change, the 45-day expiry and A's own delete.
reset request.jwt.claim.sub;
insert into public.jobs (url, title, status, user_id) values ('a/2', 't', 'new', '00000000-0000-4000-8000-00000000000a') on conflict do nothing;
insert into public.jobs (url, title, status, user_id) values ('a/2', 't', 'new', '00000000-0000-4000-8000-00000000000b');
update public.posting_seen set seen_on = current_date - 400 where user_id = '00000000-0000-4000-8000-00000000000a';
set request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
do $$ begin perform public.compact_postings('apply'); end $$;
begin;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-00000000000a';
set local role authenticated;
delete from public.posting_seen;
commit;
do $$ begin
  if exists (select 1 from public.jobs where url = 'a/2' and user_id = '00000000-0000-4000-8000-00000000000a') then raise exception 'FAIL: an archived vacancy was saved again'; end if;
  if not exists (select 1 from public.jobs where url = 'a/2' and user_id = '00000000-0000-4000-8000-00000000000b') then raise exception 'FAIL: another person was held back'; end if;
  if (select count(*) from public.posting_seen where user_id = '00000000-0000-4000-8000-00000000000a' and why = 'archived') <> 5 then raise exception 'FAIL: fingerprints let go'; end if;
  if (select count(*) from public.archive_stubs where user_id = '00000000-0000-4000-8000-00000000000a' and company = 'Employer' and title like 'Cashier %' and location = 'Hazlet, NJ') <> 5 then raise exception 'FAIL: stubs'; end if;
end $$;

-- 10. The plan: counts and paths only, and the year's archive of
-- 20261129070000 refused by the adaptive steps.
do $$
declare
  r jsonb := public.archive_plan('00000000-0000-4000-8000-00000000000a');
begin
  if r -> 'policy' ->> 'level' <> 'over' or jsonb_typeof(r -> 'todo') <> 'array' or (r ->> 'stubs')::int <> 5 or (r -> 'archived' ->> 'files')::int <> 2 then raise exception 'FAIL: plan %', r; end if;
  if exists (select 1 from jsonb_array_elements(r -> 'todo') t where t ->> 'path' <> public.archive_object_path('00000000-0000-4000-8000-00000000000a', t ->> 'kind', t ->> 'period', (t ->> 'part')::int)) then raise exception 'FAIL: plan paths'; end if;
  if r::text ~ 'Cashier|Employer|a body' then raise exception 'FAIL: the plan tells contents'; end if;
end $$;
insert into public.archive_ledger (user_id, period, row_counts, ids_digest, bytes, raw_bytes, sha256, path)
values ('00000000-0000-4000-8000-00000000000b', '2020', '{}', '{}', 1, 1, repeat('c', 64), '00000000-0000-4000-8000-00000000000b/2020.jsonl.gz');
do $$ begin
  begin
    perform public.archive_apply('00000000-0000-4000-8000-00000000000b', 'rows', '2020', 1);
    raise exception 'FAIL: the adaptive step acted on a yearly record';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if;
  end;
end $$;

select 'adaptive: all checks passed';
