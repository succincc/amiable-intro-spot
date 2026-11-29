-- Rows as they stood before migration 20261129171000 (the hold on uncertain
-- sends), made up: two people, the kinds of posting uncertain.mjs lists and
-- the kinds it does not. Loaded before the migration; loadtest/sendhold.test.sql after.
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000000001', 'owner@example.test'),
  ('00000000-0000-4000-8000-000000000002', 'member@example.test');
insert into public.app_owner (user_id) values ('00000000-0000-4000-8000-000000000001');
insert into public.members (user_id, email, full_name, status) values
  ('00000000-0000-4000-8000-000000000002', 'member@example.test', 'Member Example', 'approved');
insert into public.profile (id, user_id, full_name, email, autopilot) values
  (1, '00000000-0000-4000-8000-000000000001', 'Owner Example', 'owner@example.test', true),
  (1, '00000000-0000-4000-8000-000000000002', 'Member Example', 'member@example.test', true);
insert into public.search_config (id, user_id, daily_cap) values
  (1, '00000000-0000-4000-8000-000000000001', 50),
  (1, '00000000-0000-4000-8000-000000000002', 50)
on conflict do nothing;

insert into public.jobs (url, title, company, status, help_reason, last_error, applied_at, attempts, user_id) values
  ('o/unconfirmed',  't', 'Acme Parts',  'needs_help', 'unconfirmed', 'Pressed Submit; no confirmation page appeared.', null, 2, '00000000-0000-4000-8000-000000000001'),
  ('o/page-loaded',  't', 'Beta Foods',  'needs_help', 'error',       'Filled 9 fields and the page is loaded again with no form.', null, 1, '00000000-0000-4000-8000-000000000001'),
  ('o/never-again',  't', 'Gamma Co',    'needs_help', 'error',       'Stopped. [Submit was pressed and the page then left the form: filed as sent and unconfirmed, never sent again]', null, 1, '00000000-0000-4000-8000-000000000001'),
  ('o/interrupted',  't', 'Delta Co',    'needs_help', 'interrupted', 'A run stopped while this was in hand.', null, 1, '00000000-0000-4000-8000-000000000001'),
  ('o/captcha',      't', 'Echo Co',     'needs_help', 'captcha',     'This portal asks for a human check.', null, 1, '00000000-0000-4000-8000-000000000001'),
  ('o/applied',      't', 'Foxtrot Co',  'applied',    null,          null, now() - interval '3 days', 1, '00000000-0000-4000-8000-000000000001'),
  ('o/queued',       't', 'Golf Co',     'queued',     null,          null, null, 0, '00000000-0000-4000-8000-000000000001'),
  ('m/unconfirmed',  't', 'Acme Parts',  'needs_help', 'unconfirmed', 'Pressed Submit; no confirmation page appeared.', null, 2, '00000000-0000-4000-8000-000000000002');

-- What the employer sent: one confirmation linked to the owner's
-- unconfirmed posting, one more from the same employer linked to none, and
-- one from somebody else.
-- (Linked as the mailbox reader once linked them, without the trigger that
-- now files a linked confirmation's posting as sent, so that the posting
-- stays as uncertain as the 29 are.)
set session_replication_role = replica;
insert into public.emails (message_id, user_id, direction, category, job_id, from_addr, subject, snippet, received_at)
select 'm1', '00000000-0000-4000-8000-000000000001', 'in', 'confirmation', id, 'careers@acmeparts.example', 'Thank you for applying', 'We received your application', now() - interval '2 days'
  from public.jobs where url = 'o/unconfirmed';
set session_replication_role = origin;
insert into public.emails (message_id, user_id, direction, category, job_id, from_addr, subject, snippet, received_at) values
  ('m2', '00000000-0000-4000-8000-000000000001', 'in', 'confirmation', null, 'no-reply@acmeparts.example', 'Acme Parts: application received', 'Thanks', now() - interval '1 day'),
  ('m3', '00000000-0000-4000-8000-000000000001', 'in', 'confirmation', null, 'jobs@zulu.example', 'Application received', 'Thanks', now() - interval '1 day');

create table public.sendhold_test_was as select url, status, help_reason, attempts, last_error from public.jobs;
