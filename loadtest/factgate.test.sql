-- The default facts held for the person's confirmation, the statements and
-- the person-only questions (migration 20261129170000), on made-up rows, on
-- the production structure with every migration from 20261129110000 on.
-- First the database's readings are held to the one list of examples the
-- engine and the panel are held to (loadtest/question-keys.json); then two
-- people save answers and confirm facts and statements, each with their
-- own session, and every posting is checked by name: back in the queue
-- (only where nothing else it stopped on still waits), or left exactly as
-- it was. An exception fails the run. Run from the repository's root.
\set corpus `cat loadtest/question-keys.json`
create temporary table corpus as select :'corpus'::jsonb as c;

do $$
declare
  c jsonb := (select c from corpus);
  e jsonb;
  bad int := 0;
  k text;
begin
  for e in select * from jsonb_array_elements(c -> 'facts') loop
    k := public.question_key(e ->> 'item', '');
    if public.question_profile_field(k) is distinct from e ->> 'field' or not public.question_for_person(e ->> 'item') then
      raise warning 'fact: % -> % (want %)', e ->> 'item', public.question_profile_field(k), e ->> 'field';
      bad := bad + 1;
    end if;
  end loop;
  for e in select * from jsonb_array_elements(c -> 'statements') loop
    k := public.question_key(e ->> 'q', e ->> 'company');
    if public.question_statement(k) is distinct from e ->> 'statement' then
      raise warning 'statement: % -> % (want %)', e ->> 'q', public.question_statement(k), e ->> 'statement';
      bad := bad + 1;
    end if;
  end loop;
  for e in select * from jsonb_array_elements(c -> 'topics') loop
    if public.question_person_topic(e ->> 'key') is distinct from (e ->> 'person')::boolean then
      raise warning 'topic: %', e ->> 'key';
      bad := bad + 1;
    end if;
  end loop;
  for e in select * from jsonb_array_elements(c -> 'fields') loop
    if public.question_profile_field(e ->> 'key') is distinct from e ->> 'field' then
      raise warning 'field: % -> % (want %)', e ->> 'key', public.question_profile_field(e ->> 'key'), e ->> 'field';
      bad := bad + 1;
    end if;
  end loop;
  if bad > 0 then raise exception 'FAIL: % reading(s) differ from loadtest/question-keys.json', bad; end if;
  if jsonb_array_length(c -> 'statements') < 20 or jsonb_array_length(c -> 'facts') <> 8 then raise exception 'FAIL: the list of examples is short'; end if;
end $$;

-- Two people: o (the owner, every fact at its default) and m (an approved
-- member who gave a United States citizenship, an adult date of birth and
-- a home state: work rights, age and country follow from those).
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000000001', 'owner@example.test'),
  ('00000000-0000-4000-8000-000000000002', 'member@example.test');
insert into public.app_owner (user_id) values ('00000000-0000-4000-8000-000000000001');
insert into public.members (user_id, email, full_name, status) values
  ('00000000-0000-4000-8000-000000000002', 'member@example.test', 'Member Example', 'approved');
