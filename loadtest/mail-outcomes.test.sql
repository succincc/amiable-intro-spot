-- Rejections and the status precedence (migration 20261202150000) on
-- made-up rows, on the production structure with every migration applied:
--
--   - a rejection closes an application that was sent;
--   - never an offer;
--   - an interview only for a rejection of the same application that is
--     newer than its interview (a rejection after interview); an older one
--     changes nothing;
--   - a rejection filed under another application never touches this one;
--   - mail_reconcile files a message read again as a rejection, gives it an
--     application only where it had none (never moves it), moves the status
--     by the same precedence, records the move's provenance on job_events,
--     and changes nothing the second time; only the person's own rows; not
--     callable signed out or by someone without a workspace.
-- An exception fails the run.
--
--   psql -d <db> -v ON_ERROR_STOP=1 -f loadtest/mail-outcomes.test.sql

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000000e1', 'owner-mo@example.test'),
  ('00000000-0000-4000-8000-0000000000e2', 'member-mo@example.test'),
  ('00000000-0000-4000-8000-0000000000e3', 'pending-mo@example.test'),
  ('00000000-0000-4000-8000-0000000000e4', 'other-mo@example.test')
on conflict do nothing;
insert into public.members (user_id, email, full_name, status) values
  ('00000000-0000-4000-8000-0000000000e2', 'member-mo@example.test', 'Member Example', 'approved'),
  ('00000000-0000-4000-8000-0000000000e3', 'pending-mo@example.test', 'Pending Example', 'pending'),
  ('00000000-0000-4000-8000-0000000000e4', 'other-mo@example.test', 'Other Example', 'approved')
on conflict do nothing;

-- The member's applications: sent, at interview, at offer, a second at the interview's employer.
insert into public.jobs (id, user_id, url, title, company, status, applied_at) values
  ('00000000-0000-4000-8000-00000000e101', '00000000-0000-4000-8000-0000000000e2', 'https://jobs.example.test/1', 'Analyst', 'Acme Robotics', 'applied', now() - interval '20 days'),
  ('00000000-0000-4000-8000-00000000e102', '00000000-0000-4000-8000-0000000000e2', 'https://jobs.example.test/2', 'Engineer', 'Bluefin Analytics', 'applied', now() - interval '20 days'),
  ('00000000-0000-4000-8000-00000000e103', '00000000-0000-4000-8000-0000000000e2', 'https://jobs.example.test/3', 'Nurse', 'Cobalt Health', 'applied', now() - interval '20 days'),
  ('00000000-0000-4000-8000-00000000e104', '00000000-0000-4000-8000-0000000000e2', 'https://jobs.example.test/4', 'Engineer II', 'Bluefin Analytics', 'applied', now() - interval '20 days'),
  ('00000000-0000-4000-8000-00000000e105', '00000000-0000-4000-8000-0000000000e2', 'https://jobs.example.test/5', 'Planner', 'Driftwood', 'applied', now() - interval '20 days'),
  ('00000000-0000-4000-8000-00000000e106', '00000000-0000-4000-8000-0000000000e2', 'https://jobs.example.test/6', 'Clerk', 'Evergreen', 'applied', now() - interval '20 days'),
  ('00000000-0000-4000-8000-00000000e401', '00000000-0000-4000-8000-0000000000e4', 'https://jobs.example.test/9', 'Analyst', 'Acme Robotics', 'applied', now() - interval '20 days');

-- Interview at Bluefin (e102) ten days ago, an offer at Cobalt (e103).
insert into public.emails (user_id, message_id, direction, category, job_id, received_at, subject) values
  ('00000000-0000-4000-8000-0000000000e2', 'mo-int', 'in', 'interview', '00000000-0000-4000-8000-00000000e102', now() - interval '10 days', 'x'),
  ('00000000-0000-4000-8000-0000000000e2', 'mo-off', 'in', 'offer', '00000000-0000-4000-8000-00000000e103', now() - interval '5 days', 'x');
-- The move to interview happened when that mail was read, ten days ago, not now.
update public.job_events set at = now() - interval '10 days' where job_id = '00000000-0000-4000-8000-00000000e102' and kind = 'interview';
do $$ begin
  if (select status from public.jobs where id = '00000000-0000-4000-8000-00000000e102') <> 'interview' then raise exception 'FAIL: setup, no interview'; end if;
  if (select status from public.jobs where id = '00000000-0000-4000-8000-00000000e103') <> 'offer' then raise exception 'FAIL: setup, no offer'; end if;
end $$;

-- 1. A rejection closes an application that was sent.
insert into public.emails (user_id, message_id, direction, category, kind, job_id, received_at, subject) values
  ('00000000-0000-4000-8000-0000000000e2', 'mo-r1', 'in', 'rejection', 'rejection', '00000000-0000-4000-8000-00000000e101', now() - interval '2 days', 'x');
