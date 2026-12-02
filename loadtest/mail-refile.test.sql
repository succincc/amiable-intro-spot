-- Interviews and offers on file, read again and put right (migration
-- 20261204150000 mail_refile) on made-up rows, on the production structure
-- with every migration applied:
--
--   - an interview invitation stored as something else is filed under its
--     application and moves a sent application to interview, with its
--     evidence on the job_events row; run again, nothing changes;
--   - an offer moves an application at interview to offer;
--   - never against an application on file as rejected (held);
--   - never moved from one application to another;
--   - a message on file as an offer is never refiled as an interview;
--   - only the person's own rows; not callable signed out, nor by someone
--     without a workspace; only interview or offer.
-- An exception fails the run.
--
--   psql -d <db> -v ON_ERROR_STOP=1 -f loadtest/mail-refile.test.sql

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000000f2', 'member-rf@example.test'),
  ('00000000-0000-4000-8000-0000000000f3', 'pending-rf@example.test'),
  ('00000000-0000-4000-8000-0000000000f4', 'other-rf@example.test')
on conflict do nothing;
insert into public.members (user_id, email, full_name, status) values
  ('00000000-0000-4000-8000-0000000000f2', 'member-rf@example.test', 'Member Example', 'approved'),
  ('00000000-0000-4000-8000-0000000000f3', 'pending-rf@example.test', 'Pending Example', 'pending'),
  ('00000000-0000-4000-8000-0000000000f4', 'other-rf@example.test', 'Other Example', 'approved')
on conflict do nothing;

insert into public.jobs (id, user_id, url, title, company, status, applied_at) values
  ('00000000-0000-4000-8000-00000000f101', '00000000-0000-4000-8000-0000000000f2', 'https://jobs.example.test/rf1', 'Analyst', 'Quillfeather Books', 'applied', now() - interval '20 days'),
  ('00000000-0000-4000-8000-00000000f102', '00000000-0000-4000-8000-0000000000f2', 'https://jobs.example.test/rf2', 'Engineer', 'Redstone Freight', 'applied', now() - interval '20 days'),
  ('00000000-0000-4000-8000-00000000f103', '00000000-0000-4000-8000-0000000000f2', 'https://jobs.example.test/rf3', 'Nurse', 'Saltmarsh Clinics', 'applied', now() - interval '20 days'),
  ('00000000-0000-4000-8000-00000000f104', '00000000-0000-4000-8000-0000000000f2', 'https://jobs.example.test/rf4', 'Planner', 'Tidewater Energy', 'applied', now() - interval '20 days'),
  ('00000000-0000-4000-8000-00000000f105', '00000000-0000-4000-8000-0000000000f2', 'https://jobs.example.test/rf5', 'Clerk', 'Umberfield Foods', 'applied', now() - interval '20 days'),
  ('00000000-0000-4000-8000-00000000f401', '00000000-0000-4000-8000-0000000000f4', 'https://jobs.example.test/rf9', 'Analyst', 'Quillfeather Books', 'applied', now() - interval '20 days');

