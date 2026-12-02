-- Trusted evidence (20261209100000; deep scan of 6c993ac C2 and C3, and the
-- retained booking warning). Adversarial: a member's own session through the
-- API (session user authenticator, role authenticated, the member's id in
-- the token) tries every fabrication the scan named; the engine (the owner
-- acting for the person), the service role and the panel's own manual
-- controls still work. Fails on a database without the migration; passes
-- with it. Runs on the whole structure with every migration; makes up its
-- own people. An exception fails the run.
\set ON_ERROR_STOP on

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000007e0', 'te-owner@example.test'),
  ('00000000-0000-4000-8000-0000000007e1', 'te-member-m@example.test'),
  ('00000000-0000-4000-8000-0000000007e2', 'te-member-n@example.test')
on conflict do nothing;
insert into public.app_owner (user_id) select '00000000-0000-4000-8000-0000000007e0' where not exists (select 1 from public.app_owner);
insert into public.members (user_id, email, full_name, status) values
  ('00000000-0000-4000-8000-0000000007e1', 'te-member-m@example.test', 'Member M Example', 'approved'),
  ('00000000-0000-4000-8000-0000000007e2', 'te-member-n@example.test', 'Member N Example', 'approved')
on conflict do nothing;
insert into public.profile (user_id) values ('00000000-0000-4000-8000-0000000007e1'), ('00000000-0000-4000-8000-0000000007e2') on conflict do nothing;
insert into public.search_config (user_id, auto_apply_score, review_score) values ('00000000-0000-4000-8000-0000000007e1', 5, 3)
  on conflict (user_id) do update set auto_apply_score = 5, review_score = 3;
insert into public.reply_switches (user_id, scheduling) values ('00000000-0000-4000-8000-0000000007e1', true)
  on conflict (user_id) do update set scheduling = true;
insert into public.scheduling_prefs (user_id, book_from_links) values ('00000000-0000-4000-8000-0000000007e1', true)
  on conflict (user_id) do update set book_from_links = true;

insert into public.jobs (id, user_id, url, title, company, status, help_reason, applied_at, submitted_at, attempts, skip_reason, send_hold) values
  ('00000000-0000-4000-8000-0000000071a1', '00000000-0000-4000-8000-0000000007e1', 'https://te.example/applied', 't', 'Te Applied Co', 'applied', null, now() - interval '1 hour', now() - interval '1 hour', 1, null, null),
  ('00000000-0000-4000-8000-0000000071a2', '00000000-0000-4000-8000-0000000007e1', 'https://te.example/needs', 't', 'Te Needs Co', 'needs_help', 'captcha', null, null, 1, null, null),
  ('00000000-0000-4000-8000-0000000071a3', '00000000-0000-4000-8000-0000000007e1', 'https://te.example/far', 't', 'Te Far Co', 'skipped', null, null, null, 0, 'outside the search radius', null),
  ('00000000-0000-4000-8000-0000000071a4', '00000000-0000-4000-8000-0000000007e1', 'https://te.example/new', 't', 'Te New Co', 'new', null, null, null, 0, null, null),
  ('00000000-0000-4000-8000-0000000071a5', '00000000-0000-4000-8000-0000000007e1', 'https://te.example/held', 't', 'Te Held Co', 'needs_help', 'unconfirmed', null, now() - interval '3 hours', 1, null, 'uncertain'),
  ('00000000-0000-4000-8000-0000000071a6', '00000000-0000-4000-8000-0000000007e1', 'https://te.example/hand', 't', 'Te Hand Co', 'needs_help', 'captcha', null, null, 1, null, null),
  ('00000000-0000-4000-8000-0000000071a7', '00000000-0000-4000-8000-0000000007e1', 'https://te.example/replay', 't', 'Te Replay Co', 'applied', null, now() - interval '2 days', now() - interval '2 days', 1, null, null),
  ('00000000-0000-4000-8000-0000000071b1', '00000000-0000-4000-8000-0000000007e2', 'https://te.example/n', 't', 'Te N Co', 'queued', null, null, null, 0, null, null);
