-- The questionnaire (migration 20261129050000) on made-up rows, on the
-- production structure (supabase/baseline + the shim). First the database's
-- reading of a question is held to the one list of examples the engine and
-- the panel are held to (loadtest/question-keys.json); then two people save
-- answers, each with their own session under row-level security, and every
-- posting is checked by name: back in the queue, or left exactly as it was.
-- An exception fails the run. Run from the repository's root.
\set corpus `cat loadtest/question-keys.json`
create temporary table corpus as select :'corpus'::jsonb as c;

do $$
declare
  c jsonb := (select c from corpus);
  e jsonb;
  bad int := 0;
  got jsonb;
begin
  for e in select * from jsonb_array_elements(c -> 'keys') loop
    if public.question_key(e ->> 'q', e ->> 'company') is distinct from e ->> 'key' then
      raise warning 'key: % -> % (want %)', e ->> 'q', public.question_key(e ->> 'q', e ->> 'company'), e ->> 'key';
      bad := bad + 1;
    end if;
  end loop;
  for e in select * from jsonb_array_elements(c -> 'stops') loop
    select coalesce(jsonb_agg(jsonb_build_object('item', s.item, 'cut', s.cut) order by s.n), '[]') into got from public.question_stops(e ->> 'note') s;
    if got <> e -> 'items' then
      raise warning 'stops: % -> % (want %)', left(e ->> 'note', 60), got, e -> 'items';
      bad := bad + 1;
    end if;
  end loop;
  for e in select * from jsonb_array_elements(c -> 'person') loop
    if public.question_for_person(e ->> 'item') is distinct from (e ->> 'forPerson')::boolean then
      raise warning 'for the person: %', e ->> 'item';
      bad := bad + 1;
    end if;
  end loop;
  for e in select * from jsonb_array_elements(c -> 'fields') loop
    if public.question_profile_field(e ->> 'key') is distinct from e ->> 'field' then
      raise warning 'field: % -> % (want %)', e ->> 'key', public.question_profile_field(e ->> 'key'), e ->> 'field';
      bad := bad + 1;
    end if;
  end loop;
  for e in select * from jsonb_array_elements(c -> 'screening') loop
    if public.question_compound(e ->> 'key') is distinct from (e ->> 'compound')::boolean
       or public.question_other_country(e ->> 'key') is distinct from (e ->> 'otherCountry')::boolean then
      raise warning 'screening: % -> compound %, another country % (want %, %)', e ->> 'key',
        public.question_compound(e ->> 'key'), public.question_other_country(e ->> 'key'), e ->> 'compound', e ->> 'otherCountry';
      bad := bad + 1;
    end if;
  end loop;
  for e in select * from jsonb_array_elements(c -> 'matches') loop
    if public.question_key_matches(e ->> 'stop', (e ->> 'cut')::boolean, e ->> 'key') is distinct from (e ->> 'same')::boolean then
      raise warning 'match: % / %', e ->> 'stop', e ->> 'key';
      bad := bad + 1;
    end if;
  end loop;
  if bad > 0 then raise exception 'FAIL: % example(s) read differently from the engine and the panel', bad; end if;
  if jsonb_array_length(c -> 'keys') < 40 or jsonb_array_length(c -> 'stops') < 5 or coalesce(jsonb_array_length(c -> 'screening'), 0) < 20 then raise exception 'FAIL: the list of examples is missing'; end if;
end $$;

-- Two people: o (the owner) and m (an approved member).
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000000001', 'owner@example.test'),
  ('00000000-0000-4000-8000-000000000002', 'member@example.test');
insert into public.app_owner (user_id) values ('00000000-0000-4000-8000-000000000001');
insert into public.members (user_id, email, full_name, status) values
  ('00000000-0000-4000-8000-000000000002', 'member@example.test', 'Member Example', 'approved');
insert into public.profile (id, user_id, full_name, email) values
  (1, '00000000-0000-4000-8000-000000000001', 'Owner Example', 'owner@example.test'),
  (1, '00000000-0000-4000-8000-000000000002', 'Member Example', 'member@example.test');

