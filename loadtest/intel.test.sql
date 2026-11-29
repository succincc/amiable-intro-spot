-- The three former defaults (docs/DEFAULTS.md: the posting's minimum
-- qualifications, pay, voluntary self-identification) on the production
-- structure with every migration applied, and no migration of their own:
-- a posting the applier parked on what the person is asked for one of them
-- (intel.mjs noteWithAsks: the one missing fact, the posting's own
-- question, their standing choice) goes back to the queue when the person
-- answers it in the review (src/lib/review.server.ts), by the database's
-- own reading of an answer saved (questionnaire_reconsider), and no other
-- posting moves. The review's record of a standing choice (review_marks
-- "selfid:<category>") is the person's own, like every mark. Made-up rows.
-- An exception fails the run.
--
--   psql -d <db> -v ON_ERROR_STOP=1 -f loadtest/intel.test.sql

begin;

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000000e1', 'i-owner@example.test'),
  ('00000000-0000-4000-8000-0000000000e2', 'i-member@example.test'),
  ('00000000-0000-4000-8000-0000000000e3', 'i-other@example.test')
on conflict do nothing;
insert into public.app_owner (user_id)
select '00000000-0000-4000-8000-0000000000e1' where not exists (select 1 from public.app_owner);
insert into public.members (user_id, email, full_name, status) values
  ('00000000-0000-4000-8000-0000000000e2', 'i-member@example.test', 'Member Example', 'approved'),
  ('00000000-0000-4000-8000-0000000000e3', 'i-other@example.test', 'Other Example', 'approved')
on conflict do nothing;
insert into public.profile (id, user_id, full_name, email) values
  (1, '00000000-0000-4000-8000-0000000000e2', 'Member Example', 'i-member@example.test'),
  (1, '00000000-0000-4000-8000-0000000000e3', 'Other Example', 'i-other@example.test')
on conflict do nothing;

insert into public.jobs (url, title, company, status, help_reason, last_error, attempts, user_id)
select v.url, 'Dock Lead', 'Example Freight', 'needs_help', 'incomplete',
       'Filled 9 fields, then the portal refused to move past this screen over: ' || v.stops, 3,
       v.who::uuid
from (values
  ('i/gender', 'About you: your standing choice for voluntary gender questions', '00000000-0000-4000-8000-0000000000e2'),
  ('i/gender-and-veteran', 'About you: your standing choice for voluntary gender questions; About you: your standing choice for voluntary veteran questions', '00000000-0000-4000-8000-0000000000e2'),
  ('i/race', 'About you: your standing choice for voluntary race and ethnicity questions', '00000000-0000-4000-8000-0000000000e2'),
  ('i/posting', 'Do you meet the minimum qualifications for the Dock Lead role at Example Freight (posting pa0001)?', '00000000-0000-4000-8000-0000000000e2'),
  ('i/posting-other', 'Do you meet the minimum qualifications for the Dock Lead role at Example Freight (posting pa0002)?', '00000000-0000-4000-8000-0000000000e2'),
  ('i/pay-floor', 'About you: what is the lowest yearly pay you would accept, in US dollars?', '00000000-0000-4000-8000-0000000000e2'),
  ('i/degree-and-years', 'About you: have you finished a bachelor''s or anything higher?; About you: how many years of experience do you have with warehouse?', '00000000-0000-4000-8000-0000000000e2'),
  ('i/each-time', 'Your veteran status answer for your application to Example Freight (posting pa0003)', '00000000-0000-4000-8000-0000000000e2'),
  ('i/pay-posting', 'Would you accept what the Dock Lead role at Example Freight (posting pa0004) pays?', '00000000-0000-4000-8000-0000000000e2'),
  ('i/gender-of-another', 'About you: your standing choice for voluntary gender questions', '00000000-0000-4000-8000-0000000000e3')
) as v(url, stops, who);

-- 0. The database reads each item as a question for the person, and none as
--    one of the profile's own facts (which would be read as settled on file).
do $$
declare
  q text;
