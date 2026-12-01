-- Self-identification unknown until the person says it (migration
-- 20261203120500, the owner's decision 4 of 1 Dec 2026), on made-up rows, on
-- the production structure (every migration before it applied). Run from the
-- repository root: it applies the migration itself, twice.
--
-- a: every column at the former default, nothing confirmed -> all four unknown.
-- b: each former default made theirs another way (confirmed in the review, a
--    standing choice "decline", a standing choice "ask", their own answer to a
--    disability question) -> all four kept.
-- c: a confirmation at another value does not make the default theirs -> cleared.
-- d: values the person set away from the defaults -> kept.
-- An exception fails the run.
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000000a1', 'a@example.test'), ('00000000-0000-4000-8000-0000000000b2', 'b@example.test'),
  ('00000000-0000-4000-8000-0000000000c3', 'c@example.test'), ('00000000-0000-4000-8000-0000000000d4', 'd@example.test');
insert into public.profile (id, user_id, full_name, veteran_status, disability_status, gender, race_ethnicity) values
  (1, '00000000-0000-4000-8000-0000000000a1', 'A', 'I am not a protected veteran', 'I do not wish to answer', 'Decline to self-identify', 'Decline to self-identify'),
  (1, '00000000-0000-4000-8000-0000000000b2', 'B', 'I am not a protected veteran', 'I do not wish to answer', 'Decline to self-identify', 'Decline to self-identify'),
  (1, '00000000-0000-4000-8000-0000000000c3', 'C', 'I am not a protected veteran', 'I do not wish to answer', 'Decline to self-identify', 'Decline to self-identify'),
  (1, '00000000-0000-4000-8000-0000000000d4', 'D', 'I am a protected veteran', 'No, I do not have a disability and have not had one in the past', 'Female', 'Asian');
insert into public.review_marks (user_id, item, state, value, at) values
  ('00000000-0000-4000-8000-0000000000b2', 'fact:veteran_status', 'confirmed', 'I am not a protected veteran', now()),
  ('00000000-0000-4000-8000-0000000000b2', 'selfid:gender', 'confirmed', 'decline', now()),
  ('00000000-0000-4000-8000-0000000000b2', 'selfid:race', 'confirmed', 'ask', now()),
  ('00000000-0000-4000-8000-0000000000c3', 'fact:veteran_status', 'confirmed', 'I am a protected veteran', now())
on conflict (user_id, item) do update set state = excluded.state, value = excluded.value;
insert into public.answers (user_id, q_key, question, answer, provenance) values
  ('00000000-0000-4000-8000-0000000000b2', 'disability status', 'Disability status', 'I do not wish to answer', 'person'),
  ('00000000-0000-4000-8000-0000000000c3', 'gender', 'Gender', 'Decline to self-identify', 'rule');
-- When each person's facts last changed, set apart from the writes above.
alter table public.profile disable trigger trg_profile_facts_at;
update public.profile set facts_at = '2026-11-01T00:00:00Z';
alter table public.profile enable trigger trg_profile_facts_at;

\i supabase/migrations/20261203120500_selfid_unknown.sql
\i supabase/migrations/20261203120500_selfid_unknown.sql

do $$
declare
  r record;
begin
  select * into r from public.profile where user_id = '00000000-0000-4000-8000-0000000000a1';
  if r.veteran_status is not null or r.disability_status is not null or r.gender is not null or r.race_ethnicity is not null then
    raise exception 'FAIL: a default nobody confirmed was kept: % % % %', r.veteran_status, r.disability_status, r.gender, r.race_ethnicity;
  end if;
  if r.veteran_default_withdrawn_at is null then raise exception 'FAIL: the withdrawal time was not kept for the audit'; end if;
  select * into r from public.profile where user_id = '00000000-0000-4000-8000-0000000000b2';
  if r.veteran_status is distinct from 'I am not a protected veteran' or r.disability_status is distinct from 'I do not wish to answer'
     or r.gender is distinct from 'Decline to self-identify' or r.race_ethnicity is distinct from 'Decline to self-identify' then
    raise exception 'FAIL: a value the person made theirs was cleared';
  end if;
  if r.veteran_default_withdrawn_at is not null then raise exception 'FAIL: a kept veteran status was marked withdrawn'; end if;
  select * into r from public.profile where user_id = '00000000-0000-4000-8000-0000000000c3';
  if r.veteran_status is not null or r.gender is not null then raise exception 'FAIL: a mark at another value, or a rule''s answer, kept a default'; end if;
  select * into r from public.profile where user_id = '00000000-0000-4000-8000-0000000000d4';
  if r.veteran_status is distinct from 'I am a protected veteran' or r.gender is distinct from 'Female' or r.race_ethnicity is distinct from 'Asian' then
    raise exception 'FAIL: a value the person set was changed';
  end if;
  if exists (select 1 from public.profile where facts_at <> '2026-11-01T00:00:00Z') then
    raise exception 'FAIL: clearing an assumption moved when the person''s facts last changed';
  end if;
  if exists (select 1 from pg_catalog.pg_trigger where tgname = 'trg_profile_facts_at' and tgenabled <> 'O') then
    raise exception 'FAIL: the facts_at trigger was left paused';
  end if;
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'profile'
              and column_name in ('veteran_status', 'disability_status', 'gender', 'race_ethnicity') and column_default is not null) then
    raise exception 'FAIL: a self-identification column still has a default';
  end if;
end $$;

-- A new account: nothing in them.
insert into auth.users (id, email) values ('00000000-0000-4000-8000-0000000000e5', 'e@example.test');
insert into public.profile (id, user_id, full_name) values (1, '00000000-0000-4000-8000-0000000000e5', 'E');
do $$ begin
  if exists (select 1 from public.profile where user_id = '00000000-0000-4000-8000-0000000000e5'
              and (veteran_status is not null or disability_status is not null or gender is not null or race_ethnicity is not null)) then
    raise exception 'FAIL: a new account came with a self-identification in it';
  end if;
  if (select facts_at from public.profile where user_id = '00000000-0000-4000-8000-0000000000e5') is null then
    raise exception 'FAIL: the facts_at trigger no longer runs';
  end if;
end $$;

select 'selfidunknown: unconfirmed self-identification cleared, the person''s own kept, twice over, facts_at and the trigger as they were';