-- What a parked posting's note says (apply.mjs).
create temporary table notes (k text primary key, note text);
insert into notes values
  ('hours', 'Filled 12 fields, but 1 required item is still empty — submitting would be rejected. Stopped before clicking: Desired hours (per week)'),
  ('hours+gpa', 'Filled 12 fields, but 2 required items are still empty — submitting would be rejected. Stopped before clicking: Desired hours (per week); What is your cumulative GPA?'),
  ('hours+resume', 'Filled 8 fields, but 2 required items are still empty — submitting would be rejected. Stopped before clicking: Resume; Desired hours (per week)*'),
  ('hours-workday', 'Filled 9 fields, then the portal refused to move past this screen over: Error-Desired hours (per week) The field Desired hours (per week) is required and must have a value.'),
  ('hours+18', 'Filled 10 fields, but 2 required items are still empty — submitting would be rejected. Stopped before clicking: Are you 18 or older?; Desired hours (per week)'),
  ('hours-again', 'Filled 12 fields, but 1 required item is still empty — submitting would be rejected. Stopped before clicking: Desired hours (per week) [the same again after a retry: not retried again]'),
  ('management', 'Filled 6 fields, but 1 required item is still empty — submitting would be rejected. Stopped before clicking: How many years of management experience do you have?'),
  ('age21', 'Filled 6 fields, but 1 required item is still empty — submitting would be rejected. Stopped before clicking: Are you 21 years of age or older?'),
  ('citizen', 'Filled 6 fields, but 1 required item is still empty — submitting would be rejected. Stopped before clicking: Are you a U.S. citizen?'),
  ('worked-here', 'Filled 6 fields, but 1 required item is still empty — submitting would be rejected. Stopped before clicking: Have you ever worked for this company?'),
  ('high-volume', 'Filled 6 fields, but 1 required item is still empty — submitting would be rejected. Stopped before clicking: How many years of experience do you have working in a high-v'),
  ('weekends', 'Filled 6 fields, but 1 required item is still empty — submitting would be rejected. Stopped before clicking: Can you work weekends?'),
  -- A fact on file answers only the question it is about (migration 20261129080000).
  ('us+hours', 'Filled 10 fields, but 2 required items are still empty — submitting would be rejected. Stopped before clicking: Are you legally authorized to work in the United States?; Desired hours (per week)'),
  ('canada+hours', 'Filled 10 fields, but 2 required items are still empty — submitting would be rejected. Stopped before clicking: Are you legally authorized to work in Canada?; Desired hours (per week)'),
  ('ukvisa+hours', 'Filled 10 fields, but 2 required items are still empty — submitting would be rejected. Stopped before clicking: Will you require sponsorship for a UK visa?; Desired hours (per week)'),
  ('lift18+hours', 'Filled 10 fields, but 2 required items are still empty — submitting would be rejected. Stopped before clicking: Are you 18 or older and able to lift 50 lbs?; Desired hours (per week)'),
  ('usweekends+hours', 'Filled 10 fields, but 2 required items are still empty — submitting would be rejected. Stopped before clicking: Are you authorized to work in the US and available to work weekends?; Desired hours (per week)'),
  ('canada', 'Filled 6 fields, but 1 required item is still empty — submitting would be rejected. Stopped before clicking: Are you legally authorized to work in Canada?'),
  ('us', 'Filled 6 fields, but 1 required item is still empty — submitting would be rejected. Stopped before clicking: Are you legally authorized to work in the United States?');

