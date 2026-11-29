-- A press in a note holds a posting as a press on the record does
-- (migration 20261129130000), on made-up rows, on the production structure
-- (supabase/baseline + the shim + the migrations before it). First the
-- database's reading of a note is held to the engine's, on one list of
-- examples (loadtest/pressed-notes.json); then a person saves the answer a
-- set of parked postings waits on, under row-level security, and each is
-- checked by name: back in the queue, or left exactly as it was. And the
-- columns a fix's offer is written in are there and writable by the person.
-- An exception fails the run. Run from the repository's root.
\set corpus `cat loadtest/pressed-notes.json`
create temporary table corpus as select :'corpus'::jsonb as c;

do $$
declare
  e jsonb;
  bad int := 0;
begin
  for e in select * from jsonb_array_elements((select c from corpus) -> 'notes') loop
    if public.note_says_pressed(e ->> 'note') is distinct from (e ->> 'sql')::boolean then
      raise warning 'note: % -> % (want %)', left(e ->> 'note', 70), public.note_says_pressed(e ->> 'note'), e ->> 'sql';
      bad := bad + 1;
    end if;
  end loop;
  if public.note_says_pressed(null) then raise exception 'FAIL: no note read as a press'; end if;
  if bad > 0 then raise exception 'FAIL: % note(s) read differently from the list', bad; end if;
  if jsonb_array_length((select c from corpus) -> 'notes') < 10 then raise exception 'FAIL: the list of examples is missing'; end if;
end $$;

insert into auth.users (id, email) values ('00000000-0000-4000-8000-000000000001', 'owner@example.test');
insert into public.app_owner (user_id) values ('00000000-0000-4000-8000-000000000001');
insert into public.profile (id, user_id, full_name, email) values (1, '00000000-0000-4000-8000-000000000001', 'Owner Example', 'owner@example.test');

-- Every posting waits on the one question "Desired hours (per week)".
insert into public.jobs (url, title, company, status, help_reason, last_error, submitted_at, attempts, user_id) values
  ('p/plain', 't', 'Example Co', 'needs_help', 'incomplete',
   'Filled 12 fields, but 1 required item is still empty — submitting would be rejected. Stopped before clicking: Desired hours (per week)', null, 3, '00000000-0000-4000-8000-000000000001'),
  ('p/refused', 't', 'Example Co', 'needs_help', 'incomplete',
   'Filled 8 fields and pressed Submit; the form refused it, and 1 question(s) on it have no answer on file (they are on the Answers page). Stopped on: Desired hours (per week)', null, 3, '00000000-0000-4000-8000-000000000001'),
  ('p/pressed-note', 't', 'Example Co', 'needs_help', 'incomplete',
   'Clicked submit after filling 9 fields; it may have gone through. Stopped before clicking: Desired hours (per week)', null, 3, '00000000-0000-4000-8000-000000000001'),
  ('p/left-the-form', 't', 'Example Co', 'needs_help', 'incomplete',
   'Search for Jobs page is loaded. Stopped before clicking: Desired hours (per week)', null, 3, '00000000-0000-4000-8000-000000000001'),
  ('p/on-the-record', 't', 'Example Co', 'needs_help', 'incomplete',
   'Filled 12 fields, but 1 required item is still empty — submitting would be rejected. Stopped before clicking: Desired hours (per week)', now() - interval '2 hours', 3, '00000000-0000-4000-8000-000000000001'),
  ('p/unconfirmed', 't', 'Example Co', 'needs_help', 'unconfirmed',
   'Filled 12 fields, but 1 required item is still empty — submitting would be rejected. Stopped before clicking: Desired hours (per week)', null, 3, '00000000-0000-4000-8000-000000000001');
insert into public.answers (q_key, question, answer, confirmed, options, user_id) values
  ('desired hours  per week', 'Desired hours (per week)', '', false, '[]', '00000000-0000-4000-8000-000000000001');

create temporary table was as select url, status, help_reason, last_error, attempts, submitted_at from public.jobs;
grant select on was to authenticated;
create or replace function pg_temp.state(u text) returns text language sql as $$
  select status || '/' || coalesce(help_reason, '-') from public.jobs where url = u
$$;
create or replace function pg_temp.unchanged(u text) returns boolean language sql as $$
  select j.status = w.status and j.help_reason is not distinct from w.help_reason and j.attempts = w.attempts
     and j.last_error is not distinct from w.last_error and j.submitted_at is not distinct from w.submitted_at
    from public.jobs j join was w using (url) where j.url = u
$$;

-- The person answers the question on the Answers page.
begin;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
set local role authenticated;
update public.answers set answer = '30', confirmed = true where q_key = 'desired hours  per week';
commit;

do $$
declare u text;
begin
  if pg_temp.state('p/plain') <> 'queued/-' then raise exception 'FAIL: a posting stopped before its Submit on the answered question did not come back (%)', pg_temp.state('p/plain'); end if;
  if pg_temp.state('p/refused') <> 'queued/-' then raise exception 'FAIL: a press the form itself refused, on the answered question, did not come back (%)', pg_temp.state('p/refused'); end if;
  foreach u in array array['p/pressed-note', 'p/left-the-form', 'p/on-the-record', 'p/unconfirmed'] loop
    if not pg_temp.unchanged(u) then raise exception 'FAIL: % came back though its Submit was or may have been pressed (%)', u, pg_temp.state(u); end if;
  end loop;
end $$;

-- What a fix's offer is written in: there, empty, and the person's own to write.
do $$
begin
  if (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'jobs' and column_name in ('reoffered_for', 'reoffered_at')) <> 2 then
    raise exception 'FAIL: jobs.reoffered_for / reoffered_at are not there';
  end if;
  if exists (select 1 from public.jobs where reoffered_for is not null or reoffered_at is not null) then
    raise exception 'FAIL: a row was given an offer it was never made';
  end if;
end $$;
begin;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
set local role authenticated;
update public.jobs set reoffered_for = 'sf-registration', reoffered_at = now() where url = 'p/plain';
commit;
do $$
begin
  if (select reoffered_for from public.jobs where url = 'p/plain') is distinct from 'sf-registration' then
    raise exception 'FAIL: the person could not write the fix an offer was made for';
  end if;
end $$;

select 'pressed: a press in a note holds a posting; the form''s own refusal comes back once answered; offers are written down';
