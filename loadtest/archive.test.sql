-- Archival (migration 20261129070000) on made-up rows, on the production
-- structure (supabase/baseline + the shim + every migration from
-- 20261128060000). Every row that must be kept is checked by name; an
-- exception fails the run. Today is whatever the clock says: rows are dated
-- 2022 (due: three years past), 2024 (only early) and later (not yet).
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
insert into public.search_config (id, user_id, titles, radius_miles) values
  (1, '00000000-0000-4000-8000-00000000000a', array['Cashier'], 25),
  (1, '00000000-0000-4000-8000-00000000000b', array['Cashier'], 25);
-- What Supabase grants on its store; the policies decide the rows.
grant select, insert, update, delete on storage.objects to authenticated;

-- The dates, relative to today, so the test means the same next year.
create temporary table d as select
  make_timestamptz(extract(year from now() at time zone 'UTC')::int - 4, 5, 1, 12, 0, 0, 'UTC') as due,      -- a year ended over 3 years ago
  make_timestamptz(extract(year from now() at time zone 'UTC')::int - 2, 5, 1, 12, 0, 0, 'UTC') as early,    -- ended over 1 year ago
  (extract(year from now() at time zone 'UTC')::int - 4)::text as due_p,
  (extract(year from now() at time zone 'UTC')::int - 2)::text as early_p,
  (extract(year from now() at time zone 'UTC')::int - 1)::text as notyet_p;
grant select on d to authenticated;

insert into public.jobs (url, title, company, status, skip_reason, description, tailored_resume, call_note, found_at, applied_at, confirmed_at, confirm_state, attempts, user_id)
select v.url, 'Cashier', 'Employer', v.status, v.skip_reason, repeat('d', 3000), v.resume, v.note, v.found_at, v.applied_at, v.confirmed_at, v.confirm_state, v.attempts, v.who::uuid
from d, lateral (values
  ('a/applied-old', 'applied', null, 'resume sent', 'a note', d.due - interval '7 days', d.due, d.due + interval '1 day', 'confirmed', 1, '00000000-0000-4000-8000-00000000000a'),
  ('a/interview-old', 'applied', null, 'resume sent', null, d.due - interval '7 days', d.due, null, null, 1, '00000000-0000-4000-8000-00000000000a'),
  ('a/skipped-old', 'skipped', 'score below review threshold', null, null, d.due, null, null, null, 0, '00000000-0000-4000-8000-00000000000a'),
  ('u/shared-old', 'applied', null, 'resume sent', null, d.due, d.due, null, null, 1, '00000000-0000-4000-8000-00000000000a'),
  ('a/keep-mail-this-year', 'applied', null, 'resume sent', null, d.due, d.due, null, null, 1, '00000000-0000-4000-8000-00000000000a'),
  ('a/keep-queued-old', 'queued', null, null, null, d.due, null, null, null, 0, '00000000-0000-4000-8000-00000000000a'),
  ('a/early', 'applied', null, 'resume sent', null, d.early, d.early, null, null, 1, '00000000-0000-4000-8000-00000000000a'),
  ('a/slim-recent-year', 'applied', null, 'resume sent', null, now() - interval '400 days', now() - interval '400 days', null, null, 1, '00000000-0000-4000-8000-00000000000a'),
  ('a/keep-whole-applied-300d', 'applied', null, 'resume sent', null, now() - interval '300 days', now() - interval '300 days', null, null, 1, '00000000-0000-4000-8000-00000000000a'),
  ('u/shared-old', 'applied', null, 'resume sent', null, d.due, d.due, null, null, 1, '00000000-0000-4000-8000-00000000000b'),
  ('b/applied-old', 'applied', null, 'resume sent', null, d.due, d.due, null, null, 1, '00000000-0000-4000-8000-00000000000b')
) as v(url, status, skip_reason, resume, note, found_at, applied_at, confirmed_at, confirm_state, attempts, who);
update public.jobs set score_reason = 'reasoning', ats_gaps = array['gap'] where status = 'applied';

