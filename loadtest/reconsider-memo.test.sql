-- The reconsider step with its normal forms kept (20261205100000) decides
-- exactly what the function it replaces decided (20261129170000, loaded here
-- by the workflow as public.questionnaire_reconsider_old): the same postings
-- sent back, for an answer saved, a profile field, a statement, and both
-- together; and what is kept is nobody's to read. Made-up rows. An exception
-- fails the run.
insert into auth.users (id, email) values ('00000000-0000-4000-8000-0000000000c1', 'memo@example.test') on conflict do nothing;
insert into public.app_owner (user_id) select '00000000-0000-4000-8000-0000000000c1' where not exists (select 1 from public.app_owner);
insert into public.profile (id, user_id, full_name)
  values (1, '00000000-0000-4000-8000-0000000000c1', 'Memo Example') on conflict (user_id) do nothing;
alter table public.answers disable trigger user;
insert into public.answers (user_id, q_key, question, answer, confirmed, provenance)
select '00000000-0000-4000-8000-0000000000c1', 'k' || g || ' ' || q.t, q.t || case when g % 4 = 0 then ' at Example Freight ' || g else '' end, case when g <= 40 then 'Yes' else '' end, g <= 40, case when g % 3 = 0 then 'person' end
from generate_series(1, 60) g,
     lateral (select (array['Are you willing to work weekends', 'Do you have a valid driver license', 'Have you used a pallet jack before', 'Are you able to lift fifty pounds'])[1 + g % 4] as t) q;
insert into public.answers (user_id, q_key, question, answer, confirmed, provenance) values
  ('00000000-0000-4000-8000-0000000000c1', 'do you have any relatives currently working for this employer', 'Do you have any relatives currently working for Example Freight?', 'No', true, 'person');
alter table public.answers enable trigger user;
insert into public.jobs (user_id, title, company, url, status, help_reason, last_error)
select '00000000-0000-4000-8000-0000000000c1', 'Dock Lead ' || g, 'Example Freight ' || g || ' Inc', 'https://jobs.example.test/memo/' || g, 'needs_help', 'incomplete',
       'Stopped before clicking: required answers missing: ' || case g % 5
         when 0 then 'Will you now or in the future require sponsorship for employment visa status?'
         when 1 then 'Will you now or in the future require sponsorship for employment visa status?; Are you willing to work weekends?'
         when 2 then 'Do you have any relatives currently working for Example Freight ' || g || '?; Have you used a pallet jack before?'
         when 3 then 'Have you ever been employed by Example Freight ' || g || ' or its affiliates?; Do you have a forklift certification?'
         else 'Are you able to lift fifty pounds?; Are you legally authorized to work in the United States?' end
from generate_series(1, 40) g;

create function pg_temp.moved_by(which text, said text[], fields text[]) returns text language plpgsql as $$
declare n integer; got text;
begin
  if which = 'old' then n := public.questionnaire_reconsider_old('00000000-0000-4000-8000-0000000000c1', said, fields);
  else n := public.questionnaire_reconsider('00000000-0000-4000-8000-0000000000c1', said, fields); end if;
  select n::text || ':' || coalesce(string_agg(title, ',' order by title), '') into got from public.jobs
   where user_id = '00000000-0000-4000-8000-0000000000c1' and status = 'queued';
  update public.jobs set status = 'needs_help', help_reason = 'incomplete' where user_id = '00000000-0000-4000-8000-0000000000c1' and status = 'queued';
  return got;
end $$;

do $$
declare
  c record;
  a text;
  b text;
  some_moved boolean := false;
begin
  for c in select * from (values
      (array['Will you now or in the future require sponsorship for employment visa status?'], null::text[]),
      (array['Are you willing to work weekends?', 'are you willing to work weekends'], null),
      (array['Do you have any relatives currently working for Example Freight 7?'], null),
      (array['Do you have a forklift certification?'], null),
      (array['a question no posting asks'], null),
      (null, array['needs_sponsorship']),
      (null, array['work_authorized']),
      (null, array['statement:relatives']),
      (null, array['statement:resume_complete']),
      (array['Are you able to lift fifty pounds?'], array['work_authorized']),
      (array[]::text[], array[]::text[])) as v(said, fields) loop
    a := pg_temp.moved_by('old', c.said, c.fields);
    b := pg_temp.moved_by('new', c.said, c.fields);
    if a is distinct from b then
      raise exception 'FAIL: said % fields %: the old function moved [%], the new one [%]', c.said, c.fields, a, b;
    end if;
    if a !~ '^0:' then some_moved := true; end if;
  end loop;
  if not some_moved then raise exception 'FAIL: the scenario moved nothing, so it shows nothing'; end if;
  -- A second pass, with every form now kept, decides the same.
  for c in select * from (values (array['Will you now or in the future require sponsorship for employment visa status?'], null::text[]), (null, array['needs_sponsorship'])) as v(said, fields) loop
    if pg_temp.moved_by('old', c.said, c.fields) is distinct from pg_temp.moved_by('new', c.said, c.fields) then raise exception 'FAIL: differs with the forms kept'; end if;
  end loop;
  if (select count(*) from public.question_key_memo) = 0 then raise exception 'FAIL: nothing was kept'; end if;
end $$;

-- What is kept is nobody's to read or call: not a signed-in person, not anonymous.
do $$
declare r text;
begin
  foreach r in array array['authenticated', 'anon'] loop
    if has_table_privilege(r, 'public.question_key_memo', 'select') or has_table_privilege(r, 'public.question_key_memo', 'insert')
       or has_function_privilege(r, 'public.question_key_cached(text, text)', 'execute')
       or has_function_privilege(r, 'public.question_profile_field_cached(text)', 'execute')
       or has_function_privilege(r, 'public.question_statement_cached(text)', 'execute')
       or has_function_privilege(r, 'public.question_person_only_cached(text, text[])', 'execute')
       or has_function_privilege(r, 'public.questionnaire_reconsider(uuid, text[], text[])', 'execute') then
      raise exception 'FAIL: % can reach what is kept', r;
    end if;
  end loop;
  if not (select relrowsecurity from pg_class where oid = 'public.question_key_memo'::regclass) then raise exception 'FAIL: row level security is off'; end if;
end $$;
select 'reconsider memo: the same postings as the old function in every case; kept forms unreadable';