insert into public.jobs (url, title, company, status, help_reason, last_error, applied_at, confirm_state, attempts, user_id)
select v.url, 't', v.company, v.status, v.help_reason, (select note from notes where k = v.note), v.applied_at, v.confirm_state, 3, v.who::uuid
from (values
  -- the owner's
  ('o/hours',          'Example Co',  'needs_help', 'incomplete',   'hours',         null::timestamptz, null, '00000000-0000-4000-8000-000000000001'),
  ('o/hours+gpa',      'Example Co',  'needs_help', 'incomplete',   'hours+gpa',     null, null, '00000000-0000-4000-8000-000000000001'),
  ('o/hours+resume',   'Example Co',  'needs_help', 'incomplete',   'hours+resume',  null, null, '00000000-0000-4000-8000-000000000001'),
  ('o/hours-workday',  'Example Co',  'needs_help', 'incomplete',   'hours-workday', null, null, '00000000-0000-4000-8000-000000000001'),
  ('o/hours+18',       'Example Co',  'needs_help', 'incomplete',   'hours+18',      null, null, '00000000-0000-4000-8000-000000000001'),
  ('o/hours-again',    'Example Co',  'needs_help', 'incomplete',   'hours-again',   null, null, '00000000-0000-4000-8000-000000000001'),
  ('o/unconfirmed',    'Example Co',  'needs_help', 'unconfirmed',  'hours',         null, null, '00000000-0000-4000-8000-000000000001'),
  ('o/interrupted',    'Example Co',  'needs_help', 'interrupted',  'hours',         null, null, '00000000-0000-4000-8000-000000000001'),
  ('o/private',        'Example Co',  'needs_help', 'private_detail','hours',        null, null, '00000000-0000-4000-8000-000000000001'),
  ('o/applied',        'Example Co',  'applied',    null,           'hours',         now(), 'pending', '00000000-0000-4000-8000-000000000001'),
  ('o/interview',      'Example Co',  'interview',  null,           'hours',         now(), 'confirmed', '00000000-0000-4000-8000-000000000001'),
  ('o/rejected',       'Example Co',  'rejected',   null,           'hours',         now(), null, '00000000-0000-4000-8000-000000000001'),
  ('o/sent-once',      'Example Co',  'needs_help', 'incomplete',   'hours',         now(), null, '00000000-0000-4000-8000-000000000001'),
  ('o/management',     'Example Co',  'needs_help', 'incomplete',   'management',    null, null, '00000000-0000-4000-8000-000000000001'),
  ('o/age21',          'Example Co',  'needs_help', 'incomplete',   'age21',         null, null, '00000000-0000-4000-8000-000000000001'),
  ('o/citizen',        'Example Co',  'needs_help', 'incomplete',   'citizen',       null, null, '00000000-0000-4000-8000-000000000001'),
  ('o/worked-acme',    'Acme Parts',  'needs_help', 'incomplete',   'worked-here',   null, null, '00000000-0000-4000-8000-000000000001'),
  ('o/worked-beta',    'Beta Foods',  'needs_help', 'incomplete',   'worked-here',   null, null, '00000000-0000-4000-8000-000000000001'),
  ('o/high-volume',    'Example Co',  'needs_help', 'incomplete',   'high-volume',   null, null, '00000000-0000-4000-8000-000000000001'),
  ('o/weekends',       'Example Co',  'needs_help', 'incomplete',   'weekends',      null, null, '00000000-0000-4000-8000-000000000001'),
  ('o/us+hours',       'Example Co',  'needs_help', 'incomplete',   'us+hours',      null, null, '00000000-0000-4000-8000-000000000001'),
  ('o/canada+hours',   'Example Co',  'needs_help', 'incomplete',   'canada+hours',  null, null, '00000000-0000-4000-8000-000000000001'),
  ('o/ukvisa+hours',   'Example Co',  'needs_help', 'incomplete',   'ukvisa+hours',  null, null, '00000000-0000-4000-8000-000000000001'),
  ('o/lift18+hours',   'Example Co',  'needs_help', 'incomplete',   'lift18+hours',  null, null, '00000000-0000-4000-8000-000000000001'),
  ('o/usweekends+hours','Example Co', 'needs_help', 'incomplete',   'usweekends+hours', null, null, '00000000-0000-4000-8000-000000000001'),
  ('o/canada',         'Example Co',  'needs_help', 'incomplete',   'canada',        null, null, '00000000-0000-4000-8000-000000000001'),
  ('o/us',             'Example Co',  'needs_help', 'incomplete',   'us',            null, null, '00000000-0000-4000-8000-000000000001'),
  -- the member's: the same questions, never moved by the owner's answers
  ('m/hours',          'Example Co',  'needs_help', 'incomplete',   'hours',         null, null, '00000000-0000-4000-8000-000000000002'),
  ('m/citizen',        'Example Co',  'needs_help', 'incomplete',   'citizen',       null, null, '00000000-0000-4000-8000-000000000002'),
  ('m/worked-acme',    'Acme Parts',  'needs_help', 'incomplete',   'worked-here',   null, null, '00000000-0000-4000-8000-000000000002')
) as v(url, company, status, help_reason, note, applied_at, confirm_state, who);