insert into public.emails (message_id, job_id, user_id, direction, category, kind, reply_state, subject, body, received_at)
select v.mid, (select id from public.jobs where url = v.url and user_id = v.who::uuid), v.who::uuid, v.dir, v.cat, v.kind, v.rs, 'subject', 'body', v.at
from d, lateral (values
  ('m-a-receipt-old', 'a/applied-old', 'in', 'confirmation', 'acknowledgement', 'none', d.due + interval '1 day', '00000000-0000-4000-8000-00000000000a'),
  ('m-a-interview-old', 'a/interview-old', 'in', 'interview', 'interview_invitation', 'none', d.due + interval '9 days', '00000000-0000-4000-8000-00000000000a'),
  ('m-a-rejection-this-year', 'a/keep-mail-this-year', 'in', 'rejection', 'rejection', 'none', now() - interval '100 days', '00000000-0000-4000-8000-00000000000a'),
  ('m-a-receipt-unlinked-old', null, 'in', 'confirmation', 'acknowledgement', 'none', d.due, '00000000-0000-4000-8000-00000000000a'),
  ('m-a-alert-old', null, 'in', 'other', 'other', 'none', now() - interval '120 days', '00000000-0000-4000-8000-00000000000a'),
  ('m-a-alert-due', null, 'in', 'other', 'other', 'none', d.due, '00000000-0000-4000-8000-00000000000a'),
  ('m-a-keep-alert-new', null, 'in', 'other', 'other', 'none', now() - interval '30 days', '00000000-0000-4000-8000-00000000000a'),
  ('m-a-keep-other-linked', 'a/keep-whole-applied-300d', 'in', 'other', 'other', 'none', now() - interval '120 days', '00000000-0000-4000-8000-00000000000a'),
  ('m-a-keep-rejection-unlinked', null, 'in', 'rejection', 'rejection', 'none', now() - interval '120 days', '00000000-0000-4000-8000-00000000000a'),
  ('m-a-keep-sent', null, 'out', 'other', 'other', 'sent', now() - interval '120 days', '00000000-0000-4000-8000-00000000000a'),
  ('m-a-keep-draft', null, 'in', 'other', 'other', 'draft', now() - interval '120 days', '00000000-0000-4000-8000-00000000000a'),
  ('m-a-keep-assessment', null, 'in', 'other', 'other', 'none', now() - interval '120 days', '00000000-0000-4000-8000-00000000000a'),
  ('m-a-keep-action', null, 'in', 'action_needed', 'verification_code', 'none', now() - interval '120 days', '00000000-0000-4000-8000-00000000000a'),
  ('m-a-keep-receipt-filed-other', null, 'in', 'other', 'acknowledgement', 'none', now() - interval '120 days', '00000000-0000-4000-8000-00000000000a'),
  ('m-b-receipt-old', 'b/applied-old', 'in', 'confirmation', 'acknowledgement', 'none', d.due + interval '1 day', '00000000-0000-4000-8000-00000000000b'),
  ('m-b-alert-old', null, 'in', 'other', 'other', 'none', now() - interval '120 days', '00000000-0000-4000-8000-00000000000b')
) as v(mid, url, dir, cat, kind, rs, at, who);

insert into public.assessments (user_id, message_id, job_id, kind, status) values
  ('00000000-0000-4000-8000-00000000000a', 'm-a-interview-old', (select id from public.jobs where url = 'a/interview-old'), 'skills_exam', 'completed'),
  ('00000000-0000-4000-8000-00000000000a', 'm-a-keep-assessment', null, 'skills_exam', 'invited');
insert into public.outreach (user_id, job_id, company, state, created_at) values
  ('00000000-0000-4000-8000-00000000000a', (select id from public.jobs where url = 'a/applied-old'), 'Employer', 'sent', (select due from d));
insert into public.site_accounts (user_id, job_id, host, email, password, status) values
  ('00000000-0000-4000-8000-00000000000a', (select id from public.jobs where url = 'a/applied-old'), 'portal.example.test', 'a@example.test', 'not-a-real-one', 'active');
insert into public.runs (user_id, kind, status, started_at) values
  ('00000000-0000-4000-8000-00000000000a', 'discover', 'done', (select due from d)),
  ('00000000-0000-4000-8000-00000000000a', 'discover', 'done', now());

-- Each step was taken when it happened, not today (the triggers wrote them now).
update public.job_events ev set at = coalesce(j.applied_at, j.found_at)
from public.jobs j where j.id = ev.job_id and coalesce(j.applied_at, j.found_at) < now() - interval '1 year';
-- The interview came in a week after applying.
update public.job_events ev set at = (select due from d) + interval '9 days'
from public.jobs j where j.id = ev.job_id and j.url = 'a/interview-old' and ev.kind = 'interview';
-- Cutting and slimming is not work on a posting; their last work was long ago.
set session_replication_role = replica;
update public.jobs set updated_at = coalesce(applied_at, found_at);
set session_replication_role = origin;

-- The file a runner would write: each table's keys in the order archive_rows
-- pages them out, hashed the way archive.mjs hashes them.
-- As the archive job asks (archive.mjs, since 20261212110000): the owner's login acting for the
-- person whose rows are read out (x-act-as), and for nobody afterwards. Without that migration
-- the header changes nothing in what these functions return.
create function pg_temp.act_for(u uuid) returns void language sql as $$
  select set_config('request.headers', case when u is null then '{}' else json_build_object('x-act-as', u)::text end, false)
$$;
create function pg_temp.file_digest(u uuid, p text) returns jsonb language plpgsql as $$
declare
  t text;
  page jsonb;
  after text;
  ids text[];
  out jsonb := '{}';