do $$ begin
  if (select status from public.jobs where id = '00000000-0000-4000-8000-00000000e101') <> 'rejected' then raise exception 'FAIL: a rejection did not close an application that was sent'; end if;
end $$;

-- 2. Never an offer.
insert into public.emails (user_id, message_id, direction, category, kind, job_id, received_at, subject) values
  ('00000000-0000-4000-8000-0000000000e2', 'mo-r2', 'in', 'rejection', 'rejection', '00000000-0000-4000-8000-00000000e103', now() - interval '1 day', 'x');
do $$ begin
  if (select status from public.jobs where id = '00000000-0000-4000-8000-00000000e103') <> 'offer' then raise exception 'FAIL: a rejection overwrote an offer'; end if;
end $$;

-- 3. An interview: an older rejection of the same application changes nothing.
insert into public.emails (user_id, message_id, direction, category, kind, job_id, received_at, subject) values
  ('00000000-0000-4000-8000-0000000000e2', 'mo-r3', 'in', 'rejection', 'rejection', '00000000-0000-4000-8000-00000000e102', now() - interval '12 days', 'x');
do $$ begin
  if (select status from public.jobs where id = '00000000-0000-4000-8000-00000000e102') <> 'interview' then raise exception 'FAIL: a rejection older than the interview closed it'; end if;
end $$;

-- 4. A rejection of ANOTHER application at the same employer never touches this one.
insert into public.emails (user_id, message_id, direction, category, kind, job_id, received_at, subject) values
  ('00000000-0000-4000-8000-0000000000e2', 'mo-r4', 'in', 'rejection', 'rejection', '00000000-0000-4000-8000-00000000e104', now() - interval '1 day', 'x');
do $$ begin
  if (select status from public.jobs where id = '00000000-0000-4000-8000-00000000e102') <> 'interview' then raise exception 'FAIL: another application''s rejection touched an interview'; end if;
  if (select status from public.jobs where id = '00000000-0000-4000-8000-00000000e104') <> 'rejected' then raise exception 'FAIL: the other application was not closed'; end if;
end $$;

-- 5. A rejection of the same application, newer than its interview: a rejection after interview.
insert into public.emails (user_id, message_id, direction, category, kind, job_id, received_at, subject) values
  ('00000000-0000-4000-8000-0000000000e2', 'mo-r5', 'in', 'rejection', 'rejection', '00000000-0000-4000-8000-00000000e102', now() - interval '1 day', 'x');
do $$ begin
  if (select status from public.jobs where id = '00000000-0000-4000-8000-00000000e102') <> 'rejected' then raise exception 'FAIL: a rejection after interview was not recorded'; end if;
  if (select count(*) from public.job_events where job_id = '00000000-0000-4000-8000-00000000e102' and kind = 'rejected') <> 1 then raise exception 'FAIL: the rejection after interview has no single event'; end if;
end $$;
-- Read again (an upsert of the same row): nothing more.
update public.emails set category = 'rejection' where message_id = 'mo-r5';
do $$ begin
  if (select count(*) from public.job_events where job_id = '00000000-0000-4000-8000-00000000e102' and kind = 'rejected') <> 1 then raise exception 'FAIL: reading a rejection again wrote a second event'; end if;
end $$;

-- 6. The reconciler: signed out, and without a workspace, refused.

-- cl/sec (20261209100000): the engine calls this as the owner acting for the person (x-act-as), never on the
-- person's own session, which may no longer file mail. An owner for that, where the database has none.
insert into auth.users (id, email) values ('00000000-0000-4000-8000-0000000000ee', 'trusted-owner@example.test') on conflict do nothing;
insert into public.app_owner (user_id) select '00000000-0000-4000-8000-0000000000ee' where not exists (select 1 from public.app_owner);

begin;
set local role anon;
do $$ begin
  begin
    perform public.mail_reconcile('mo-x', 'rejection', null, null);
    raise exception 'FAIL: mail_reconcile ran signed out';
  exception when insufficient_privilege then null;
  end;
end $$;
commit;
begin;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000e3';
set local role authenticated;
do $$ begin
  begin
    perform public.mail_reconcile('mo-x', 'rejection', null, null);
    raise exception 'FAIL: mail_reconcile ran for someone without a workspace';
  exception when insufficient_privilege then null;
  end;
end $$;
commit;

-- Mail on file read as something else: a rejection filed as a receipt (e105),
-- and one filed with no application (e106).
insert into public.emails (user_id, message_id, direction, category, kind, job_id, received_at, subject) values
  ('00000000-0000-4000-8000-0000000000e2', 'mo-m1', 'in', 'confirmation', 'acknowledgement', '00000000-0000-4000-8000-00000000e105', now() - interval '3 days', 'x'),
  ('00000000-0000-4000-8000-0000000000e2', 'mo-m2', 'in', 'other', 'other', null, now() - interval '3 days', 'x'),
  ('00000000-0000-4000-8000-0000000000e2', 'mo-m3', 'in', 'confirmation', 'acknowledgement', null, now() - interval '3 days', 'x'),
  ('00000000-0000-4000-8000-0000000000e4', 'mo-m9', 'in', 'other', 'other', null, now() - interval '3 days', 'x');