begin
  foreach q in array array[
    'About you: your standing choice for voluntary gender questions',
    'About you: your standing choice for voluntary race and ethnicity questions',
    'About you: your standing choice for voluntary veteran questions',
    'About you: your standing choice for voluntary disability questions',
    'About you: your standing choice for voluntary sexual orientation questions',
    'About you: what is the lowest yearly pay you would accept, in US dollars?',
    'About you: have you finished a bachelor''s or anything higher?',
    'About you: have you finished high school (a diploma or a GED) or anything higher?',
    'Do you meet the minimum qualifications for the Dock Lead role at Example Freight (posting pa0001)?',
    'Would you accept what the Dock Lead role at Example Freight (posting pa0004) pays?',
    'Your veteran status answer for your application to Example Freight (posting pa0003)',
    'Your gender answer for your application to Example Freight (posting pa0003)'] loop
    if not public.question_for_person(q) then raise exception 'FAIL: not read as a question for the person: %', q; end if;
    if public.question_profile_field(public.question_key(q, 'Example Freight')) is not null then
      raise exception 'FAIL: read as the profile fact %: %', public.question_profile_field(public.question_key(q, 'Example Freight')), q;
    end if;
    if public.question_statement(public.question_key(q, 'Example Freight')) is not null then raise exception 'FAIL: read as a statement: %', q; end if;
  end loop;
end $$;

-- 1. A standing choice saved as the review saves it: the review's record
--    first, then the item answered as the note names it.
set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000e2';
set role authenticated;
insert into public.review_marks (item, state, value) values ('selfid:gender', 'confirmed', 'ask')
  on conflict (user_id, item) do update set state = excluded.state, value = excluded.value;
do $$
begin
  if (select status from public.jobs where url = 'i/gender') <> 'needs_help' then raise exception 'FAIL: the record alone moved a posting before the item was answered'; end if;
end $$;
insert into public.answers (q_key, question, answer, confirmed, generated, field_type, options, provenance)
values ('about you your standing choice for voluntary gender questions', 'About you: your standing choice for voluntary gender questions', 'Ask me each time', true, false, 'text', '[]', 'person')
on conflict (user_id, q_key) do update set answer = excluded.answer, confirmed = true, provenance = 'person';
reset role;
do $$
begin
  if (select status from public.jobs where url = 'i/gender') <> 'queued' then raise exception 'FAIL: the posting that waited on the gender choice alone did not go back (%)', (select status || '/' || coalesce(help_reason, '-') from public.jobs where url = 'i/gender'); end if;
  if (select status from public.jobs where url = 'i/gender-and-veteran') <> 'needs_help' then raise exception 'FAIL: a posting still waiting on the veteran choice went back'; end if;
  if (select status from public.jobs where url = 'i/race') <> 'needs_help' then raise exception 'FAIL: a posting waiting on another category went back'; end if;
  if (select status from public.jobs where url = 'i/gender-of-another') <> 'needs_help' then raise exception 'FAIL: another person''s posting went back'; end if;
  if (select count(*) from public.review_marks where user_id = '00000000-0000-4000-8000-0000000000e2' and item = 'selfid:gender' and state = 'confirmed' and value = 'ask') <> 1 then raise exception 'FAIL: the standing choice was not kept as the person''s'; end if;
end $$;

-- 2. The second choice frees the posting that waited on both.
set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000e2';
set role authenticated;
insert into public.review_marks (item, state, value) values ('selfid:veteran', 'confirmed', 'decline')
  on conflict (user_id, item) do update set state = excluded.state, value = excluded.value;
insert into public.answers (q_key, question, answer, confirmed, generated, field_type, options, provenance)
values ('about you your standing choice for voluntary veteran questions', 'About you: your standing choice for voluntary veteran questions', 'Decline to answer for me, every time', true, false, 'text', '[]', 'person')
on conflict (user_id, q_key) do update set answer = excluded.answer, confirmed = true, provenance = 'person';
reset role;
do $$
begin
  if (select status from public.jobs where url = 'i/gender-and-veteran') <> 'queued' then raise exception 'FAIL: the posting that waited on both choices did not go back'; end if;
end $$;

-- 3. A posting's own question: that posting, and not the same employer's other one.
set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000e2';
set role authenticated;
insert into public.answers (q_key, question, answer, confirmed, generated, field_type, options, provenance)
values ('do you meet the minimum qualifications for the dock lead role at example freight posting pa0001', 'Do you meet the minimum qualifications for the Dock Lead role at Example Freight (posting pa0001)?', 'Yes', true, false, 'text', '["Yes","No"]', 'person');
reset role;
do $$
begin
  if (select status from public.jobs where url = 'i/posting') <> 'queued' then raise exception 'FAIL: the posting whose own question was answered did not go back'; end if;
  if (select status from public.jobs where url = 'i/posting-other') <> 'needs_help' then raise exception 'FAIL: an answer about one posting sent back another'; end if;
