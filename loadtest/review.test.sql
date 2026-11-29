-- The onboarding review's record (migration 20261129110000) on made-up rows
-- (loadtest/review.seed.sql), on the production structure: the backfill
-- marks the person's own only where there is evidence; a writer that does
-- not say who it is is never taken for the person; nothing un-confirms or
-- overwrites the person's answer; a confirmation sends back only postings
-- whose every outstanding question is then settled; each person's marks
-- are their own. An exception fails the run.

create or replace function pg_temp.prov(who text, k text) returns text language sql as $$
  select coalesce(provenance, '-') from public.answers where user_id = who::uuid and q_key = k
$$;
create or replace function pg_temp.state(u text) returns text language sql as $$
  select status || '/' || coalesce(help_reason, '-') from public.jobs where url = u
$$;
create or replace function pg_temp.unchanged(u text) returns boolean language sql as $$
  select j.status = w.status and j.help_reason is not distinct from w.help_reason and j.attempts = w.attempts and j.last_error is not distinct from w.last_error
    from public.jobs j join public.review_test_was w using (url) where j.url = u
$$;

-- 1. Applying the migration moved no posting, and said who said each answer
--    only from evidence.
do $$
declare u text;
begin
  for u in select url from public.review_test_was loop
    if not pg_temp.unchanged(u) then raise exception 'FAIL: applying the migration changed %', u; end if;
  end loop;
  if pg_temp.prov('00000000-0000-4000-8000-000000000001', 'can you work weekends') <> 'legacy' then raise exception 'FAIL: an answer nobody can say who saved was not legacy'; end if;
  if pg_temp.prov('00000000-0000-4000-8000-000000000001', 'are you legally authorized to work in canada') <> 'assumed' then raise exception 'FAIL: a generated answer was not assumed'; end if;
  if pg_temp.prov('00000000-0000-4000-8000-000000000001', 'why do you want this job') <> 'assumed' then raise exception 'FAIL: the model''s kept answer was not assumed'; end if;
  if pg_temp.prov('00000000-0000-4000-8000-000000000001', 'about you do you have real experience with sql') <> 'person' then raise exception 'FAIL: a confirmed About-you answer was not the person''s'; end if;
  if pg_temp.prov('00000000-0000-4000-8000-000000000001', 'about you do you have real experience with excel') <> '-' then raise exception 'FAIL: an unanswered question was given a provenance'; end if;
  if pg_temp.prov('00000000-0000-4000-8000-000000000001', 'desired hours  per week') <> '-' then raise exception 'FAIL: a waiting question was given a provenance'; end if;
  if (select count(*) from public.answers where provenance = 'person') <> 1 then raise exception 'FAIL: the backfill marked % answers the person''s own', (select count(*) from public.answers where provenance = 'person'); end if;
end $$;

-- 2. A writer that does not say who it is (an older page, an older engine).
begin;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
set local role authenticated;
insert into public.answers (q_key, question, answer, confirmed) values ('t unsaid', 'T unsaid?', 'Yes', true);
insert into public.answers (q_key, question, answer, confirmed, generated) values ('t generated', 'T generated?', 'Yes', true, true);
insert into public.answers (q_key, question, answer, confirmed, provenance) values ('t person', 'T person?', 'Yes', true, 'person');
insert into public.answers (q_key, question, answer, confirmed, provenance) values ('t rule', 'T rule?', 'Yes', true, 'rule');
insert into public.answers (q_key, question, answer, confirmed) values ('t waiting', 'T waiting?', '', false);
commit;
do $$ begin
  if pg_temp.prov('00000000-0000-4000-8000-000000000001', 't unsaid') <> 'legacy' then raise exception 'FAIL: an unsaid confirmed answer was taken for %', pg_temp.prov('00000000-0000-4000-8000-000000000001', 't unsaid'); end if;
  if pg_temp.prov('00000000-0000-4000-8000-000000000001', 't generated') <> 'assumed' then raise exception 'FAIL: a generated answer was not assumed'; end if;
  if pg_temp.prov('00000000-0000-4000-8000-000000000001', 't person') <> 'person' then raise exception 'FAIL: the person''s own was not kept'; end if;
  if pg_temp.prov('00000000-0000-4000-8000-000000000001', 't waiting') <> '-' then raise exception 'FAIL: a waiting question was given a provenance'; end if;
  if (select provenance_at from public.answers where q_key = 't person') is null then raise exception 'FAIL: no time on the person''s answer'; end if;