begin
  foreach t in array array['jobs', 'emails', 'job_events', 'assessments', 'outreach', 'runs'] loop
    ids := '{}';
    after := null;
    loop
      perform pg_temp.act_for(u);
      page := public.archive_rows(u, p, t, after, 2);
      perform pg_temp.act_for(null);
      exit when jsonb_array_length(page) = 0;
      ids := ids || array(select x ->> 'id' from jsonb_array_elements(page) x);
      after := page -> -1 ->> 'id';
    end loop;
    out := out || jsonb_build_object(t, jsonb_build_object('rows', cardinality(ids), 'md5', md5(array_to_string(ids, ','))));
  end loop;
  return out;
end $$;
grant execute on function pg_temp.file_digest(uuid, text) to authenticated;

-- 1. A person is refused every owner step, the ledger's writing and the
-- internal list.
begin;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-00000000000a';
set local role authenticated;
do $$
declare
  calls text[] := array[
    'select public.archive_report()',
    'select public.archive_report(''00000000-0000-4000-8000-00000000000a'')',
    'select public.archive_slim(''00000000-0000-4000-8000-00000000000a'')',
    'select public.archive_mail(''00000000-0000-4000-8000-00000000000a'')',
    'select public.archive_rows(''00000000-0000-4000-8000-00000000000a'', ''2022'', ''jobs'')',
    'select public.archive_record(''00000000-0000-4000-8000-00000000000a'', ''2022'', ''{}'', 1, 1, repeat(''0'', 64), ''x'')',
    'select public.archive_remove(''00000000-0000-4000-8000-00000000000a'', ''2022'')'];
  c text;
begin
  foreach c in array calls loop
    begin
      execute c;
      raise exception 'FAIL: a person ran %', c;
    exception
      when raise_exception then
        if sqlerrm like 'FAIL%' then raise; end if;
        if sqlerrm <> 'owner only' then raise exception 'FAIL: % refused for another reason: %', c, sqlerrm; end if;
      -- Letting go of text or mail with no file first is nobody's since
      -- 20261129100000.
      when insufficient_privilege then
        if c not like '%archive_slim%' and c not like '%archive_mail%' then raise exception 'FAIL: % refused for another reason: %', c, sqlerrm; end if;
    end;
  end loop;
  begin
    insert into public.archive_ledger (user_id, period, row_counts, ids_digest, bytes, raw_bytes, sha256, path)
    values ('00000000-0000-4000-8000-00000000000a', '2022', '{}', '{}', 1, 1, repeat('0', 64), '00000000-0000-4000-8000-00000000000a/2022.jsonl.gz');
    raise exception 'FAIL: a person wrote the ledger';
  exception when insufficient_privilege then null;
  end;
  begin
    perform count(*) from public.archive_pending;
    raise exception 'FAIL: a person read the internal list';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into storage.objects (bucket_id, name) values ('archive', '00000000-0000-4000-8000-00000000000a/2022.jsonl.gz');
    raise exception 'FAIL: a person wrote into the archive store';
  exception when insufficient_privilege then null;
  end;
end $$;
rollback;

-- 2. The report says what each step would touch, and changes nothing.
set request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
do $$
declare
  r jsonb := public.archive_report('00000000-0000-4000-8000-00000000000a');
  everyone jsonb := public.archive_report();
  p jsonb;
  due_p text := (select due_p from d);
  early_p text := (select early_p from d);
begin
  -- Slim: the old applications that are quiet (not the one with mail this
  -- year, not the one under a year old).
  if (r -> 'slim' ->> 'rows')::int <> 5 then raise exception 'FAIL: slim %', r -> 'slim'; end if;
  if (r -> 'mail' ->> 'rows')::int <> 2 then raise exception 'FAIL: mail %', r -> 'mail'; end if;
  if jsonb_array_length(r -> 'periods') <> 2 then raise exception 'FAIL: periods %', r -> 'periods'; end if;
  select x into p from jsonb_array_elements(r -> 'periods') x where x ->> 'period' = due_p;
  if p ->> 'state' <> 'due' then raise exception 'FAIL: due period %', p; end if;
  if p -> 'rows' <> '{"jobs": 4, "emails": 4, "job_events": 5, "assessments": 1, "outreach": 1, "runs": 1}'::jsonb then
    raise exception 'FAIL: due period rows %', p -> 'rows';
  end if;
  select x into p from jsonb_array_elements(r -> 'periods') x where x ->> 'period' = early_p;
  if p ->> 'state' <> 'early' or (p -> 'rows' ->> 'jobs')::int <> 1 then raise exception 'FAIL: early period %', p; end if;
  -- Everybody: B's year too.
  if everyone -> 'periods' <> jsonb_build_array(jsonb_build_object('period', due_p, 'state', 'due', 'people', 2), jsonb_build_object('period', early_p, 'state', 'early', 'people', 1)) then
    raise exception 'FAIL: everybody''s periods %', everyone -> 'periods';
  end if;
  if (everyone -> 'mail' ->> 'rows')::int <> 3 then raise exception 'FAIL: everybody''s mail %', everyone -> 'mail'; end if;
  if (select count(*) from public.jobs) <> 11 or (select count(*) from public.emails) <> 16 then raise exception 'FAIL: the report changed rows'; end if;