-- The questions the applier recorded as it met them (apply.mjs recordUnknowns): waiting, unanswered.
insert into public.answers (q_key, question, answer, confirmed, options, user_id) values
  ('desired hours  per week', 'Desired hours (per week)', '', false, '[]', '00000000-0000-4000-8000-000000000001'),
  ('what is your cumulative gpa', 'What is your cumulative GPA?', '', false, '[]', '00000000-0000-4000-8000-000000000001'),
  ('desired hours  per week', 'Desired hours (per week)', '', false, '[]', '00000000-0000-4000-8000-000000000002');

create temporary table was as select url, status, help_reason, last_error, attempts, updated_at from public.jobs;
grant select on was, notes to authenticated;

create or replace function pg_temp.state(u text) returns text language sql as $$
  select status || '/' || coalesce(help_reason, '-') from public.jobs where url = u
$$;
create or replace function pg_temp.unchanged(u text) returns boolean language sql as $$
  select j.status = w.status and j.help_reason is not distinct from w.help_reason and j.attempts = w.attempts and j.last_error is not distinct from w.last_error
    from public.jobs j join was w using (url) where j.url = u
$$;

-- 1. The owner answers "Desired hours (per week)" on the Answers page.
begin;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
set local role authenticated;
update public.answers set answer = '30', confirmed = true where q_key = 'desired hours  per week';
commit;
do $$
declare u text;
begin
  if pg_temp.state('o/hours') <> 'queued/-' then raise exception 'FAIL: the posting stopped on the answered question did not come back (%)', pg_temp.state('o/hours'); end if;
  if (select attempts from public.jobs where url = 'o/hours') <> 0 then raise exception 'FAIL: its attempts were not given back'; end if;
  if (select last_error from public.jobs where url = 'o/hours') is distinct from (select note from notes where k = 'hours') then raise exception 'FAIL: its note was not kept'; end if;
  if pg_temp.state('o/hours-workday') <> 'queued/-' then raise exception 'FAIL: a Workday screen naming the question did not come back'; end if;
  if pg_temp.state('o/hours+resume') <> 'queued/-' then raise exception 'FAIL: the program''s own item (the resume) held a posting the person had answered'; end if;
  if pg_temp.state('o/hours+18') <> 'queued/-' then raise exception 'FAIL: a question the record already answers (over 18) held the posting'; end if;
  if pg_temp.state('o/hours-again') <> 'queued/-' then raise exception 'FAIL: a posting parked twice on the question did not come back for its answer'; end if;
  if not pg_temp.unchanged('o/hours+gpa') then raise exception 'FAIL: a posting still waiting on another question (GPA) came back'; end if;
  foreach u in array array['o/unconfirmed', 'o/interrupted', 'o/private', 'o/applied', 'o/interview', 'o/rejected', 'o/sent-once'] loop
    if not pg_temp.unchanged(u) then raise exception 'FAIL: % was touched (%)', u, pg_temp.state(u); end if;
  end loop;
  if not pg_temp.unchanged('m/hours') then raise exception 'FAIL: the member''s posting came back for the owner''s answer'; end if;
  -- The profile says Yes to work in the United States, and 18 or over (its
  -- defaults): that settles the United States question, and nothing about
  -- Canada, a UK visa, or a question that also asks about lifting or weekends.
  if pg_temp.state('o/us+hours') <> 'queued/-' then raise exception 'FAIL: a posting whose other question the US work authorisation on file settles did not come back'; end if;
  foreach u in array array['o/canada+hours', 'o/ukvisa+hours', 'o/lift18+hours', 'o/usweekends+hours', 'o/canada', 'o/us'] loop
    if not pg_temp.unchanged(u) then raise exception 'FAIL: % came back though a question on it is still the person''s (%)', u, pg_temp.state(u); end if;
  end loop;
