-- Made-up rows as they stand before the onboarding review's migration
-- (20261129110000): answers saved the old way, with nothing saying who said
-- them, and parked postings. Run from the repository's root on the
-- production structure with every migration before it; then the migration;
-- then loadtest/review.test.sql.
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000000001', 'owner@example.test'),
  ('00000000-0000-4000-8000-000000000002', 'member@example.test');
insert into public.app_owner (user_id) values ('00000000-0000-4000-8000-000000000001');
insert into public.members (user_id, email, full_name, status) values
  ('00000000-0000-4000-8000-000000000002', 'member@example.test', 'Member Example', 'approved');
insert into public.profile (id, user_id, full_name, email) values
  (1, '00000000-0000-4000-8000-000000000001', 'Owner Example', 'owner@example.test'),
  (1, '00000000-0000-4000-8000-000000000002', 'Member Example', 'member@example.test');

insert into public.answers (q_key, question, answer, confirmed, generated, reusable, user_id) values
  -- a rule's answer and the person's own were saved alike: who said it cannot be told
  ('can you work weekends', 'Can you work weekends?', 'Yes', true, false, true, '00000000-0000-4000-8000-000000000001'),
  -- assumed by the rules, marked generated
  ('are you legally authorized to work in canada', 'Are you legally authorized to work in Canada?', 'Yes', true, true, true, '00000000-0000-4000-8000-000000000001'),
  -- the model's answer kept for reuse
  ('why do you want this job', 'Why do you want this job?', 'Because.', false, true, true, '00000000-0000-4000-8000-000000000001'),
  -- "About you:" answers are left to the person by every machine path
  ('about you do you have real experience with sql', 'About you: do you have real experience with SQL? 3 posting(s) matched to you ask for it.', 'Yes - weekly reports', true, false, true, '00000000-0000-4000-8000-000000000001'),
  ('about you do you have real experience with excel', 'About you: do you have real experience with Excel? 3 posting(s) matched to you ask for it.', '', false, false, true, '00000000-0000-4000-8000-000000000001'),
  -- questions waiting for an answer
  ('desired hours  per week', 'Desired hours (per week)', '', false, false, true, '00000000-0000-4000-8000-000000000001'),
  ('what is your cumulative gpa', 'What is your cumulative GPA?', '', false, false, true, '00000000-0000-4000-8000-000000000001'),
  ('desired hours  per week', 'Desired hours (per week)', '', false, false, true, '00000000-0000-4000-8000-000000000002'),
  ('can you work weekends', 'Can you work weekends?', 'Yes', true, false, true, '00000000-0000-4000-8000-000000000002');

insert into public.jobs (url, title, company, status, help_reason, last_error, attempts, user_id)
select v.url, 't', 'Example Co', 'needs_help', 'incomplete',
       'Filled 9 fields, but required items are still empty — submitting would be rejected. Stopped before clicking: ' || v.stops, 3, v.who::uuid
from (values
  ('o/hours',        'Desired hours (per week)',                                 '00000000-0000-4000-8000-000000000001'),
  ('o/hours+gpa',    'Desired hours (per week); What is your cumulative GPA?',   '00000000-0000-4000-8000-000000000001'),
  ('o/weekends',     'Can you work weekends?',                                   '00000000-0000-4000-8000-000000000001'),
  ('o/weekends+gpa', 'Can you work weekends?; What is your cumulative GPA?',     '00000000-0000-4000-8000-000000000001'),
  ('o/canada',       'Are you legally authorized to work in Canada?',            '00000000-0000-4000-8000-000000000001'),
  ('o/us',           'Are you legally authorized to work in the United States?', '00000000-0000-4000-8000-000000000001'),
  ('m/hours',        'Desired hours (per week)',                                 '00000000-0000-4000-8000-000000000002'),
  ('m/weekends',     'Can you work weekends?',                                   '00000000-0000-4000-8000-000000000002')
) as v(url, stops, who);

-- What every posting was before the migration.
create table public.review_test_was as select url, status, help_reason, attempts, last_error from public.jobs;