end $$;

-- 3. Slim: the record stays, the posting's text goes; once; not work.
do $$
declare n int;
begin
  n := public.archive_slim('00000000-0000-4000-8000-00000000000a', 2);
  n := n + public.archive_slim('00000000-0000-4000-8000-00000000000a', 2);
  n := n + public.archive_slim('00000000-0000-4000-8000-00000000000a', 2);
  if n <> 5 then raise exception 'FAIL: slimmed %', n; end if;
  if public.archive_slim('00000000-0000-4000-8000-00000000000a') <> 0 then raise exception 'FAIL: slimmed twice'; end if;
  if exists (select 1 from public.jobs where url in ('a/applied-old', 'a/slim-recent-year', 'a/early', 'u/shared-old', 'a/interview-old')
             and user_id = '00000000-0000-4000-8000-00000000000a'
             and (description is not null or score_reason is not null or ats_gaps is not null)) then
    raise exception 'FAIL: a slimmed record kept posting text';
  end if;
  if exists (select 1 from public.jobs where url = 'a/applied-old'
             and (tailored_resume is distinct from 'resume sent' or call_note is distinct from 'a note' or title <> 'Cashier' or company <> 'Employer'
                  or applied_at is null or confirmed_at is null or confirm_state <> 'confirmed' or status <> 'applied')) then
    raise exception 'FAIL: a slimmed record lost part of its record';
  end if;
  if exists (select 1 from public.jobs where url = 'a/slim-recent-year' and updated_at > now() - interval '399 days') then
    raise exception 'FAIL: slimming counted as work';
  end if;
  if (select length(description) from public.jobs where url = 'a/keep-mail-this-year') <> 3000
     or (select length(description) from public.jobs where url = 'a/keep-whole-applied-300d') <> 3000
     or (select length(description) from public.jobs where url = 'u/shared-old' and user_id = '00000000-0000-4000-8000-00000000000b') <> 3000 then
    raise exception 'FAIL: a record that must stay whole was slimmed';
  end if;
end $$;
-- A late answer does not fill a slimmed record again from the catalogue.
update public.jobs set status = 'rejected' where url = 'a/slim-recent-year';
do $$ begin
  if (select description from public.jobs where url = 'a/slim-recent-year') is not null then raise exception 'FAIL: a slimmed record was filled again'; end if;
end $$;
-- A posting sent now still takes its own copy.
insert into public.jobs (url, title, status, description, user_id) values ('a/sent-now', 't', 'new', 'posting text', '00000000-0000-4000-8000-00000000000a');
update public.jobs set status = 'applied', applied_at = now() where url = 'a/sent-now';
do $$ begin
  if (select description from public.jobs where url = 'a/sent-now') is distinct from 'posting text' then raise exception 'FAIL: a sent application lost its own copy'; end if;
end $$;
delete from public.job_events where job_id = (select id from public.jobs where url = 'a/sent-now');
delete from public.jobs where url = 'a/sent-now';

-- 4. Mail: only alerts and unlinked "other" mail over 90 days old.
do $$
declare
  n int := public.archive_mail('00000000-0000-4000-8000-00000000000a');
  keep text[] := array['m-a-receipt-old', 'm-a-interview-old', 'm-a-rejection-this-year', 'm-a-receipt-unlinked-old', 'm-a-keep-alert-new',
    'm-a-keep-other-linked', 'm-a-keep-rejection-unlinked', 'm-a-keep-sent', 'm-a-keep-draft', 'm-a-keep-assessment', 'm-a-keep-action', 'm-a-keep-receipt-filed-other',
    'm-b-receipt-old', 'm-b-alert-old'];
  m text;
begin
  if n <> 2 then raise exception 'FAIL: mail removed %', n; end if;
  if public.archive_mail('00000000-0000-4000-8000-00000000000a') <> 0 then raise exception 'FAIL: mail removed twice'; end if;
  foreach m in array keep loop
    if not exists (select 1 from public.emails where message_id = m) then raise exception 'FAIL: % was removed', m; end if;
  end loop;
  if exists (select 1 from public.emails where message_id in ('m-a-alert-old', 'm-a-alert-due')) then raise exception 'FAIL: an old alert stayed'; end if;
end $$;

-- 5. The year's rows, paged; never another person's; not a year not yet past.
do $$
declare
  rows jsonb;
  b_rows jsonb;