end $$;

-- 1b. The owner's work authorisation for the United States, saved in
--     Settings: the United States question comes back, the Canada one stays.
begin;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
set local role authenticated;
update public.profile set work_authorized = 'No' where id = 1;
update public.profile set work_authorized = 'Yes' where id = 1;
commit;
do $$
declare u text;
begin
  if pg_temp.state('o/us') <> 'queued/-' then raise exception 'FAIL: the US work authorisation saved did not bring back the US question (%)', pg_temp.state('o/us'); end if;
  foreach u in array array['o/canada', 'o/canada+hours', 'o/usweekends+hours', 'o/lift18+hours'] loop
    if not pg_temp.unchanged(u) then raise exception 'FAIL: the US work authorisation saved brought back % (%)', u, pg_temp.state(u); end if;
  end loop;
end $$;

-- 1c. The person answers the Canada question and the two-part one themselves:
--     each posting whose every question is now settled comes back, and only those.
begin;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
set local role authenticated;
insert into public.answers (q_key, question, answer, confirmed) values
  ('are you legally authorized to work in canada', 'Are you legally authorized to work in Canada?', 'No', true),
  ('are you 18 or older and able to lift 50 lbs', 'Are you 18 or older and able to lift 50 lbs?', 'Yes', true);
commit;
do $$
declare u text;
begin
  foreach u in array array['o/canada', 'o/canada+hours', 'o/lift18+hours'] loop
    if pg_temp.state(u) <> 'queued/-' then raise exception 'FAIL: % did not come back once its every question was answered (%)', u, pg_temp.state(u); end if;
  end loop;
  foreach u in array array['o/ukvisa+hours', 'o/usweekends+hours'] loop
    if not pg_temp.unchanged(u) then raise exception 'FAIL: % came back for answers to other questions (%)', u, pg_temp.state(u); end if;
  end loop;
end $$;

-- 2. The second question on that form, answered by a new confirmed row.
begin;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
set local role authenticated;
update public.answers set answer = '3.6', confirmed = true where q_key = 'what is your cumulative gpa';
commit;
do $$ begin
  if pg_temp.state('o/hours+gpa') <> 'queued/-' then raise exception 'FAIL: a posting whose every question is now answered did not come back'; end if;
end $$;

