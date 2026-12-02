-- Who sent an application, in the day's cap (migration 20261130170000), on the
-- production structure with every migration applied: an application the
-- person made themselves (jobs.apply_mode by_hand) uses none of the engine's
-- sends and is not in "sent today"; the engine's own presses are still held
-- to daily_cap exactly, with by_hand rows present or not; an application
-- found already with the employer, or sent from the extension's by-hand
-- list, counts as it always did; a by_hand posting is never claimed, pressed
-- or put back in the queue; each person's count is their own; nobody not
-- signed in is answered. An exception fails the run.
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000000001', 'owner@example.test'),
  ('00000000-0000-4000-8000-000000000002', 'member@example.test'),
  ('00000000-0000-4000-8000-000000000003', 'third@example.test');
insert into public.app_owner (user_id) values ('00000000-0000-4000-8000-000000000001');
insert into public.members (user_id, email, full_name, status) values
  ('00000000-0000-4000-8000-000000000002', 'member@example.test', 'Member Example', 'approved'),
  ('00000000-0000-4000-8000-000000000003', 'third@example.test', 'Third Example', 'approved');
insert into public.profile (id, user_id, full_name, email, autopilot) values
  (1, '00000000-0000-4000-8000-000000000001', 'Owner Example', 'owner@example.test', true),
  (1, '00000000-0000-4000-8000-000000000002', 'Member Example', 'member@example.test', true),
  (1, '00000000-0000-4000-8000-000000000003', 'Third Example', 'third@example.test', true);
insert into public.search_config (id, user_id, auto_apply_score, daily_cap) values
  (1, '00000000-0000-4000-8000-000000000001', 7, 3),
  (1, '00000000-0000-4000-8000-000000000002', 7, 3),
  (1, '00000000-0000-4000-8000-000000000003', 7, 3);

-- The owner: five applications made by hand today (two from a human check,
-- three from the Apply-yourself list), and a queue of six.
insert into public.jobs (url, title, company, status, help_reason, score, posted_at, found_at, attempts, user_id)
  select 'o/hand' || g, 't', 'Hand Co ' || g, 'needs_help', case when g <= 2 then 'captcha' else 'apply_yourself' end, 8, now() - interval '1 day', now() - interval '20 hours', case when g <= 2 then 1 else 0 end, '00000000-0000-4000-8000-000000000001'
    from generate_series(1, 5) g;
insert into public.jobs (url, title, company, status, score, posted_at, found_at, attempts, user_id)
  select 'o/q' || g, 't', 'Queue Co ' || g, 'queued', 9, now() - interval '2 hours', now() - interval '1 hour', 0, '00000000-0000-4000-8000-000000000001'
    from generate_series(1, 6) g;
-- The member: the same queue and no application of their own (the control).
insert into public.jobs (url, title, company, status, score, posted_at, found_at, attempts, user_id)
  select 'm/q' || g, 't', 'Queue Co ' || g, 'queued', 9, now() - interval '2 hours', now() - interval '1 hour', 0, '00000000-0000-4000-8000-000000000002'
    from generate_series(1, 6) g;
-- The third: one found already with the employer and one from the
-- extension's by-hand list today, both of which still count; and a queue.
insert into public.jobs (url, title, company, status, score, apply_mode, applied_at, submitted_at, attempts, user_id) values
  ('t/found', 't', 'Found Co', 'applied', 9, 'found_applied', now(), null, 1, '00000000-0000-4000-8000-000000000003'),
  ('t/assisted', 't', 'Assisted Co', 'applied', 9, 'assisted', now(), now(), 1, '00000000-0000-4000-8000-000000000003');
insert into public.jobs (url, title, company, status, score, posted_at, found_at, attempts, user_id)
  select 't/q' || g, 't', 'Queue Co ' || g, 'queued', 9, now() - interval '2 hours', now() - interval '1 hour', 0, '00000000-0000-4000-8000-000000000003'
    from generate_series(1, 4) g;

create or replace function pg_temp.as_person(who uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(who::text, ''), true);
  perform set_config('request.headers', '{}', true);
  execute 'set local role authenticated';
end $$;