begin
  perform pg_temp.act_for('00000000-0000-4000-8000-00000000000a');
  rows := public.archive_rows('00000000-0000-4000-8000-00000000000a', (select due_p from d), 'jobs', null, 1000);
  -- Acting for A, B's rows are not handed out (20261212110000); before it they were, to any session of the owner.
  if exists (select 1 from pg_proc where proname = 'archive_rows' and pronamespace = 'public'::regnamespace and prosrc like '%not acting for this person%') then
    begin
      perform public.archive_rows('00000000-0000-4000-8000-00000000000b', (select due_p from d), 'jobs', null, 1000);
      raise exception 'FAIL: B''s rows read out while acting for A';
    exception when insufficient_privilege then null;
    end;
  end if;
  perform pg_temp.act_for('00000000-0000-4000-8000-00000000000b');
  b_rows := public.archive_rows('00000000-0000-4000-8000-00000000000b', (select due_p from d), 'jobs', null, 1000);
  perform pg_temp.act_for('00000000-0000-4000-8000-00000000000a');
  if jsonb_array_length(rows) <> 4 then raise exception 'FAIL: rows %', jsonb_array_length(rows); end if;
  if exists (select 1 from jsonb_array_elements(rows) x where x ->> 'user_id' <> '00000000-0000-4000-8000-00000000000a') then raise exception 'FAIL: another person''s row in the file'; end if;
  if exists (select 1 from jsonb_array_elements(rows) x where x ->> 'url' in ('a/keep-mail-this-year', 'a/keep-queued-old')) then raise exception 'FAIL: a row in play went into the file'; end if;
  if jsonb_array_length(b_rows) <> 2 then raise exception 'FAIL: B''s rows %', jsonb_array_length(b_rows); end if;
  begin
    perform public.archive_rows('00000000-0000-4000-8000-00000000000a', (select notyet_p from d), 'jobs');
    raise exception 'FAIL: rows of a year not yet past';
  exception when raise_exception then
    if sqlerrm like 'FAIL%' then raise; end if;
  end;
  perform pg_temp.act_for(null);
  if pg_temp.file_digest('00000000-0000-4000-8000-00000000000a', (select due_p from d)) <> public.archive_digest('00000000-0000-4000-8000-00000000000a', (select due_p from d)) then
    raise exception 'FAIL: the file''s keys and the database''s differ';
  end if;
end $$;

-- 6. Nothing is removed without its archive recorded, and nothing is
-- recorded that is not stored, not whole, not the person's, or not due.
do $$
declare
  a uuid := '00000000-0000-4000-8000-00000000000a';
  p text := (select due_p from d);
  path text := a::text || '/' || p || '.jsonl.gz';
  dig jsonb := pg_temp.file_digest(a, p);
begin
  begin
    perform public.archive_remove(a, p);
    raise exception 'FAIL: removed before recorded';
  exception when raise_exception then
    if sqlerrm like 'FAIL%' then raise; end if;
  end;
  begin
    perform public.archive_record(a, p, dig, 1000, 5000, repeat('a', 64), path);
    raise exception 'FAIL: recorded a file not stored';
  exception when raise_exception then
    if sqlerrm like 'FAIL%' then raise; end if;
  end;
end $$;

-- The runner (the owner) stores the file; a person cannot see another's.
begin;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
set local role authenticated;
insert into storage.objects (bucket_id, name, metadata)
select 'archive', '00000000-0000-4000-8000-00000000000a/' || due_p || '.jsonl.gz', '{"size": 1000}' from d;
insert into storage.objects (bucket_id, name, metadata)
select 'archive', '00000000-0000-4000-8000-00000000000a/' || early_p || '.jsonl.gz', '{"size": 900}' from d;
insert into storage.objects (bucket_id, name, metadata)
select 'archive', '00000000-0000-4000-8000-00000000000b/' || due_p || '.jsonl.gz', '{"size": 800}' from d;
do $$ begin
  begin
    insert into storage.objects (bucket_id, name) values ('archive', 'elsewhere/notes.txt');
    raise exception 'FAIL: the owner stored a file outside a person''s archive path';
  exception when insufficient_privilege then null;
  end;
end $$;
commit;
begin;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-00000000000a';
set local role authenticated;
do $$ begin
  if (select count(*) from storage.objects where bucket_id = 'archive') <> 2 then raise exception 'FAIL: A sees % archive files', (select count(*) from storage.objects where bucket_id = 'archive'); end if;
  if exists (select 1 from storage.objects where bucket_id = 'archive' and name like '00000000-0000-4000-8000-00000000000b/%') then raise exception 'FAIL: A sees B''s archive'; end if;
  update storage.objects set metadata = '{"size": 1}' where bucket_id = 'archive';
  delete from storage.objects where bucket_id = 'archive';
end $$;
commit;
do $$ begin
  if (select count(*) from storage.objects where bucket_id = 'archive' and metadata ->> 'size' <> '1') <> 3 then raise exception 'FAIL: a person changed or removed an archive file'; end if;