end $$;
begin;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
set local role authenticated;
-- The Answers page as it is today: an answer and a confirmation, nothing about who.
update public.answers set answer = 'No', confirmed = true where q_key = 't waiting';
-- A rule's answer changed without saying who: still a rule's, never promoted.
update public.answers set answer = 'No' where q_key = 't rule';
commit;
do $$ begin
  if pg_temp.prov('00000000-0000-4000-8000-000000000001', 't waiting') <> 'legacy' then raise exception 'FAIL: an unsaid confirmation was taken for %', pg_temp.prov('00000000-0000-4000-8000-000000000001', 't waiting'); end if;
  if pg_temp.prov('00000000-0000-4000-8000-000000000001', 't rule') <> 'rule' then raise exception 'FAIL: a rule''s answer changed was taken for %', pg_temp.prov('00000000-0000-4000-8000-000000000001', 't rule'); end if;
end $$;

-- 3. Nothing un-confirms or overwrites the person's answer: the engine's
--    "put an assumed answer back to waiting" and its saving of a model
--    answer under the same key (merge-duplicates), as it sends them.
begin;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
set local role authenticated;
update public.answers set confirmed = false where q_key = 't person';
insert into public.answers (q_key, question, answer, confirmed, generated, reusable) values ('t person', 'T person?', 'Model wrote this', false, true, true)
  on conflict (user_id, q_key) do update set answer = excluded.answer, confirmed = excluded.confirmed, generated = excluded.generated;
commit;
do $$ begin
  if (select confirmed from public.answers where q_key = 't person') is not true then raise exception 'FAIL: the person''s answer was un-confirmed'; end if;
  if (select answer from public.answers where q_key = 't person') <> 'Yes' then raise exception 'FAIL: the person''s answer was written over by the model''s'; end if;
  if pg_temp.prov('00000000-0000-4000-8000-000000000001', 't person') <> 'person' then raise exception 'FAIL: the person''s answer lost its provenance'; end if;
end $$;
-- The person themself may say otherwise, by saying so.
begin;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
set local role authenticated;
update public.answers set answer = 'No', provenance = 'person' where q_key = 't person';
commit;
do $$ begin
  if (select answer from public.answers where q_key = 't person') <> 'No' then raise exception 'FAIL: the person could not change their own answer'; end if;
end $$;

-- 4. Confirming sends back only postings whose every outstanding question
--    is then settled (questionnaire_reconsider), and only the person's.
-- 4a. A waiting question answered by the person through the review.
begin;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
set local role authenticated;
update public.answers set answer = '30', confirmed = true, generated = false, provenance = 'person' where q_key = 'desired hours  per week';
commit;
do $$ begin
  if pg_temp.state('o/hours') <> 'queued/-' then raise exception 'FAIL: the posting waiting on the answered question alone did not come back (%)', pg_temp.state('o/hours'); end if;
  if not pg_temp.unchanged('o/hours+gpa') then raise exception 'FAIL: a posting still waiting on the GPA came back'; end if;
  if not pg_temp.unchanged('m/hours') then raise exception 'FAIL: the member''s posting came back for the owner''s answer'; end if;
  if pg_temp.prov('00000000-0000-4000-8000-000000000001', 'desired hours  per week') <> 'person' then raise exception 'FAIL: the review''s answer was not the person''s'; end if;