-- "I applied", as recordHandledMyself writes it (src/lib/journey.server.ts):
-- one update, with the person's own session, whose conditions are the guard.
create or replace function pg_temp.i_applied(who uuid, u text) returns integer language plpgsql as $$
declare n integer;
begin
  perform pg_temp.as_person(who);
  update public.jobs
     set status = 'applied', apply_mode = 'by_hand', applied_at = now(), submitted_at = now(),
         confirm_state = 'pending', help_reason = null, last_error = 'Applied by the person in their own browser.', updated_at = now()
   where url = u and status = 'needs_help' and help_reason in ('captcha', 'login', 'apply_yourself')
     and submitted_at is null and send_hold is null;
  get diagnostics n = row_count;
  execute 'reset role';
  return n;
end $$;

-- One whole application by the engine: claimed, the press asked for and
-- granted, sent. Returns what stopped it ('sent', 'no claim', or the gate's word).
-- cl/sec (20261209100000): the engine is the owner acting for the person (x-act-as), as in production.
create or replace function pg_temp.as_engine(who uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', (select user_id::text from public.app_owner limit 1), true);
  perform set_config('request.headers', json_build_object('x-act-as', who)::text, true);
  execute 'set local role authenticated';
end $$;

create or replace function pg_temp.engine_sends(who uuid) returns text language plpgsql as $$
declare got record; gate text;
begin
  perform pg_temp.as_engine(who);
  select * into got from public.claim_next_job();
  if got.id is null then
    execute 'reset role';
    return 'no claim';
  end if;
  gate := public.begin_submit(got.id, true);
  if gate <> 'go' then
    update public.jobs set status = 'queued', help_reason = null, attempts = greatest(0, attempts - 1) where id = got.id;
    execute 'reset role';
    return gate;
  end if;
  update public.jobs set status = 'applied', applied_at = now(), confirm_state = 'pending', help_reason = null where id = got.id;
  execute 'reset role';
  return 'sent';
end $$;

create or replace function pg_temp.today(who uuid) returns integer language plpgsql as $$
declare n integer;
begin
  perform pg_temp.as_person(who);
  n := public.applications_today();
  execute 'reset role';
  return n;
end $$;

do $$
declare
  o uuid := '00000000-0000-4000-8000-000000000001';
  m uuid := '00000000-0000-4000-8000-000000000002';
  t uuid := '00000000-0000-4000-8000-000000000003';
  g integer;
  said text[];
begin
  -- 1. The person's own, recorded: five of the owner's; none of anyone else's by the member's hand.
  for g in 1..5 loop
    if pg_temp.i_applied(o, 'o/hand' || g) <> 1 then raise exception 'FAIL: the owner''s own application % was not recorded', g; end if;
  end loop;
  if pg_temp.i_applied(m, 'o/hand1') <> 0 then raise exception 'FAIL: one person recorded another''s posting'; end if;
  if pg_temp.i_applied(o, 'o/hand1') <> 0 then raise exception 'FAIL: recorded twice'; end if;
  if pg_temp.i_applied(o, 'o/q1') <> 0 then raise exception 'FAIL: a queued posting was recorded as applied by hand'; end if;
  if (select count(*) from public.jobs where user_id = o and apply_mode = 'by_hand' and status = 'applied' and submitted_at is not null and applied_at::date = current_date) <> 5 then
    raise exception 'FAIL: the five are not on record as the person''s own';
  end if;

  -- 2. They are not "sent today" by ApplyNow, and take none of its cap.
  if pg_temp.today(o) <> 0 then raise exception 'FAIL: applications_today counts the person''s own (%).', pg_temp.today(o); end if;
  said := array[pg_temp.engine_sends(o), pg_temp.engine_sends(o), pg_temp.engine_sends(o)];
  if said <> array['sent', 'sent', 'sent'] then raise exception 'FAIL: with five made by hand the engine was not given its three: %', said; end if;
  if pg_temp.today(o) <> 3 then raise exception 'FAIL: applications_today after three sends: %', pg_temp.today(o); end if;

  -- 3. And the engine's own cap holds exactly: a fourth is neither claimed nor pressed.
  if pg_temp.engine_sends(o) <> 'no claim' then raise exception 'FAIL: a fourth claimed past the cap of three'; end if;
  perform pg_temp.as_person(o);
  update public.jobs set status = 'applying', attempts = 1 where url = 'o/q4';
  if public.begin_submit((select id from public.jobs where url = 'o/q4'), true) <> 'cap' then raise exception 'FAIL: a fourth press was granted past the cap of three'; end if;
  update public.jobs set status = 'queued', attempts = 0 where url = 'o/q4';
  execute 'reset role';
  if (select count(*) from public.jobs where user_id = o and applied_at::date = current_date and apply_mode is distinct from 'by_hand') <> 3 then
    raise exception 'FAIL: the engine sent other than its cap';
  end if;
  if (select count(*) from public.jobs where user_id = o and applied_at::date = current_date) <> 8 then raise exception 'FAIL: eight on record today (five the person''s, three the engine''s)'; end if;

  -- 4. The control, with nothing made by hand: the same three, then the cap. The cap itself has not moved.
  said := array[pg_temp.engine_sends(m), pg_temp.engine_sends(m), pg_temp.engine_sends(m), pg_temp.engine_sends(m)];
  if said <> array['sent', 'sent', 'sent', 'no claim'] then raise exception 'FAIL: the control: %', said; end if;
  if pg_temp.today(m) <> 3 then raise exception 'FAIL: the control''s count'; end if;

  -- 5. Found already with the employer, and sent from the by-hand list of the
  --    extension: counted as they always were. Two on record, one more send, then the cap.
  if pg_temp.today(t) <> 2 then raise exception 'FAIL: found_applied and assisted are counted today: %', pg_temp.today(t); end if;
  said := array[pg_temp.engine_sends(t), pg_temp.engine_sends(t)];
  if said <> array['sent', 'no claim'] then raise exception 'FAIL: found_applied and assisted against the cap: %', said; end if;

  -- 6. A by_hand posting is as held as any pressed one: never back in the
  --    queue by an update, never claimed, never pressed.
  perform pg_temp.as_person(o);
  -- cl/sec (20261209100000): refused outright now, not only left where it was.
  begin
    update public.jobs set status = 'queued', attempts = 0 where url = 'o/hand3';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.jobs set status = 'applying' where url = 'o/hand4';
  exception when insufficient_privilege then null;
  end;
  execute 'reset role';
  if (select count(*) from public.jobs where url in ('o/hand3', 'o/hand4') and status = 'applied' and apply_mode = 'by_hand') <> 2 then
    raise exception 'FAIL: a posting the person applied to was put back in the queue or in hand';
  end if;
  update public.search_config set daily_cap = 300 where user_id = o;
  perform pg_temp.as_person(o);
  if exists (select 1 from public.claim_next_job() c join public.jobs j on j.id = c.id where j.apply_mode = 'by_hand') then raise exception 'FAIL: a by_hand posting was claimed'; end if;
  if public.begin_submit((select id from public.jobs where url = 'o/hand1'), true) <> 'gone' then raise exception 'FAIL: a by_hand posting could be pressed'; end if;
  execute 'reset role';

  -- 7. Each "sent" event says who sent it (20261129150000 copies apply_mode).
  if (select count(*) from public.job_events e join public.jobs j on j.id = e.job_id
       where j.user_id = o and e.kind = 'sent' and e.detail ->> 'apply_mode' = 'by_hand') <> 5 then
    raise exception 'FAIL: the person''s own five do not say so in their "sent" events';
  end if;
  if exists (select 1 from public.job_events e join public.jobs j on j.id = e.job_id
              where j.user_id = o and e.kind = 'sent' and j.apply_mode is null and e.detail ? 'apply_mode') then
    raise exception 'FAIL: an engine send carries an apply_mode in its event';
  end if;
end $$;

-- 8. Nobody not signed in is answered, and none of the three runs as its owner.
do $$
declare f text;
begin
  perform set_config('request.jwt.claim.sub', '', true);
  if exists (select 1 from public.claim_next_job()) then raise exception 'FAIL: a claim without a person'; end if;
  if public.begin_submit(gen_random_uuid(), true) <> 'gone' then raise exception 'FAIL: a press without a person'; end if;
  foreach f in array array['applications_today()', 'claim_next_job()', 'begin_submit(uuid, boolean)'] loop
    if has_function_privilege('anon', 'public.' || f, 'execute') then raise exception 'FAIL: anon may run %', f; end if;
    if not has_function_privilege('authenticated', 'public.' || f, 'execute') then raise exception 'FAIL: a signed-in person may not run %', f; end if;
    if (select prosecdef from pg_proc where oid = ('public.' || f)::regprocedure) then raise exception 'FAIL: % is a definer', f; end if;
    if (select proconfig from pg_proc where oid = ('public.' || f)::regprocedure) is distinct from array['search_path=""'] then raise exception 'FAIL: % has no fixed empty search path', f; end if;
  end loop;
end $$;

select 'sent by: all checks passed' as result;