end $$;

do $$
declare
  a uuid := '00000000-0000-4000-8000-00000000000a';
  p text := (select due_p from d);
  path text := a::text || '/' || p || '.jsonl.gz';
  dig jsonb := pg_temp.file_digest(a, p);
  bad jsonb := jsonb_set(dig, '{emails,md5}', to_jsonb(md5('another row')));
  lid bigint;
  c text;
  tries text[] := array[
    format('select public.archive_record(%L, %L, %L, 999, 5000, repeat(''a'', 64), %L)', a, p, dig, path),
    format('select public.archive_record(%L, %L, %L, 1000, 5000, repeat(''a'', 64), %L)', a, p, bad, path),
    format('select public.archive_record(%L, %L, %L, 1000, 5000, repeat(''a'', 64), %L)', a, p, dig, '00000000-0000-4000-8000-00000000000b/' || p || '.jsonl.gz'),
    format('select public.archive_record(%L, %L, %L, 1000, 5000, ''not a hash'', %L)', a, p, dig, path),
    format('select public.archive_record(%L, %L, %L, 900, 4000, repeat(''a'', 64), %L)', a, (select early_p from d), pg_temp.file_digest(a, (select early_p from d)), a::text || '/' || (select early_p from d) || '.jsonl.gz')];
begin
  foreach c in array tries loop
    begin
      execute c;
      raise exception 'FAIL: recorded: %', right(c, 140);
    exception when raise_exception or check_violation then
      if sqlerrm like 'FAIL%' then raise; end if;
    end;
  end loop;
  lid := public.archive_record(a, p, dig, 1000, 5000, repeat('a', 64), path);
  if lid is null then raise exception 'FAIL: not recorded'; end if;
  -- A newer file of the same year may replace a record nothing was removed against.
  if public.archive_record(a, p, dig, 1000, 5000, repeat('b', 64), path) <> lid then raise exception 'FAIL: the record was not replaced in place'; end if;
  if (select sha256 from public.archive_ledger where id = lid) <> repeat('b', 64) then raise exception 'FAIL: the newer hash was not kept'; end if;
  -- The old alert of that year went with the mail step: three of its four mails.
  if (select row_counts from public.archive_ledger where id = lid) <> '{"jobs": 4, "emails": 3, "job_events": 5, "assessments": 1, "outreach": 1, "runs": 1}'::jsonb then
    raise exception 'FAIL: ledger counts %', (select row_counts from public.archive_ledger where id = lid);
  end if;
  -- Early, when asked.
  perform public.archive_record(a, (select early_p from d), pg_temp.file_digest(a, (select early_p from d)), 900, 4000, repeat('c', 64), a::text || '/' || (select early_p from d) || '.jsonl.gz', true);
  -- B's year, recorded; its file then goes missing.
  perform public.archive_record('00000000-0000-4000-8000-00000000000b', p, pg_temp.file_digest('00000000-0000-4000-8000-00000000000b', p), 800, 3000, repeat('d', 64), '00000000-0000-4000-8000-00000000000b/' || p || '.jsonl.gz');
end $$;

-- Each person sees only their own ledger rows.
begin;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-00000000000a';
set local role authenticated;
do $$ begin
  if (select count(*) from public.archive_ledger) <> 2 then raise exception 'FAIL: A sees % ledger rows', (select count(*) from public.archive_ledger); end if;
end $$;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-00000000000b';
do $$ begin
  if (select count(*) from public.archive_ledger) <> 1 then raise exception 'FAIL: B sees % ledger rows', (select count(*) from public.archive_ledger); end if;
end $$;
rollback;

-- A file not removed against may still be replaced or removed by the owner.
begin;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
set local role authenticated;
delete from storage.objects where bucket_id = 'archive' and name like '00000000-0000-4000-8000-00000000000b/%';
commit;
do $$ begin
  if exists (select 1 from storage.objects where name like '00000000-0000-4000-8000-00000000000b/%') then raise exception 'FAIL: the owner could not remove an unremoved file'; end if;
  begin
    perform public.archive_remove('00000000-0000-4000-8000-00000000000b', (select due_p from d));
    raise exception 'FAIL: removed with the file missing';
  exception when raise_exception then
    if sqlerrm like 'FAIL%' then raise; end if;
  end;
end $$;

-- 7. Something changed after the file was written: not removed.
insert into public.emails (message_id, user_id, direction, category, received_at)
select 'm-a-late-arrival', '00000000-0000-4000-8000-00000000000a', 'in', 'confirmation', due from d;
do $$ begin
  begin
    perform public.archive_remove('00000000-0000-4000-8000-00000000000a', (select due_p from d));
    raise exception 'FAIL: removed what the file does not hold';
  exception when raise_exception then
    if sqlerrm like 'FAIL%' then raise; end if;
  end;