begin;
-- cl/sec: as the engine runs it, the owner acting for the person.
select set_config('request.jwt.claim.sub', (select user_id::text from public.app_owner limit 1), true);
select set_config('request.headers', '{"x-act-as":"00000000-0000-4000-8000-0000000000e2"}', true);
set local role authenticated;
do $$
declare r jsonb;
begin
  -- Only rejections and withdrawn jobs.
  begin
    perform public.mail_reconcile('mo-m1', 'interview', null, null);
    raise exception 'FAIL: mail_reconcile filed something other than a rejection';
  exception when invalid_parameter_value then null;
  end;
  r := public.mail_reconcile('mo-m1', 'rejection', null, 'rejectaudit: rejection phrasing; kept: only');
  if r->>'result' <> 'moved' or r->>'from' <> 'applied' or r->>'to' <> 'rejected' then raise exception 'FAIL: a rejection filed as a receipt was not put right: %', r; end if;
  r := public.mail_reconcile('mo-m2', 'position_closed', '00000000-0000-4000-8000-00000000e106', 'rejectaudit: the position was withdrawn; attached: title');
  if r->>'result' <> 'moved' then raise exception 'FAIL: an unattached rejection was not given its application: %', r; end if;
  -- Never moved from one application to another.
  r := public.mail_reconcile('mo-m1', 'rejection', '00000000-0000-4000-8000-00000000e106', null);
  if r->>'result' <> 'held: filed under another application' then raise exception 'FAIL: a filed message was moved to another application: %', r; end if;
  -- Never an offer.
  r := public.mail_reconcile('mo-r2', 'rejection', null, null);
  if r->>'to' <> 'offer' then raise exception 'FAIL: the reconciler overwrote an offer: %', r; end if;
  -- Another person's message is not there.
  r := public.mail_reconcile('mo-m9', 'rejection', '00000000-0000-4000-8000-00000000e105', null);
  if r->>'result' <> 'not found' then raise exception 'FAIL: the reconciler reached another person''s mail: %', r; end if;
  -- With no application to give it: filed as a rejection under none, no status moved.
  r := public.mail_reconcile('mo-m3', 'rejection', null, 'rejectaudit: rejection phrasing; unmatched');
  if r->>'result' <> 'filed: no application' then raise exception 'FAIL: an unplaced rejection was not filed as one: %', r; end if;
  r := public.mail_reconcile('mo-m3', 'rejection', null, null);
  if r->>'result' <> 'unchanged' then raise exception 'FAIL: a second run changed an unplaced rejection: %', r; end if;
  -- A second run changes nothing.
  r := public.mail_reconcile('mo-m1', 'rejection', null, 'rejectaudit: rejection phrasing; kept: only');
  if r->>'result' <> 'unchanged' then raise exception 'FAIL: a second run changed something: %', r; end if;
  r := public.mail_reconcile('mo-m2', 'position_closed', '00000000-0000-4000-8000-00000000e106', null);
  if r->>'result' <> 'unchanged' then raise exception 'FAIL: a second run changed something: %', r; end if;
end $$;
commit;

do $$ begin
  if (select category || '/' || kind from public.emails where message_id = 'mo-m1') <> 'rejection/rejection' then raise exception 'FAIL: the message was not filed as a rejection'; end if;
  if (select kind || '/' || job_id::text from public.emails where message_id = 'mo-m2') <> 'position_closed/00000000-0000-4000-8000-00000000e106' then raise exception 'FAIL: the withdrawn job was not filed with its application'; end if;
  if (select count(*) from public.job_events where job_id = '00000000-0000-4000-8000-00000000e105' and kind = 'rejected' and detail->>'by' = 'rejectaudit' and detail->>'message_id' = 'mo-m1' and detail->>'from' = 'applied') <> 1 then
    raise exception 'FAIL: the move has no event with its provenance';
  end if;
  if (select count(*) from public.job_events where job_id = '00000000-0000-4000-8000-00000000e106' and kind = 'rejected' and detail->>'kind' = 'position_closed') <> 1 then
    raise exception 'FAIL: the withdrawn job''s move has no event with its kind';
  end if;
  if (select status from public.jobs where id = '00000000-0000-4000-8000-00000000e401') <> 'applied' then raise exception 'FAIL: another person''s application changed'; end if;
  if exists (select 1 from public.emails where message_id = 'mo-m9' and category <> 'other') then raise exception 'FAIL: another person''s mail changed'; end if;
  if (select category || '/' || coalesce(job_id::text, 'none') from public.emails where message_id = 'mo-m3') <> 'rejection/none' then raise exception 'FAIL: the unplaced rejection is not filed as one under none'; end if;
end $$;

select 'mail outcomes: all passed' as result;