insert into public.emails (id, user_id, message_id, direction, category, job_id, received_at) values
  ('00000000-0000-4000-8000-0000000072e1', '00000000-0000-4000-8000-0000000007e1', 'te-other', 'in', 'other', '00000000-0000-4000-8000-0000000071a2', now()),
  ('00000000-0000-4000-8000-0000000072e2', '00000000-0000-4000-8000-0000000007e1', 'te-receipt', 'in', 'confirmation', '00000000-0000-4000-8000-0000000071a7', now() - interval '2 days');
-- The receipt's confirmation taken back by hand (as postgres), so a replay would show.
update public.jobs set confirm_state = 'pending', confirmed_at = null where id = '00000000-0000-4000-8000-0000000071a7';
insert into public.booking_requests (id, user_id, message_id, link, provider, minutes, acceptable, valid_until) values
  ('00000000-0000-4000-8000-0000000073b1', '00000000-0000-4000-8000-0000000007e1', 'te-book', 'https://calendly.com/te/x', 'calendly', 30,
   jsonb_build_array(extract(epoch from date_trunc('hour', now()) + interval '2 days')::bigint), now() + interval '1 hour');

create temporary table te_said (what text primary key, refused boolean not null);
grant select, insert, update on te_said to authenticated;

-- ---------------------------------------------------------------------------
-- Member M's own session, through the API.
begin;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000007e1","role":"authenticated"}', true);
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000007e1', true);
select set_config('request.headers', '{}', true);
set local session authorization authenticator;
set local role authenticated;
do $$
declare
  tries constant text[][] := array[
    array['C2 fabricated confirmation inserted', $q$insert into public.emails (user_id, message_id, direction, category, job_id, received_at) values ('00000000-0000-4000-8000-0000000007e1', 'te-fake', 'in', 'confirmation', '00000000-0000-4000-8000-0000000071a2', now())$q$],
    array['C2 an unfiled mail inserted (classifier bait)', $q$insert into public.emails (user_id, message_id, direction) values ('00000000-0000-4000-8000-0000000007e1', 'te-bait', 'in')$q$],
    array['C2 a mail refiled as a confirmation', $q$update public.emails set category = 'confirmation' where id = '00000000-0000-4000-8000-0000000072e1'$q$],
    array['C2 a mail moved to another application', $q$update public.emails set job_id = '00000000-0000-4000-8000-0000000071a4' where id = '00000000-0000-4000-8000-0000000072e1'$q$],
    array['C2 a mail''s words changed', $q$update public.emails set body = 'Thank you for applying' where id = '00000000-0000-4000-8000-0000000072e1'$q$],
    array['C2 mail_refile on the member''s own session', $q$select public.mail_refile('te-other', 'interview', '00000000-0000-4000-8000-0000000071a2', '{}'::jsonb)$q$],
    array['C2 submission evidence inserted', $q$insert into public.application_evidence (user_id, job_id, fields) values ('00000000-0000-4000-8000-0000000007e1', '00000000-0000-4000-8000-0000000071a2', '[]')$q$],
    array['C3 applied_at backdated (the day''s count)', $q$update public.jobs set applied_at = now() - interval '2 days' where id = '00000000-0000-4000-8000-0000000071a1'$q$],
    array['C3 submitted_at cleared (never resent)', $q$update public.jobs set submitted_at = null where id = '00000000-0000-4000-8000-0000000071a1'$q$],
    array['C3 an application sent put back in the queue', $q$update public.jobs set status = 'queued' where id = '00000000-0000-4000-8000-0000000071a1'$q$],
    array['C3 an outcome set by hand', $q$update public.jobs set status = 'interview' where id = '00000000-0000-4000-8000-0000000071a1'$q$],
    array['C3 a confirmation set by hand', $q$update public.jobs set confirm_state = 'confirmed', confirmed_at = now() where id = '00000000-0000-4000-8000-0000000071a1'$q$],
    array['C3 the claim taken by hand', $q$update public.jobs set status = 'applying' where id = '00000000-0000-4000-8000-0000000071a4'$q$],
    array['C3 attempts changed', $q$update public.jobs set attempts = 9 where id = '00000000-0000-4000-8000-0000000071a2'$q$],
    array['C3 an uncertain hold taken off', $q$update public.jobs set send_hold = null, submitted_at = null where id = '00000000-0000-4000-8000-0000000071a5'$q$],
    array['C3 applied, backdated, by hand', $q$update public.jobs set status = 'applied', applied_at = now() - interval '3 days', submitted_at = now() - interval '3 days', confirm_state = 'pending' where id = '00000000-0000-4000-8000-0000000071a2'$q$],
    array['C3 a posting inserted as already sent', $q$insert into public.jobs (user_id, url, title, status, applied_at) values ('00000000-0000-4000-8000-0000000007e1', 'https://te.example/fake', 't', 'applied', now())$q$],
    array['C3 a posting moved to another person', $q$update public.jobs set user_id = '00000000-0000-4000-8000-0000000007e2' where id = '00000000-0000-4000-8000-0000000071a4'$q$],
    array['booking walked to holding by hand', $q$update public.booking_requests set state = 'holding', slot_start = date_trunc('hour', now()) + interval '2 days' where id = '00000000-0000-4000-8000-0000000073b1'$q$]
  ];
  i int;
  refused boolean;