end $$;
delete from public.emails where message_id = 'm-a-late-arrival';

-- 8. Removal, a row of each table a call.
do $$
declare
  r jsonb;
  i int := 0;
begin
  loop
    r := public.archive_remove('00000000-0000-4000-8000-00000000000a', (select due_p from d), 1);
    i := i + 1;
    exit when r ->> 'state' = 'removed' or i > 50;
    if i = 1 and (r ->> 'fingerprints')::int <> 4 then raise exception 'FAIL: fingerprints %', r; end if;
    if i = 1 and (r ->> 'jobs')::int <> 0 then raise exception 'FAIL: a posting went before what points at it'; end if;
  end loop;
  if r ->> 'state' <> 'removed' then raise exception 'FAIL: removal did not finish %', r; end if;
  if public.archive_remove('00000000-0000-4000-8000-00000000000a', (select due_p from d)) ->> 'state' <> 'removed' then raise exception 'FAIL: removing again'; end if;
end $$;

-- What must remain, and what must not.
do $$
declare
  a uuid := '00000000-0000-4000-8000-00000000000a';
  b uuid := '00000000-0000-4000-8000-00000000000b';
  u text;
begin
  foreach u in array array['a/applied-old', 'a/interview-old', 'a/skipped-old', 'u/shared-old'] loop
    if exists (select 1 from public.jobs where url = u and user_id = a) then raise exception 'FAIL: archived % stayed', u; end if;
    if not exists (select 1 from public.posting_seen where user_id = a and url_hash = public.url_fingerprint(u) and why = 'archived') then raise exception 'FAIL: % removed without its fingerprint', u; end if;
  end loop;
  foreach u in array array['a/keep-mail-this-year', 'a/keep-queued-old', 'a/early', 'a/slim-recent-year', 'a/keep-whole-applied-300d'] loop
    if not exists (select 1 from public.jobs where url = u and user_id = a) then raise exception 'FAIL: % was removed', u; end if;
  end loop;
  if exists (select 1 from public.emails where message_id in ('m-a-receipt-old', 'm-a-interview-old', 'm-a-receipt-unlinked-old')) then raise exception 'FAIL: archived mail stayed'; end if;
  if (select count(*) from public.emails where user_id = a) <> 9 then raise exception 'FAIL: A''s mail left %', (select count(*) from public.emails where user_id = a); end if;
  if exists (select 1 from public.job_events ev where ev.user_id = a and not exists (select 1 from public.jobs j where j.id = ev.job_id)) then raise exception 'FAIL: events of removed postings stayed'; end if;
  if exists (select 1 from public.assessments where user_id = a and message_id = 'm-a-interview-old') then raise exception 'FAIL: the archived assessment stayed'; end if;
  if not exists (select 1 from public.assessments where user_id = a and message_id = 'm-a-keep-assessment') then raise exception 'FAIL: an assessment not archived was removed'; end if;
  if exists (select 1 from public.outreach where user_id = a) then raise exception 'FAIL: the archived outreach stayed'; end if;
  if (select count(*) from public.runs where user_id = a) <> 1 then raise exception 'FAIL: runs'; end if;
  if not exists (select 1 from public.site_accounts where user_id = a and host = 'portal.example.test' and job_id is null) then raise exception 'FAIL: the saved sign-in went with the posting'; end if;
  -- The shared descriptions: gone where nobody holds the posting, kept where B does.
  if exists (select 1 from public.posting_texts where url_hash in (public.url_fingerprint('a/applied-old'), public.url_fingerprint('a/skipped-old'), public.url_fingerprint('a/interview-old'))) then
    raise exception 'FAIL: the description of a posting nobody holds stayed';
  end if;
  if not exists (select 1 from public.posting_texts where url_hash = public.url_fingerprint('u/shared-old')) then raise exception 'FAIL: B''s posting lost its description'; end if;
  if not exists (select 1 from public.posting_texts where url_hash = public.url_fingerprint('a/keep-mail-this-year')) then raise exception 'FAIL: a kept posting lost its description'; end if;
  -- B: untouched, the shared address included, and no fingerprint of A's.
  if (select count(*) from public.jobs where user_id = b) <> 2 or (select count(*) from public.emails where user_id = b) <> 2 then raise exception 'FAIL: B''s rows changed'; end if;
  if exists (select 1 from public.posting_seen where user_id = b) then raise exception 'FAIL: B was given A''s fingerprints'; end if;
  if (select state from public.archive_ledger where user_id = a and period = (select due_p from d)) <> 'removed' then raise exception 'FAIL: ledger state'; end if;
  if exists (select 1 from public.archive_pending) and (select count(*) from public.archive_pending p join public.archive_ledger l on l.id = p.ledger_id where l.state = 'removed') > 0 then raise exception 'FAIL: the removal list kept rows'; end if;
