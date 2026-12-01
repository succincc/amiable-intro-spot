-- Sensitive facts unknown until the person says them (migration
-- 20261203120500, the owner's decisions 4 and 4b of 1 Dec 2026), on made-up
-- rows, on the production structure (every migration before it applied). Run
-- from the repository root: it applies the migration itself, twice.
--
-- a: every column at the former default, nothing confirmed -> all six unknown.
-- b: each former default made theirs another way (confirmed in the review, a
--    standing choice "decline", a standing choice "ask", their own answer to a
--    disability question) -> all four kept.
-- c: a confirmation at another value does not make the default theirs -> cleared;
--    their own Yes to "authorized to work in Canada" says nothing of the United States -> cleared.
-- f: work authorization and sponsorship confirmed (in the review; their own answer to the U.S. question) -> kept.
-- d: values the person set away from the defaults -> kept.
-- An exception fails the run.
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000000a1', 'a@example.test'), ('00000000-0000-4000-8000-0000000000b2', 'b@example.test'),
  ('00000000-0000-4000-8000-0000000000c3', 'c@example.test'), ('00000000-0000-4000-8000-0000000000d4', 'd@example.test');
insert into auth.users (id, email) values ('00000000-0000-4000-8000-0000000000f6', 'f@example.test');
insert into public.profile (id, user_id, full_name, work_authorized, needs_sponsorship, citizenship, veteran_status, disability_status, gender, race_ethnicity) values
  (1, '00000000-0000-4000-8000-0000000000a1', 'A', 'Yes', 'No', 'United States only', 'I am not a protected veteran', 'I do not wish to answer', 'Decline to self-identify', 'Decline to self-identify'),
  (1, '00000000-0000-4000-8000-0000000000b2', 'B', 'Yes', 'No', null, 'I am not a protected veteran', 'I do not wish to answer', 'Decline to self-identify', 'Decline to self-identify'),
  (1, '00000000-0000-4000-8000-0000000000c3', 'C', 'Yes', 'No', null, 'I am not a protected veteran', 'I do not wish to answer', 'Decline to self-identify', 'Decline to self-identify'),
  (1, '00000000-0000-4000-8000-0000000000d4', 'D', 'No', 'Yes', null, 'I am a protected veteran', 'No, I do not have a disability and have not had one in the past', 'Female', 'Asian'),
  (1, '00000000-0000-4000-8000-0000000000f6', 'F', 'Yes', 'No', null, null, null, null, null);
insert into public.review_marks (user_id, item, state, value, at) values
  ('00000000-0000-4000-8000-0000000000b2', 'fact:veteran_status', 'confirmed', 'I am not a protected veteran', now()),
  ('00000000-0000-4000-8000-0000000000b2', 'selfid:gender', 'confirmed', 'decline', now()),
  ('00000000-0000-4000-8000-0000000000b2', 'selfid:race', 'confirmed', 'ask', now()),
  ('00000000-0000-4000-8000-0000000000c3', 'fact:veteran_status', 'confirmed', 'I am a protected veteran', now()),
  ('00000000-0000-4000-8000-0000000000f6', 'fact:work_authorized', 'confirmed', 'Yes', now())
on conflict (user_id, item) do update set state = excluded.state, value = excluded.value;
insert into public.answers (user_id, q_key, question, answer, provenance) values
  ('00000000-0000-4000-8000-0000000000b2', 'disability status', 'Disability status', 'I do not wish to answer', 'person'),
  ('00000000-0000-4000-8000-0000000000c3', 'gender', 'Gender', 'Decline to self-identify', 'rule'),
  ('00000000-0000-4000-8000-0000000000c3', public.question_key('Are you legally authorized to work in Canada?', ''), 'Are you legally authorized to work in Canada?', 'Yes', 'person'),
  ('00000000-0000-4000-8000-0000000000f6', public.question_key('Will you now or in the future require sponsorship for employment visa status?', ''), 'Will you now or in the future require sponsorship for employment visa status?', 'No', 'person');
-- When each person's facts last changed, set apart from the writes above.
alter table public.profile disable trigger trg_profile_facts_at;
update public.profile set facts_at = '2026-11-01T00:00:00Z';
alter table public.profile enable trigger trg_profile_facts_at;

\i supabase/migrations/20261203120500_sensitive_facts_unknown.sql
\i supabase/migrations/20261203120500_sensitive_facts_unknown.sql

do $$
declare
  r record;
begin
  select * into r from public.profile where user_id = '00000000-0000-4000-8000-0000000000a1';
  if r.veteran_status is not null or r.disability_status is not null or r.gender is not null or r.race_ethnicity is not null
     or r.work_authorized is not null or r.needs_sponsorship is not null then
    raise exception 'FAIL: a default nobody confirmed was kept: % % % % % %', r.work_authorized, r.needs_sponsorship, r.veteran_status, r.disability_status, r.gender, r.race_ethnicity;
  end if;
  if r.citizenship is distinct from 'United States only' then raise exception 'FAIL: the citizenship was touched'; end if;
  if not (r.default_withdrawn ?& array['work_authorized', 'needs_sponsorship', 'veteran_status', 'disability_status', 'gender', 'race_ethnicity']) then
    raise exception 'FAIL: the withdrawal times were not kept for the audit: %', r.default_withdrawn;
  end if;
  select * into r from public.profile where user_id = '00000000-0000-4000-8000-0000000000b2';
  if r.veteran_status is distinct from 'I am not a protected veteran' or r.disability_status is distinct from 'I do not wish to answer'
     or r.gender is distinct from 'Decline to self-identify' or r.race_ethnicity is distinct from 'Decline to self-identify' then
    raise exception 'FAIL: a value the person made theirs was cleared';
  end if;
  if r.default_withdrawn ? 'veteran_status' then raise exception 'FAIL: a kept veteran status was marked withdrawn'; end if;
  select * into r from public.profile where user_id = '00000000-0000-4000-8000-0000000000c3';
  if r.veteran_status is not null or r.gender is not null then raise exception 'FAIL: a mark at another value, or a rule''s answer, kept a default'; end if;
  if r.work_authorized is not null then raise exception 'FAIL: a Yes about Canada was read as the United States'; end if;
  select * into r from public.profile where user_id = '00000000-0000-4000-8000-0000000000d4';
  if r.veteran_status is distinct from 'I am a protected veteran' or r.gender is distinct from 'Female' or r.race_ethnicity is distinct from 'Asian'
     or r.work_authorized is distinct from 'No' or r.needs_sponsorship is distinct from 'Yes' then
    raise exception 'FAIL: a value the person set was changed';
  end if;
  select * into r from public.profile where user_id = '00000000-0000-4000-8000-0000000000f6';
  if r.work_authorized is distinct from 'Yes' or r.needs_sponsorship is distinct from 'No' then
    raise exception 'FAIL: work authorization or sponsorship the person confirmed was cleared: % %', r.work_authorized, r.needs_sponsorship;
  end if;
  if exists (select 1 from public.profile where facts_at <> '2026-11-01T00:00:00Z') then
    raise exception 'FAIL: clearing an assumption moved when the person''s facts last changed';
  end if;
  if exists (select 1 from pg_catalog.pg_trigger where tgname = 'trg_profile_facts_at' and tgenabled <> 'O') then
    raise exception 'FAIL: the facts_at trigger was left paused';
  end if;
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'profile'
              and column_name in ('work_authorized', 'needs_sponsorship', 'veteran_status', 'disability_status', 'gender', 'race_ethnicity') and column_default is not null) then
    raise exception 'FAIL: a sensitive column still has a default';
  end if;