-- Work authorization, sponsorship and the veteran status as rows held them
-- before 20261203120500 (the columns' former defaults, never confirmed): the
-- gate still holds them where they are met.
insert into public.profile (id, user_id, full_name, email, resume_text, work_authorized, needs_sponsorship, veteran_status) values
  (1, '00000000-0000-4000-8000-000000000001', 'Owner Example', 'owner@example.test', 'Clerk, Beta Foods, 2019 - Present', 'Yes', 'No', 'I am not a protected veteran'),
  (1, '00000000-0000-4000-8000-000000000002', 'Member Example', 'member@example.test', null, 'Yes', 'No', 'I am not a protected veteran');
update public.profile set citizenship = 'United States only', date_of_birth = '01/02/1990', state = 'NJ'
 where user_id = '00000000-0000-4000-8000-000000000002';
-- That was written as the workspace was set up, not as a fact changed by
-- the person: the marks it left are taken off so the member starts as the
-- owner does.
delete from public.review_marks;

do $$ begin
  if public.profile_held_facts('00000000-0000-4000-8000-000000000001') <> array['work_authorized', 'needs_sponsorship', 'over_18', 'can_background_check', 'veteran_status', 'willing_to_relocate', 'earliest_start', 'country'] then
    raise exception 'FAIL: the owner''s held facts are %', public.profile_held_facts('00000000-0000-4000-8000-000000000001');
  end if;
  if public.profile_held_facts('00000000-0000-4000-8000-000000000002') <> array['can_background_check', 'veteran_status', 'willing_to_relocate', 'earliest_start'] then
    raise exception 'FAIL: the member''s held facts are % (citizenship, age and home state imply the rest)', public.profile_held_facts('00000000-0000-4000-8000-000000000002');
  end if;
  if public.profile_verified('00000000-0000-4000-8000-000000000001') ->> 'work_authorized' is not null then raise exception 'FAIL: a held fact is on file as the questions read it'; end if;
  if public.profile_verified('00000000-0000-4000-8000-000000000002') ->> 'work_authorized' <> 'Yes' then raise exception 'FAIL: a derived fact was held'; end if;
end $$;

create temporary table notes (k text primary key, note text);
insert into notes values
  ('auth', 'Filled 6 fields, but 1 required item is still empty — submitting would be rejected. Stopped before clicking: Are you authorized to work in the United States?'),
  ('auth+hours', 'Filled 6 fields, but 2 required items are still empty — submitting would be rejected. Stopped before clicking: Are you authorized to work in the United States?; Desired hours (per week)'),
  ('hours', 'Filled 6 fields, but 1 required item is still empty — submitting would be rejected. Stopped before clicking: Desired hours (per week)'),
  ('vet', 'Filled 6 fields, but 1 required item is still empty — submitting would be rejected. Stopped before clicking: Veteran status'),
  ('country', 'Filled 6 fields, but 1 required item is still empty — submitting would be rejected. Stopped before clicking: Country you live in'),
  ('relocate', 'Filled 6 fields, but 1 required item is still empty — submitting would be rejected. Stopped before clicking: Are you willing to relocate?'),
  ('term', 'Filled 6 fields, but 1 required item is still empty — submitting would be rejected. Stopped before clicking: Have you ever been terminated from a job?'),
  ('term+hours', 'Filled 6 fields, but 2 required items are still empty — submitting would be rejected. Stopped before clicking: Have you ever been fired or asked to resign from any position?; Desired hours (per week)'),
  ('noncompete', 'Filled 6 fields, but 1 required item is still empty — submitting would be rejected. Stopped before clicking: Are you bound by a non-compete agreement?'),
  ('worked', 'Filled 6 fields, but 1 required item is still empty — submitting would be rejected. Stopped before clicking: Have you ever worked for this company?'),
  ('relatives+hours', 'Filled 6 fields, but 2 required items are still empty — submitting would be rejected. Stopped before clicking: Do you have relatives working at this company?; Desired hours (per week)'),
  ('auth-pressed', 'Filled 6 fields, pressed Submit and the page is loaded again. Stopped before clicking: Are you authorized to work in the United States?');

insert into public.jobs (url, title, company, status, help_reason, last_error, attempts, user_id)
select v.url, 't', v.company, 'needs_help', 'incomplete', (select note from notes where k = v.note), 3, v.who::uuid
from (values
  ('o/auth',            'Example Co', 'auth',            '00000000-0000-4000-8000-000000000001'),
  ('o/auth+hours',      'Example Co', 'auth+hours',      '00000000-0000-4000-8000-000000000001'),
  ('o/hours',           'Example Co', 'hours',           '00000000-0000-4000-8000-000000000001'),
  ('o/vet',             'Example Co', 'vet',             '00000000-0000-4000-8000-000000000001'),
  ('o/country',         'Example Co', 'country',         '00000000-0000-4000-8000-000000000001'),
  ('o/relocate',        'Example Co', 'relocate',        '00000000-0000-4000-8000-000000000001'),
  ('o/term',            'Example Co', 'term',            '00000000-0000-4000-8000-000000000001'),
  ('o/term+hours',      'Example Co', 'term+hours',      '00000000-0000-4000-8000-000000000001'),
  ('o/noncompete',      'Example Co', 'noncompete',      '00000000-0000-4000-8000-000000000001'),
  ('o/worked-acme',     'Acme Parts', 'worked',          '00000000-0000-4000-8000-000000000001'),
  ('o/worked-beta',     'Beta Foods', 'worked',          '00000000-0000-4000-8000-000000000001'),
  ('o/relatives+hours', 'Acme Parts', 'relatives+hours', '00000000-0000-4000-8000-000000000001'),
  ('o/auth-pressed',    'Example Co', 'auth-pressed',    '00000000-0000-4000-8000-000000000001'),
  ('m/auth+hours',      'Example Co', 'auth+hours',      '00000000-0000-4000-8000-000000000002'),
  ('m/vet',             'Example Co', 'vet',             '00000000-0000-4000-8000-000000000002')
) as v(url, company, note, who);

-- The questions as the applier recorded them, and answers nobody can say
-- who gave (saved before anything said: legacy), to a person-only question
-- and to one a statement covers: neither settles anything.
insert into public.answers (q_key, question, answer, confirmed, options, user_id) values
  ('desired hours  per week', 'Desired hours (per week)', '', false, '[]', '00000000-0000-4000-8000-000000000001'),
  ('desired hours  per week', 'Desired hours (per week)', '', false, '[]', '00000000-0000-4000-8000-000000000002'),
  ('do you have relatives working at acme parts', 'Do you have relatives working at Acme Parts?', 'No', true, '[]', '00000000-0000-4000-8000-000000000001'),
  ('have you ever been fired or asked to resign from any position', 'Have you ever been fired or asked to resign from any position?', 'No', true, '[]', '00000000-0000-4000-8000-000000000001');

create temporary table was as select url, status, help_reason, last_error, attempts from public.jobs;
grant select on was, notes to authenticated;
create or replace function pg_temp.state(u text) returns text language sql as $$
  select status || '/' || coalesce(help_reason, '-') from public.jobs where url = u
$$;
create or replace function pg_temp.unchanged(u text) returns boolean language sql as $$
  select j.status = w.status and j.help_reason is not distinct from w.help_reason and j.attempts = w.attempts and j.last_error is not distinct from w.last_error
    from public.jobs j join was w using (url) where j.url = u
$$;
create or replace function pg_temp.back(u text) returns boolean language sql as $$
  select status = 'queued' and help_reason is null and attempts = 0 from public.jobs where url = u
$$;

do $$ begin
  if (select provenance from public.answers where q_key = 'do you have relatives working at acme parts') <> 'legacy' then raise exception 'FAIL: the seed answer was not legacy'; end if;
end $$;

-- 1. The owner answers the hours. Only the posting that waited on nothing
--    else comes back: a held fact, a statement's wording answered by
--    nobody, and a person-only question answered by nobody still hold.
begin;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
set local role authenticated;
update public.answers set answer = '30', confirmed = true, provenance = 'person' where q_key = 'desired hours  per week';
commit;
do $$
declare u text;
begin
  if not pg_temp.back('o/hours') then raise exception 'FAIL: the hours posting did not come back (%)', pg_temp.state('o/hours'); end if;
  foreach u in array array['o/auth+hours', 'o/term+hours', 'o/relatives+hours', 'o/auth', 'o/vet', 'o/term'] loop
    if not pg_temp.unchanged(u) then raise exception 'FAIL: % came back while it still waits on the person (%)', u, pg_temp.state(u); end if;
  end loop;
  foreach u in array array['m/auth+hours', 'm/vet'] loop
    if not pg_temp.unchanged(u) then raise exception 'FAIL: the owner''s answer moved the member''s %', u; end if;
  end loop;
end $$;

-- 2. The owner confirms work authorisation in the review, at the value on
--    file: no profile column changes, and the postings that waited on it
--    (and on nothing else now) come back. The one that may have been
--    pressed stays.
begin;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
set local role authenticated;
insert into public.review_marks (item, state, value) values ('fact:work_authorized', 'confirmed', 'Yes');
commit;
do $$
declare u text;
begin
  if not pg_temp.back('o/auth') then raise exception 'FAIL: confirming the fact did not bring back its posting (%)', pg_temp.state('o/auth'); end if;
  if not pg_temp.back('o/auth+hours') then raise exception 'FAIL: confirming the fact did not bring back a posting whose other question is answered (%)', pg_temp.state('o/auth+hours'); end if;
  if not pg_temp.unchanged('o/auth-pressed') then raise exception 'FAIL: a posting that may have been pressed came back'; end if;
  foreach u in array array['o/vet', 'o/country', 'o/relocate', 'o/term', 'o/noncompete', 'o/worked-acme', 'o/relatives+hours', 'm/auth+hours'] loop
    if not pg_temp.unchanged(u) then raise exception 'FAIL: confirming work authorisation moved % (%)', u, pg_temp.state(u); end if;
  end loop;
  if 'work_authorized' = any(public.profile_held_facts('00000000-0000-4000-8000-000000000001')) then raise exception 'FAIL: a confirmed fact is still held'; end if;
end $$;

-- 3. A skip, and a confirmation at another value than the one on file,
--    settle nothing; the veteran status confirmed does.
begin;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
set local role authenticated;
insert into public.review_marks (item, state, value) values ('fact:country', 'confirmed', 'Canada');
insert into public.review_marks (item, state, value) values ('fact:veteran_status', 'skipped', null);
commit;
do $$ begin
  if not pg_temp.unchanged('o/country') then raise exception 'FAIL: a confirmation at another value brought back the country posting'; end if;
  if not pg_temp.unchanged('o/vet') then raise exception 'FAIL: a skip brought back the veteran posting'; end if;
end $$;
begin;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
set local role authenticated;
update public.review_marks set state = 'confirmed', value = 'I am not a protected veteran' where item = 'fact:veteran_status';
commit;
do $$ begin
  if not pg_temp.back('o/vet') then raise exception 'FAIL: the veteran status confirmed did not bring back its posting (%)', pg_temp.state('o/vet'); end if;
  if not pg_temp.unchanged('m/vet') then raise exception 'FAIL: the owner''s confirmation moved the member''s posting'; end if;
end $$;

-- 4. A fact changed in Settings, even back to its default, is the person's.
begin;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
set local role authenticated;
update public.profile set willing_to_relocate = 'Yes' where id = 1;
update public.profile set willing_to_relocate = 'No' where id = 1;
commit;
do $$ begin
  if not pg_temp.back('o/relocate') then raise exception 'FAIL: the relocation fact saved did not bring back its posting (%)', pg_temp.state('o/relocate'); end if;
  if (select value from public.review_marks where user_id = '00000000-0000-4000-8000-000000000001' and item = 'fact:willing_to_relocate') <> 'No' then raise exception 'FAIL: the value the person chose was not marked as theirs'; end if;
  if 'willing_to_relocate' = any(public.profile_held_facts('00000000-0000-4000-8000-000000000001')) then raise exception 'FAIL: a fact the person set back to its default is still held'; end if;
end $$;

-- 5. The statements. Terminated "No" settles both its wordings (the one
--    with a legacy answer, now with the hours answered, too); a "Yes" to
--    the restrictive agreement settles nothing; the resume listing every
--    employer settles the employer the resume does not name, and only it.
begin;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
set local role authenticated;
insert into public.review_marks (item, state, value) values ('statement:terminated', 'confirmed', 'No');
insert into public.review_marks (item, state, value) values ('statement:restrictive_agreement', 'confirmed', 'Yes');
insert into public.review_marks (item, state, value) values ('statement:resume_complete', 'confirmed', 'Yes');
commit;
do $$ begin
  if not pg_temp.back('o/term') then raise exception 'FAIL: the terminated statement did not bring back its wording (%)', pg_temp.state('o/term'); end if;
  if not pg_temp.back('o/term+hours') then raise exception 'FAIL: the terminated statement did not bring back another wording (%)', pg_temp.state('o/term+hours'); end if;
  if not pg_temp.unchanged('o/noncompete') then raise exception 'FAIL: a Yes to a statement settled a wording of it'; end if;
  if not pg_temp.back('o/worked-acme') then raise exception 'FAIL: an employer the complete resume does not name did not come back (%)', pg_temp.state('o/worked-acme'); end if;
  if not pg_temp.unchanged('o/worked-beta') then raise exception 'FAIL: an employer the resume names was settled for the person'; end if;
  if not pg_temp.unchanged('o/relatives+hours') then raise exception 'FAIL: a person-only question answered by nobody let its posting go'; end if;
end $$;

-- 6. The person answers the relatives question themselves: it comes back.
begin;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
set local role authenticated;
update public.answers set answer = 'No', confirmed = true, provenance = 'person' where q_key = 'do you have relatives working at acme parts';
commit;
do $$ begin
  if not pg_temp.back('o/relatives+hours') then raise exception 'FAIL: the person''s own answer did not bring back the relatives posting (%)', pg_temp.state('o/relatives+hours'); end if;
end $$;

-- 7. The member: work rights follow from the citizenship, so the hours
--    answered alone bring the posting back.
begin;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000002';
set local role authenticated;
update public.answers set answer = '20', confirmed = true, provenance = 'person' where q_key = 'desired hours  per week';
commit;
do $$ begin
  if not pg_temp.back('m/auth+hours') then raise exception 'FAIL: a fact derived from the citizenship held the member''s posting (%)', pg_temp.state('m/auth+hours'); end if;
  if not pg_temp.unchanged('m/vet') then raise exception 'FAIL: the member''s held veteran status let its posting go'; end if;
end $$;

-- 8. Each person's marks are their own: the member cannot confirm the owner's.
do $$
declare n int;
begin
  begin
    set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000002';
    set local role authenticated;
    insert into public.review_marks (user_id, item, state, value) values ('00000000-0000-4000-8000-000000000001', 'fact:country', 'confirmed', 'United States');
    raise exception 'FAIL: a mark was written for another person';
  exception when insufficient_privilege or check_violation then
    null;
  end;
  reset role;
  select count(*) into n from public.review_marks where user_id = '00000000-0000-4000-8000-000000000001' and item = 'fact:country' and value = 'United States';
  if n <> 0 then raise exception 'FAIL: another person''s mark is on the owner''s record'; end if;
end $$;

select 'factgate: held facts, statements and person-only questions hold and free only what they should';