end $$;

-- The archived file is now the only copy: never replaced or removed, and
-- never recorded over.
begin;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
set local role authenticated;
update storage.objects set metadata = '{"size": 2}' where bucket_id = 'archive' and name like '00000000-0000-4000-8000-00000000000a/%';
delete from storage.objects where bucket_id = 'archive' and name like '00000000-0000-4000-8000-00000000000a/%';
commit;
do $$ begin
  if not exists (select 1 from storage.objects where name = '00000000-0000-4000-8000-00000000000a/' || (select due_p from d) || '.jsonl.gz' and metadata ->> 'size' = '1000') then
    raise exception 'FAIL: the owner changed or removed a file rows were removed against';
  end if;
  if exists (select 1 from storage.objects where name = '00000000-0000-4000-8000-00000000000a/' || (select early_p from d) || '.jsonl.gz') then
    raise exception 'FAIL: the owner could not remove a file nothing was removed against';
  end if;
  begin
    perform public.archive_record('00000000-0000-4000-8000-00000000000a', (select due_p from d), public.archive_digest('00000000-0000-4000-8000-00000000000a', (select due_p from d)), 1000, 5000, repeat('e', 64), '00000000-0000-4000-8000-00000000000a/' || (select due_p from d) || '.jsonl.gz');
    raise exception 'FAIL: recorded over an archive that rows were removed against';
  exception when raise_exception then
    if sqlerrm like 'FAIL%' then raise; end if;
  end;
end $$;

-- 9. The fingerprints hold: the same vacancy is not saved again for A, in
-- any status but as an application record; B is free to; a search changed,
-- the 45-day expiry, and A's own delete leave them.
reset request.jwt.claim.sub;
insert into public.jobs (url, title, status, user_id) values ('a/applied-old', 't', 'new', '00000000-0000-4000-8000-00000000000a') on conflict do nothing;
insert into public.jobs (url, title, status, user_id) values ('a/skipped-old', 't', 'review', '00000000-0000-4000-8000-00000000000a') on conflict do nothing;
insert into public.jobs (url, title, status, user_id) values ('a/applied-old', 't', 'new', '00000000-0000-4000-8000-00000000000b');
insert into public.jobs (url, title, status, applied_at, user_id) values ('u/shared-old', 't', 'applied', now(), '00000000-0000-4000-8000-00000000000a');
do $$ begin
  if exists (select 1 from public.jobs where url in ('a/applied-old', 'a/skipped-old') and user_id = '00000000-0000-4000-8000-00000000000a') then raise exception 'FAIL: an archived vacancy was saved again'; end if;
  if not exists (select 1 from public.jobs where url = 'a/applied-old' and user_id = '00000000-0000-4000-8000-00000000000b') then raise exception 'FAIL: another person was held back'; end if;
  if not exists (select 1 from public.jobs where url = 'u/shared-old' and user_id = '00000000-0000-4000-8000-00000000000a' and status = 'applied') then raise exception 'FAIL: an application record was held back'; end if;
end $$;
delete from public.jobs where url = 'u/shared-old' and user_id = '00000000-0000-4000-8000-00000000000a';

update public.search_config set radius_miles = 50 where user_id = '00000000-0000-4000-8000-00000000000a';
update public.posting_seen set seen_on = current_date - 400, why = 'far' where user_id = '00000000-0000-4000-8000-00000000000a';
set request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
do $$
declare r jsonb := public.compact_postings('report');
begin
  if (r ->> 'expired')::int <> 0 then raise exception 'FAIL: archived fingerprints counted as expiring %', r; end if;
  perform public.compact_postings('apply');
end $$;
begin;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-00000000000a';
set local role authenticated;
delete from public.posting_seen;
commit;
do $$ begin
  if (select count(*) from public.posting_seen where user_id = '00000000-0000-4000-8000-00000000000a' and why = 'archived') <> 4 then
    raise exception 'FAIL: archived fingerprints were let go (% left)', (select count(*) from public.posting_seen where user_id = '00000000-0000-4000-8000-00000000000a' and why = 'archived');
  end if;
end $$;

-- 10. The report afterwards: the archived year is told as removed.
do $$
declare r jsonb := public.archive_report('00000000-0000-4000-8000-00000000000a');
begin
  if (r -> 'archived' ->> 'removed')::int <> 1 or (r -> 'archived' ->> 'files')::int <> 2 or (r ->> 'fingerprints')::int <> 4 then raise exception 'FAIL: report after %', r; end if;
  if not exists (select 1 from jsonb_array_elements(r -> 'periods') x where x ->> 'period' = (select due_p from d) and x ->> 'ledger' = 'removed' and (x -> 'rows' ->> 'jobs')::int = 0) then
    raise exception 'FAIL: the removed year %', r -> 'periods';
  end if;
end $$;

select 'archive: all checks passed';