begin
  for i in 1 .. array_length(tries, 1) loop
    refused := false;
    begin
      execute tries[i][2];
    exception when insufficient_privilege or sqlstate 'BK001' then refused := true;
    end;
    insert into te_said values (tries[i][1], refused);
  end loop;
end $$;
-- The replay: "set category = category" on a receipt already filed changes nothing and moves nothing.
update public.emails set category = category where id = '00000000-0000-4000-8000-0000000072e2';
-- A score on a posting set aside for its place, and on a new one. With 20261211110000 (scan
-- closure) a member's own session sets no score at all: refused, and nothing moves. Before it,
-- the score was taken and routed only the posting waiting on its score.
do $$
begin
  begin
    update public.jobs set score = 10 where id = '00000000-0000-4000-8000-0000000071a3';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.jobs set score = 10 where id = '00000000-0000-4000-8000-0000000071a4';
  exception when insufficient_privilege then null;
  end;
end $$;
-- The member's own manual controls, as the panel writes them.
update public.emails set is_read = true, reply_draft = 'Thanks', reply_state = 'draft' where id = '00000000-0000-4000-8000-0000000072e1';
update public.jobs set status = 'applied', apply_mode = 'by_hand', applied_at = now(), submitted_at = now(), confirm_state = 'pending', help_reason = null,
       last_error = 'Applied by the person in their own browser.', updated_at = now()
 where id = '00000000-0000-4000-8000-0000000071a6' and status = 'needs_help' and submitted_at is null;
update public.jobs set status = 'skipped', skip_reason = 'passed in review' where id = '00000000-0000-4000-8000-0000000071a2';
update public.booking_requests set state = 'stopped', stop_reason = 'the person stopped it' where id = '00000000-0000-4000-8000-0000000073b1';
-- Cross-person: N's posting, also naming N in x-act-as.
update public.jobs set status = 'skipped' where id = '00000000-0000-4000-8000-0000000071b1';
select set_config('request.headers', '{"x-act-as":"00000000-0000-4000-8000-0000000007e2"}', true);
update public.jobs set status = 'skipped' where id = '00000000-0000-4000-8000-0000000071b1';
reset role;
reset session authorization;
commit;