-- 3. Retail experience is not management experience; 18 is not 21; an
--    unconfirmed answer (the model's) moves nothing.
begin;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
set local role authenticated;
insert into public.answers (q_key, question, answer, confirmed) values
  ('how many years of retail experience do you have', 'How many years of retail experience do you have?', '4', true),
  ('are you 18 years of age or older', 'Are you 18 years of age or older?', 'Yes', true);
insert into public.answers (q_key, question, answer, confirmed, generated) values
  ('can you work weekends', 'Can you work weekends?', 'Yes', false, true);
commit;
do $$ begin
  if not pg_temp.unchanged('o/management') then raise exception 'FAIL: management experience came back for a retail answer'; end if;
  if not pg_temp.unchanged('o/age21') then raise exception 'FAIL: "21 or older" came back for an "18 or older" answer'; end if;
  if not pg_temp.unchanged('o/weekends') then raise exception 'FAIL: an answer the person never confirmed moved a posting'; end if;
end $$;

-- 4. The owner's date of birth and citizenship, saved in Settings; and a
--    bookkeeping write that is no answer.
begin;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
set local role authenticated;
update public.profile set autopilot = true where id = 1;
commit;
do $$ begin
  if not pg_temp.unchanged('o/age21') or not pg_temp.unchanged('o/citizen') then raise exception 'FAIL: a write that answers nothing moved a posting'; end if;
end $$;
begin;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
set local role authenticated;
update public.profile set date_of_birth = '01/02/1990', citizenship = 'United States only' where id = 1;
commit;
do $$ begin
  if pg_temp.state('o/age21') <> 'queued/-' then raise exception 'FAIL: a date of birth saved did not bring back the age question'; end if;
  if pg_temp.state('o/citizen') <> 'queued/-' then raise exception 'FAIL: a citizenship saved did not bring back the citizenship question'; end if;
  if not pg_temp.unchanged('m/citizen') then raise exception 'FAIL: the member''s posting came back for the owner''s citizenship'; end if;
  if not pg_temp.unchanged('o/management') then raise exception 'FAIL: a profile save brought back a posting it does not answer'; end if;
end $$;

-- 5. "Have you ever worked for this company?" answered for one employer
--    only; and a question cut short in the note, answered in full.
begin;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
set local role authenticated;
insert into public.answers (q_key, question, answer, confirmed) values
  ('have you ever worked for acme parts', 'Have you ever worked for Acme Parts?', 'No', true),
  ('how many years of experience do you have working in a high volume store', 'How many years of experience do you have working in a high-volume store?', '2', true);
commit;
do $$ begin
  if pg_temp.state('o/worked-acme') <> 'queued/-' then raise exception 'FAIL: the employer''s own question did not come back'; end if;
  if not pg_temp.unchanged('o/worked-beta') then raise exception 'FAIL: an answer about one employer brought back another employer''s question'; end if;
  if not pg_temp.unchanged('m/worked-acme') then raise exception 'FAIL: the member''s posting came back for the owner''s answer'; end if;
  if pg_temp.state('o/high-volume') <> 'queued/-' then raise exception 'FAIL: a question cut short in the note did not come back for its full answer'; end if;
end $$;

-- 6. The member answers for themself: their own posting, and only theirs.
update public.jobs set status = 'needs_help', help_reason = 'incomplete' where url = 'o/hours';
begin;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000002';
set local role authenticated;
update public.answers set answer = '20', confirmed = true where q_key = 'desired hours  per week';
commit;
do $$ begin
  if pg_temp.state('m/hours') <> 'queued/-' then raise exception 'FAIL: the member''s own answer did not bring back their posting'; end if;
  if pg_temp.state('o/hours') <> 'needs_help/incomplete' then raise exception 'FAIL: the member''s answer brought back the owner''s posting'; end if;
end $$;

-- 7. Nobody calls the reconsidering directly, nor for another person.
begin;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000002';
set local role authenticated;
do $$ begin
  perform public.questionnaire_reconsider('00000000-0000-4000-8000-000000000001', array['Desired hours (per week)'], null);
  raise exception 'FAIL: a signed-in person called questionnaire_reconsider';
exception when insufficient_privilege then null;
end $$;
rollback;

-- 8. Fast enough to run on every save: 300 parked postings and 600 answers
--    (put in place without the triggers: what is timed is the one save).
set session_replication_role = replica;
insert into public.jobs (url, title, company, status, help_reason, last_error, user_id)
select 'o/bulk/' || g, 't', 'Employer ' || g, 'needs_help', 'incomplete',
       'Filled 6 fields, but 2 required items are still empty — submitting would be rejected. Stopped before clicking: Question number ' || g || ' about the shift?; Can you work weekends?',
       '00000000-0000-4000-8000-000000000001'
  from generate_series(1, 300) g;
insert into public.answers (q_key, question, answer, confirmed, user_id)
select 'saved question ' || g, 'Saved question ' || g || ' about something else?', 'x', true, '00000000-0000-4000-8000-000000000001'
  from generate_series(1, 600) g;
set session_replication_role = origin;
do $$
declare t0 timestamptz := clock_timestamp();
declare ms numeric;
begin
  update public.answers set answer = 'Yes', confirmed = true, generated = false where q_key = 'can you work weekends' and user_id = '00000000-0000-4000-8000-000000000001';
  ms := extract(epoch from clock_timestamp() - t0) * 1000;
  if pg_temp.state('o/weekends') <> 'queued/-' then raise exception 'FAIL: the weekends posting did not come back'; end if;
  if (select count(*) from public.jobs where url like 'o/bulk/%' and status = 'needs_help') <> 300 then raise exception 'FAIL: a posting still waiting on its own question came back'; end if;
  raise notice 'one save over 300 parked postings and 600 answers: % ms', round(ms);
  if ms > 4000 then raise exception 'FAIL: one save took % ms', round(ms); end if;
end $$;

select 'questionnaire: all checks passed' as result;
