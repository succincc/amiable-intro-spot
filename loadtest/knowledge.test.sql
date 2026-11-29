-- The candidate knowledge's table (migration 20261130140000) and the review's
-- one-answer save (src/lib/review.server.ts saveKnowledgeItem) on made-up
-- rows, on the production structure with every migration applied: each
-- person reads and writes only their own summary; saving the person's own
-- answer to the one fact (years of SQL) and a rule's answer, from it, to each
-- waiting wording sends back the postings it settles, and no other; an
-- emptied workspace takes its summary with it. An exception fails the run.
--
--   psql -d <db> -v ON_ERROR_STOP=1 -f loadtest/knowledge.test.sql

begin;

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000000a1', 'k-owner@example.test'),
  ('00000000-0000-4000-8000-0000000000a2', 'k-member@example.test')
on conflict do nothing;
insert into public.app_owner (user_id)
select '00000000-0000-4000-8000-0000000000a1' where not exists (select 1 from public.app_owner);
insert into public.members (user_id, email, full_name, status) values
  ('00000000-0000-4000-8000-0000000000a2', 'k-member@example.test', 'Member Example', 'approved')
on conflict do nothing;
insert into public.profile (id, user_id, full_name, email) values
  (1, '00000000-0000-4000-8000-0000000000a2', 'Member Example', 'k-member@example.test')
on conflict do nothing;
-- Two wordings of one fact waiting, and a posting that also waits on something else.
insert into public.answers (q_key, question, answer, confirmed, generated, reusable, user_id) values
  ('do you have at least 3 years of sql experience', 'Do you have at least 3 years of SQL experience?', '', false, false, true, '00000000-0000-4000-8000-0000000000a2'),
  ('how many years of sql experience do you have', 'How many years of SQL experience do you have?', '', false, false, true, '00000000-0000-4000-8000-0000000000a2'),
  ('what is your cumulative gpa', 'What is your cumulative GPA?', '', false, false, true, '00000000-0000-4000-8000-0000000000a2');
insert into public.jobs (url, title, company, status, help_reason, last_error, attempts, user_id)
select v.url, 't', 'Example Co', 'needs_help', 'incomplete',
       'Filled 9 fields, but required items are still empty — submitting would be rejected. Stopped before clicking: ' || v.stops, 3,
       '00000000-0000-4000-8000-0000000000a2'::uuid
from (values
  ('k/sql-both', 'Do you have at least 3 years of SQL experience?; How many years of SQL experience do you have?'),
  ('k/sql-and-gpa', 'Do you have at least 3 years of SQL experience?; What is your cumulative GPA?')
) as v(url, stops);

-- 1. Each person's own summary, and nobody else's.
set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000a2';
set role authenticated;
insert into public.candidate_knowledge (summary) values ('{"version":1,"verified":[],"derived":[],"unknown":[],"missing":[],"counts":{}}');
do $$
begin
  if (select count(*) from public.candidate_knowledge) <> 1 then raise exception 'FAIL: the person cannot read their own summary'; end if;
  if (select user_id from public.candidate_knowledge) <> '00000000-0000-4000-8000-0000000000a2'::uuid then raise exception 'FAIL: the summary was not stamped with its person'; end if;
end $$;
-- Upserted again by the applier the next round: still one row.
insert into public.candidate_knowledge (summary, built_at) values ('{"version":1,"verified":[{"id":"x","label":"y"}]}', now())
  on conflict (user_id) do update set summary = excluded.summary, built_at = excluded.built_at;
do $$
begin
  if (select count(*) from public.candidate_knowledge) <> 1 then raise exception 'FAIL: a second round made a second row'; end if;
end $$;
reset role;

set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000a1';
set role authenticated;
do $$
begin
  if exists (select 1 from public.candidate_knowledge where user_id = '00000000-0000-4000-8000-0000000000a2') then raise exception 'FAIL: another person''s summary could be read'; end if;
  begin
    insert into public.candidate_knowledge (user_id, summary) values ('00000000-0000-4000-8000-0000000000a2', '{}');
    raise exception 'FAIL: a summary could be written for another person';
  exception when insufficient_privilege or unique_violation or check_violation then null;
    when others then if sqlerrm like 'FAIL%' then raise; end if;
  end;
end $$;
reset role;
set role anon;
do $$
begin
  perform 1 from public.candidate_knowledge;
  raise exception 'FAIL: anon could read summaries';
exception when insufficient_privilege then null;
end $$;
reset role;

-- 2. The review's one-answer save: the person's own answer to the fact, then
--    a rule's answer, from it, to each waiting wording.
set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000a2';
set role authenticated;
insert into public.answers (q_key, question, answer, confirmed, generated, field_type, options, provenance)
values ('about you how many years of experience do you have with sql', 'About you: how many years of experience do you have with SQL?', '4', true, false, 'number', '[]', 'person')
on conflict (user_id, q_key) do update set answer = excluded.answer, confirmed = true, provenance = 'person';
do $$
begin
  if (select status from public.jobs where url = 'k/sql-both') <> 'needs_help' then raise exception 'FAIL: the fact alone moved a posting whose wordings were not yet answered'; end if;
end $$;
update public.answers set answer = 'Yes', confirmed = true, generated = false, provenance = 'rule' where q_key = 'do you have at least 3 years of sql experience';
update public.answers set answer = '4', confirmed = true, generated = false, provenance = 'rule' where q_key = 'how many years of sql experience do you have';
reset role;
do $$
begin
  if (select status from public.jobs where url = 'k/sql-both') <> 'queued' then raise exception 'FAIL: the posting both wordings held did not go back (%)', (select status || '/' || coalesce(help_reason, '-') from public.jobs where url = 'k/sql-both'); end if;
  if (select status from public.jobs where url = 'k/sql-and-gpa') <> 'needs_help' then raise exception 'FAIL: a posting still waiting on another question went back'; end if;
  if (select provenance from public.answers where q_key = 'do you have at least 3 years of sql experience' and user_id = '00000000-0000-4000-8000-0000000000a2') <> 'rule' then raise exception 'FAIL: the derived answer was not kept as a rule''s'; end if;
end $$;

-- 3. An emptied workspace takes its summary with it.
delete from public.profile where user_id = '00000000-0000-4000-8000-0000000000a2';
do $$
begin
  if exists (select 1 from public.candidate_knowledge where user_id = '00000000-0000-4000-8000-0000000000a2') then raise exception 'FAIL: the summary outlived its workspace'; end if;
end $$;

select 'knowledge: all checks passed';
commit;