end $$;

-- A new account: nothing in them.
insert into auth.users (id, email) values ('00000000-0000-4000-8000-0000000000e5', 'e@example.test');
insert into public.profile (id, user_id, full_name) values (1, '00000000-0000-4000-8000-0000000000e5', 'E');
do $$ begin
  if exists (select 1 from public.profile where user_id = '00000000-0000-4000-8000-0000000000e5'
              and (veteran_status is not null or disability_status is not null or gender is not null or race_ethnicity is not null
                   or work_authorized is not null or needs_sponsorship is not null)) then
    raise exception 'FAIL: a new account came with a sensitive fact in it';
  end if;
  if (select facts_at from public.profile where user_id = '00000000-0000-4000-8000-0000000000e5') is null then
    raise exception 'FAIL: the facts_at trigger no longer runs';
  end if;
end $$;

-- A held posting goes back by itself once the person answers (the START question's writes: the column and
-- the review's confirmation, as src/lib/workauth.functions.ts makes them with the person's own session);
-- a question about Canada is not answered by the U.S. fact and stays with the person.
update public.profile set autopilot = true where user_id = '00000000-0000-4000-8000-0000000000a1';
insert into public.members (user_id, email, full_name, status) values ('00000000-0000-4000-8000-0000000000a1', 'a@example.test', 'A', 'approved') on conflict do nothing;
insert into public.jobs (user_id, url, title, company, status, help_reason, last_error, score, found_at) values
  ('00000000-0000-4000-8000-0000000000a1', 'https://sens.example.test/1', 'Clerk', 'Example Co 1', 'needs_help', 'incomplete', 'Filled 3 fields, then stopped on: Will you now or in the future require sponsorship for employment visa status?', 8, now()),
  ('00000000-0000-4000-8000-0000000000a1', 'https://sens.example.test/2', 'Clerk', 'Example Co 2', 'needs_help', 'incomplete', 'Filled 3 fields, then stopped on: Are you legally authorized to work in Canada?', 8, now()),
  ('00000000-0000-4000-8000-0000000000a1', 'https://sens.example.test/3', 'Clerk', 'Example Co 3', 'needs_help', 'incomplete', 'Filled 3 fields, then stopped on: Are you legally authorized to work in the United States?', 8, now()),
  ('00000000-0000-4000-8000-0000000000a1', 'https://sens.example.test/4', 'Clerk', 'Example Co 4', 'queued', null, null, 8, now());
begin;
set local role authenticated;
set local "request.jwt.claims" = '{"sub": "00000000-0000-4000-8000-0000000000a1", "role": "authenticated"}';
update public.profile set needs_sponsorship = 'No' where id = 1;
insert into public.review_marks (item, state, value, at) values ('fact:needs_sponsorship', 'confirmed', 'No', now())
  on conflict (user_id, item) do update set state = excluded.state, value = excluded.value, at = excluded.at;
commit;
do $$ begin
  if (select status from public.jobs where url = 'https://sens.example.test/1') <> 'queued' then raise exception 'FAIL: the posting held on sponsorship did not go back once it was answered'; end if;
  if (select status from public.jobs where url = 'https://sens.example.test/2') <> 'needs_help' then raise exception 'FAIL: a Canada question was answered by the U.S. sponsorship answer'; end if;
  if (select status from public.jobs where url = 'https://sens.example.test/3') <> 'needs_help' then raise exception 'FAIL: a posting waiting on work authorization went back on the sponsorship answer'; end if;
  if (select autopilot from public.profile where user_id = '00000000-0000-4000-8000-0000000000a1') is not true then raise exception 'FAIL: START was switched off'; end if;
end $$;

select 'sensitivefacts: unconfirmed work authorization, sponsorship and self-identification cleared, the person''s own kept, another country''s answer not read as the United States, a held posting back once answered and START left on, twice over, facts_at and the trigger as they were';