end $$;

-- 4. The one missing fact: the least pay accepted; a degree and years of a
--    kind of work, the posting going back only when both are answered.
set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000e2';
set role authenticated;
insert into public.answers (q_key, question, answer, confirmed, generated, field_type, options, provenance)
values ('about you what is the lowest yearly pay you would accept in us dollars', 'About you: what is the lowest yearly pay you would accept, in US dollars?', '41600', true, false, 'number', '[]', 'person');
insert into public.answers (q_key, question, answer, confirmed, generated, field_type, options, provenance)
values ('about you have you finished a bachelor s or anything higher', 'About you: have you finished a bachelor''s or anything higher?', 'Yes', true, false, 'text', '["Yes","No"]', 'person');
reset role;
do $$
begin
  if (select status from public.jobs where url = 'i/pay-floor') <> 'queued' then raise exception 'FAIL: the posting that waited on the least pay accepted did not go back'; end if;
  if (select status from public.jobs where url = 'i/degree-and-years') <> 'needs_help' then raise exception 'FAIL: a posting still waiting on years of a kind of work went back'; end if;
end $$;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000e2';
set role authenticated;
insert into public.answers (q_key, question, answer, confirmed, generated, field_type, options, provenance)
values ('about you how many years of experience do you have with warehouse', 'About you: how many years of experience do you have with warehouse?', '3', true, false, 'number', '[]', 'person');
-- 5. Asked each time: this application's own answer, and this posting's pay.
insert into public.answers (q_key, question, answer, confirmed, generated, field_type, options, provenance)
values ('your veteran status answer for your application to example freight posting pa0003', 'Your veteran status answer for your application to Example Freight (posting pa0003)', 'I am not a protected veteran', true, false, 'select', '["I am not a protected veteran","I do not wish to self-identify"]', 'person');
insert into public.answers (q_key, question, answer, confirmed, generated, field_type, options, provenance)
values ('would you accept what the dock lead role at example freight posting pa0004 pays', 'Would you accept what the Dock Lead role at Example Freight (posting pa0004) pays?', 'No', true, false, 'text', '["Yes","No"]', 'person');
reset role;
do $$
begin
  if (select status from public.jobs where url = 'i/degree-and-years') <> 'queued' then raise exception 'FAIL: the posting that waited on a degree and years of a kind of work did not go back when both were answered'; end if;
  if (select status from public.jobs where url = 'i/each-time') <> 'queued' then raise exception 'FAIL: the application asked about each time did not go back on its own answer'; end if;
  if (select status from public.jobs where url = 'i/pay-posting') <> 'queued' then raise exception 'FAIL: the posting whose pay was answered about did not go back'; end if;
  if (select status from public.jobs where url = 'i/race') <> 'needs_help' then raise exception 'FAIL: a posting waiting on a choice nobody made went back'; end if;
  if (select status from public.jobs where url = 'i/gender-of-another') <> 'needs_help' then raise exception 'FAIL: another person''s posting went back'; end if;
end $$;

-- 6. A standing choice is its person's own: nobody else reads or writes it.
set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000e3';
set role authenticated;
do $$
begin
  if exists (select 1 from public.review_marks where item like 'selfid:%') then raise exception 'FAIL: another person''s standing choice could be read'; end if;
  begin
    insert into public.review_marks (user_id, item, state, value) values ('00000000-0000-4000-8000-0000000000e2', 'selfid:race', 'confirmed', 'decline');
    raise exception 'FAIL: a standing choice could be written for another person';
  exception when insufficient_privilege or check_violation then null;
    when others then if sqlerrm like 'FAIL%' then raise; end if;
  end;
end $$;
reset role;
set role anon;
do $$
begin
  perform 1 from public.review_marks;
  raise exception 'FAIL: anon could read standing choices';
exception when insufficient_privilege then null;
end $$;
reset role;

select 'intel: all checks passed';
rollback;