-- Stored by an older reader: an interview as "other" with no application (f101's), an offer
-- as a receipt under f102 (at interview), a rejected application's interview (f103), an
-- offer on file (f105), and the other person's message.
insert into public.emails (user_id, message_id, direction, category, kind, job_id, received_at, subject) values
  ('00000000-0000-4000-8000-0000000000f2', 'rf-int', 'in', 'other', 'other', null, now() - interval '3 days', 'x'),
  ('00000000-0000-4000-8000-0000000000f2', 'rf-int2', 'in', 'interview', 'interview_invitation', '00000000-0000-4000-8000-00000000f102', now() - interval '6 days', 'x'),
  ('00000000-0000-4000-8000-0000000000f2', 'rf-off', 'in', 'confirmation', 'acknowledgement', '00000000-0000-4000-8000-00000000f102', now() - interval '2 days', 'x'),
  ('00000000-0000-4000-8000-0000000000f2', 'rf-rej', 'in', 'rejection', 'rejection', '00000000-0000-4000-8000-00000000f103', now() - interval '5 days', 'x'),
  ('00000000-0000-4000-8000-0000000000f2', 'rf-late', 'in', 'other', 'other', null, now() - interval '1 days', 'x'),
  ('00000000-0000-4000-8000-0000000000f2', 'rf-o5', 'in', 'offer', 'offer', '00000000-0000-4000-8000-00000000f105', now() - interval '1 days', 'x'),
  ('00000000-0000-4000-8000-0000000000f2', 'rf-mine', 'in', 'other', 'other', '00000000-0000-4000-8000-00000000f104', now() - interval '1 days', 'x'),
  ('00000000-0000-4000-8000-0000000000f4', 'rf-theirs', 'in', 'other', 'other', null, now() - interval '1 days', 'x');
do $$ begin
  if (select status from public.jobs where id = '00000000-0000-4000-8000-00000000f102') <> 'interview' then raise exception 'FAIL: setup, no interview'; end if;
  if (select status from public.jobs where id = '00000000-0000-4000-8000-00000000f103') <> 'rejected' then raise exception 'FAIL: setup, not rejected'; end if;
  if (select status from public.jobs where id = '00000000-0000-4000-8000-00000000f105') <> 'offer' then raise exception 'FAIL: setup, no offer'; end if;
end $$;

-- Signed out: refused.

-- cl/sec (20261209100000): the engine calls this as the owner acting for the person (x-act-as), never on the
-- person's own session, which may no longer file mail. An owner for that, where the database has none.
insert into auth.users (id, email) values ('00000000-0000-4000-8000-0000000000ee', 'trusted-owner@example.test') on conflict do nothing;
insert into public.app_owner (user_id) select '00000000-0000-4000-8000-0000000000ee' where not exists (select 1 from public.app_owner);

begin;
set local role anon;
do $$ begin
  perform public.mail_refile('rf-int', 'interview', '00000000-0000-4000-8000-00000000f101', '{}'::jsonb);
  raise exception 'FAIL: anon could call mail_refile';
exception when insufficient_privilege then null;
end $$;
rollback;

-- Without a workspace: refused.
begin;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000f3';
set local role authenticated;
do $$ begin
  perform public.mail_refile('rf-int', 'interview', '00000000-0000-4000-8000-00000000f101', '{}'::jsonb);
  raise exception 'FAIL: a pending member could call mail_refile';
exception when insufficient_privilege then null;
end $$;
rollback;

begin;
-- cl/sec: as the engine runs it, the owner acting for the person.
select set_config('request.jwt.claim.sub', (select user_id::text from public.app_owner limit 1), true);
select set_config('request.headers', '{"x-act-as":"00000000-0000-4000-8000-0000000000f2"}', true);
set local role authenticated;
do $$
declare r jsonb; d jsonb;
begin
  -- Only an interview or an offer.
  begin
    perform public.mail_refile('rf-int', 'rejection', '00000000-0000-4000-8000-00000000f101', '{}'::jsonb);
    raise exception 'FAIL: mail_refile took a rejection';
  exception when invalid_parameter_value then null;
  end;

  -- 1. A missed interview: filed under its application, a sent application moves, with evidence.
  r := public.mail_refile('rf-int', 'interview', '00000000-0000-4000-8000-00000000f101',
         '{"class":"interview","kind":"interview_invitation","rule":"interview or scheduling request","basis":"only","confidence":"medium"}'::jsonb);
  if r->>'result' <> 'moved' or r->>'to' <> 'interview' then raise exception 'FAIL: missed interview not moved: %', r; end if;
  if (select status from public.jobs where id = '00000000-0000-4000-8000-00000000f101') <> 'interview' then raise exception 'FAIL: status not interview'; end if;
  if (select category || '/' || kind || '/' || job_id from public.emails where message_id = 'rf-int') <> 'interview/interview_invitation/00000000-0000-4000-8000-00000000f101' then raise exception 'FAIL: message not filed'; end if;
  select detail into d from public.job_events where job_id = '00000000-0000-4000-8000-00000000f101' and kind = 'interview' order by id desc limit 1;
  if d->>'by' <> 'mailreconcile' or d->>'message_id' <> 'rf-int' or d->>'from' <> 'applied' or d->>'basis' <> 'only' or d->>'rule' is null then raise exception 'FAIL: evidence not recorded: %', d; end if;

  -- 2. Run again: nothing changes, no second event.
  r := public.mail_refile('rf-int', 'interview', '00000000-0000-4000-8000-00000000f101', '{}'::jsonb);
  if r->>'result' <> 'unchanged' then raise exception 'FAIL: second run changed something: %', r; end if;
  if (select count(*) from public.job_events where job_id = '00000000-0000-4000-8000-00000000f101' and kind = 'interview') <> 1 then raise exception 'FAIL: a second interview event'; end if;

  -- 3. A missed offer for an application at interview.
  r := public.mail_refile('rf-off', 'offer', '00000000-0000-4000-8000-00000000f102', '{"rule":"offer language","basis":"thread","confidence":"high"}'::jsonb);
  if r->>'result' <> 'moved' or r->>'from' <> 'interview' or r->>'to' <> 'offer' then raise exception 'FAIL: missed offer not moved: %', r; end if;

  -- 4. Never against an application on file as rejected.
  r := public.mail_refile('rf-late', 'interview', '00000000-0000-4000-8000-00000000f103', '{}'::jsonb);
  if r->>'result' not like 'held:%' then raise exception 'FAIL: an interview reopened a rejected application: %', r; end if;
  if (select status from public.jobs where id = '00000000-0000-4000-8000-00000000f103') <> 'rejected' then raise exception 'FAIL: rejected application moved'; end if;
  if (select category from public.emails where message_id = 'rf-late') <> 'other' then raise exception 'FAIL: held message was written'; end if;

  -- 5. Never moved from one application to another.
  r := public.mail_refile('rf-mine', 'interview', '00000000-0000-4000-8000-00000000f101', '{}'::jsonb);
  if r->>'result' <> 'held: filed under another application' then raise exception 'FAIL: moved between applications: %', r; end if;

  -- 6. An offer on file is never refiled as an interview.
  r := public.mail_refile('rf-o5', 'interview', '00000000-0000-4000-8000-00000000f105', '{}'::jsonb);
  if r->>'result' not like 'held:%' then raise exception 'FAIL: an offer refiled as an interview: %', r; end if;
  if (select status from public.jobs where id = '00000000-0000-4000-8000-00000000f105') <> 'offer' then raise exception 'FAIL: offer taken back'; end if;

  -- 7. Another person's message and application are out of reach.
  r := public.mail_refile('rf-theirs', 'interview', '00000000-0000-4000-8000-00000000f401', '{}'::jsonb);
  if r->>'result' <> 'not found' then raise exception 'FAIL: reached another person''s mail: %', r; end if;
  r := public.mail_refile('rf-late', 'interview', '00000000-0000-4000-8000-00000000f401', '{}'::jsonb);
  if r->>'result' <> 'held: application not found' then raise exception 'FAIL: reached another person''s application: %', r; end if;
end $$;
commit;

do $$ begin
  if (select status from public.jobs where id = '00000000-0000-4000-8000-00000000f401') <> 'applied' then raise exception 'FAIL: the other person''s application moved'; end if;
  if (select category from public.emails where message_id = 'rf-theirs') <> 'other' then raise exception 'FAIL: the other person''s message changed'; end if;
  if exists (select 1 from pg_proc p where p.proname = 'mail_refile' and has_function_privilege('anon', p.oid, 'execute')) then raise exception 'FAIL: anon can execute mail_refile'; end if;
  if not exists (select 1 from pg_proc p where p.proname = 'mail_refile' and p.prosecdef and array_to_string(p.proconfig, ',') like '%search_path=""%') then raise exception 'FAIL: mail_refile not security definer with an empty search_path'; end if;
end $$;

select 'mail-refile: all passed' as result;