end $$;
-- 4b. An answer on file confirmed as it stands: nothing new is settled,
--     nothing moves (o/weekends stopped on it before it was saved, and is
--     left for the applier's own pass).
begin;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
set local role authenticated;
update public.answers set provenance = 'person', generated = false where q_key = 'can you work weekends';
commit;
do $$ begin
  if not pg_temp.unchanged('o/weekends') or not pg_temp.unchanged('o/weekends+gpa') then raise exception 'FAIL: confirming an answer as it stood moved a posting'; end if;
  if pg_temp.prov('00000000-0000-4000-8000-000000000001', 'can you work weekends') <> 'person' then raise exception 'FAIL: the confirmation was not kept'; end if;
end $$;
-- 4c. The same answer confirmed with another value: the posting waiting on
--     it alone comes back; the one also waiting on the GPA stays.
begin;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
set local role authenticated;
update public.answers set answer = 'No', provenance = 'person' where q_key = 'can you work weekends';
commit;
do $$ begin
  if pg_temp.state('o/weekends') <> 'queued/-' then raise exception 'FAIL: the posting waiting on the confirmed answer alone did not come back (%)', pg_temp.state('o/weekends'); end if;
  if not pg_temp.unchanged('o/weekends+gpa') then raise exception 'FAIL: a posting still waiting on the GPA came back'; end if;
  if not pg_temp.unchanged('m/weekends') then raise exception 'FAIL: the member''s posting came back for the owner''s answer'; end if;
  if not pg_temp.unchanged('o/canada') then raise exception 'FAIL: a posting on another question came back'; end if;
end $$;
-- 4d. A profile fact confirmed at its value: a mark, and no posting moves.
begin;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
set local role authenticated;
insert into public.review_marks (item, state, value) values ('fact:work_authorized', 'confirmed', 'Yes');
commit;
do $$ begin
  if not pg_temp.unchanged('o/us') or not pg_temp.unchanged('o/hours+gpa') then raise exception 'FAIL: a fact confirmed as it stood moved a posting'; end if;
  if (select user_id from public.review_marks where item = 'fact:work_authorized') <> '00000000-0000-4000-8000-000000000001' then raise exception 'FAIL: the mark is not the owner''s'; end if;
end $$;

-- 5. Each person's marks are their own; nobody signed out reads them.
begin;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000002';
set local role authenticated;
do $$ begin
  if exists (select 1 from public.review_marks) then raise exception 'FAIL: the member read the owner''s marks'; end if;
  begin
    insert into public.review_marks (user_id, item, state, value) values ('00000000-0000-4000-8000-000000000001', 'fact:over_18', 'confirmed', 'Yes');
    raise exception 'FAIL: the member wrote a mark for the owner';
  exception when insufficient_privilege then null;
  end;
  insert into public.review_marks (item, state) values ('fact:gender', 'skipped');
  update public.review_marks set value = 'x' where item = 'fact:work_authorized';
end $$;
commit;
do $$ begin
  if (select value from public.review_marks where item = 'fact:work_authorized') <> 'Yes' then raise exception 'FAIL: the member changed the owner''s mark'; end if;
  if (select user_id from public.review_marks where item = 'fact:gender') <> '00000000-0000-4000-8000-000000000002' then raise exception 'FAIL: the member''s own mark is not theirs'; end if;
end $$;
begin;
set local role anon;
do $$ begin
  perform 1 from public.review_marks;
  raise exception 'FAIL: anyone signed out read the marks';
exception when insufficient_privilege then null;
end $$;
rollback;

-- 6. A workspace emptied takes its marks with it; another's stay.
delete from public.profile where user_id = '00000000-0000-4000-8000-000000000002';
do $$ begin
  if exists (select 1 from public.review_marks where user_id = '00000000-0000-4000-8000-000000000002') then raise exception 'FAIL: marks outlived their workspace'; end if;
  if not exists (select 1 from public.review_marks where user_id = '00000000-0000-4000-8000-000000000001') then raise exception 'FAIL: another person''s marks went with it'; end if;
end $$;

drop table public.review_test_was;
select 'review: all checks passed' as result;