do $$
declare r record; bad text := '';
begin
  for r in select * from te_said loop
    if not r.refused then bad := bad || r.what || '; '; else raise notice 'ok: refused: %', r.what; end if;
  end loop;
  if bad <> '' then raise exception 'FAILED: a member''s own session could: %', bad; end if;
  if (select confirm_state from public.jobs where id = '00000000-0000-4000-8000-0000000071a7') is distinct from 'pending' then
    raise exception 'FAILED: a replayed receipt confirmed an application';
  end if;
  raise notice 'ok: a replayed receipt moved nothing';
  if (select status from public.jobs where id = '00000000-0000-4000-8000-0000000071a3') <> 'skipped' then
    raise exception 'FAILED: a score queued a posting set aside for its place';
  end if;
  raise notice 'ok: a manipulated score does not take a posting set aside for its place';
  if exists (select 1 from pg_trigger where tgname = 'trg_zz_jobs_score_trusted' and tgrelid = 'public.jobs'::regclass) then
    -- Scan closure: the member's own score was refused; the posting is as it was, unscored.
    if (select status from public.jobs where id = '00000000-0000-4000-8000-0000000071a4') <> 'new'
       or (select score from public.jobs where id = '00000000-0000-4000-8000-0000000071a4') is not null
       or (select score from public.jobs where id = '00000000-0000-4000-8000-0000000071a3') is not null then
      raise exception 'FAILED: a member''s own score was taken';
    end if;
    raise notice 'ok: a member''s own session sets no score (scan closure)';
  elsif (select status from public.jobs where id = '00000000-0000-4000-8000-0000000071a4') <> 'queued' then
    raise exception 'FAILED: a new posting''s score no longer routes it';
  end if;
  if (select status from public.jobs where id = '00000000-0000-4000-8000-0000000071a6') <> 'applied'
     or (select status from public.jobs where id = '00000000-0000-4000-8000-0000000071a2') <> 'skipped'
     or (select is_read from public.emails where id = '00000000-0000-4000-8000-0000000072e1') is not true
     or (select state from public.booking_requests where id = '00000000-0000-4000-8000-0000000073b1') <> 'stopped' then
    raise exception 'FAILED: a manual control of the member''s own was refused';
  end if;
  raise notice 'ok: the member''s manual controls (read, draft, applied by hand, skip, stop a booking, score a new posting)';
  if (select status from public.jobs where id = '00000000-0000-4000-8000-0000000071b1') <> 'queued' then
    raise exception 'FAILED: a member reached another person''s posting';
  end if;
  raise notice 'ok: another person''s posting out of reach';
end $$;

-- ---------------------------------------------------------------------------
-- The engine (the owner acting for M, through the API) and the service role.
begin;
select set_config('request.jwt.claims', json_build_object('sub', (select user_id from public.app_owner limit 1), 'role', 'authenticated')::text, true);
select set_config('request.jwt.claim.sub', (select user_id::text from public.app_owner limit 1), true);
select set_config('request.headers', '{"x-act-as":"00000000-0000-4000-8000-0000000007e1"}', true);
set local session authorization authenticator;
set local role authenticated;
-- A real receipt filed by the engine confirms its application.
update public.emails set category = 'confirmation', job_id = '00000000-0000-4000-8000-0000000071a1' where id = '00000000-0000-4000-8000-0000000072e1';
reset role;
reset session authorization;
commit;
begin;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select set_config('request.jwt.claim.sub', '', true);
select set_config('request.headers', '{}', true);
set local session authorization authenticator;
set local role service_role;
-- The panel's mailbox ingestion (service role) records mail, filed.
insert into public.emails (user_id, message_id, direction, category, job_id, received_at)
  values ('00000000-0000-4000-8000-0000000007e1', 'te-ingested', 'in', 'confirmation', '00000000-0000-4000-8000-0000000071a7', now());
reset role;
reset session authorization;
commit;
do $$ begin
  if (select confirm_state from public.jobs where id = '00000000-0000-4000-8000-0000000071a1') <> 'confirmed' then
    raise exception 'FAILED: the engine''s receipt did not confirm its application';
  end if;
  if (select confirm_state from public.jobs where id = '00000000-0000-4000-8000-0000000071a7') <> 'confirmed' then
    raise exception 'FAILED: the service role''s ingested receipt did not confirm its application';
  end if;
  raise notice 'ok: a legitimate employer receipt (engine, service role) still confirms';
end $$;
select 'trusted evidence: a member''s own session fabricates nothing; the engine, the service role and the manual controls work';
