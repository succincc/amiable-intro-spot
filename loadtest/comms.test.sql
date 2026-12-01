-- The communication tables (migrations 20261130220000, 221000, 222000) on
-- made-up rows, on the production structure with every migration applied:
-- each person reads and changes only their own notices, settings,
-- preferences and booking requests; a third reminder is refused; notices
-- are not live as shipped; a booking request is refused unless both of the
-- person's switches are on, takes only an acceptable time while it is fresh,
-- records one press and is never tried again; the agent is still refused
-- for an assessment without both permissions, and for the kinds that are
-- the person's own whatever is said; an emptied workspace takes all of it.
-- An exception fails the run.
--
--   psql -d <db> -v ON_ERROR_STOP=1 -f loadtest/comms.test.sql

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000000c1', 'owner-cm@example.test'),
  ('00000000-0000-4000-8000-0000000000c2', 'member-cm@example.test'),
  ('00000000-0000-4000-8000-0000000000c3', 'pending-cm@example.test'),
  ('00000000-0000-4000-8000-0000000000c4', 'other-cm@example.test')
on conflict do nothing;
insert into public.members (user_id, email, full_name, status) values
  ('00000000-0000-4000-8000-0000000000c2', 'member-cm@example.test', 'Member Example', 'approved'),
  ('00000000-0000-4000-8000-0000000000c3', 'pending-cm@example.test', 'Pending Example', 'pending'),
  ('00000000-0000-4000-8000-0000000000c4', 'other-cm@example.test', 'Other Example', 'approved')
on conflict do nothing;
insert into public.profile (id, user_id, full_name) values
  (1, '00000000-0000-4000-8000-0000000000c2', 'Member Example'),
  (1, '00000000-0000-4000-8000-0000000000c4', 'Other Example')
on conflict do nothing;

-- 1. Notices are live as shipped since 20261201150000 (the gate passed on
-- every recorded row, 30 Nov 2026), and nobody signed out can ask.
do $$ begin
  if public.urgent_notices_live() is not true then raise exception 'FAIL: notices are not live with every migration applied'; end if;
end $$;
begin;
set local role anon;
do $$ begin
  begin
    perform public.urgent_notices_live();
    raise exception 'FAIL: the switch was readable without signing in';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from public.urgent_notices;
    raise exception 'FAIL: notices were readable without signing in';
  exception when insufficient_privilege then null;
  end;
end $$;
commit;

-- 2. A person records a notice: it is theirs, once a message, open, unsent.
begin;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000c2';
set local role authenticated;
insert into public.urgent_notices (message_id, kind, asked, action, link, received_at)
  values ('cm-m1', 'scheduling_link', 'asks you to pick an interview time', 'Open the link and pick a time', 'https://booking.example.test/x', now() - interval '1 hour');
insert into public.notice_prefs (reminders) values (1);
insert into public.scheduling_prefs (earliest_min, latest_min) values (600, 960);
do $$ begin
  if public.urgent_notices_live() is null then raise exception 'FAIL: a signed-in person could not ask whether notices are live'; end if;
  begin
    insert into public.urgent_notices (message_id, kind, received_at) values ('cm-m1', 'deadline', now());
    raise exception 'FAIL: one message was recorded twice';
  exception when unique_violation then null;
  end;
end $$;
commit;
do $$ begin
  if (select count(*) from public.urgent_notices where user_id = '00000000-0000-4000-8000-0000000000c2' and state = 'open' and mode = 'recorded' and email_state = 'none' and reminders = 0 and noticed_at is null) <> 1 then
    raise exception 'FAIL: the notice was not the person''s own, open and unsent';
  end if;
  if (select book_from_links from public.scheduling_prefs where user_id = '00000000-0000-4000-8000-0000000000c2') then raise exception 'FAIL: booking from links came on by itself'; end if;
end $$;

-- 3. Never a third reminder; never a reminder before a first notice; an ended notice says when; only https links.
do $$ begin
  begin
    update public.urgent_notices set reminders = 1 where message_id = 'cm-m1';
    raise exception 'FAIL: a reminder was counted before any first notice';
  exception when check_violation then null;
  end;
  update public.urgent_notices set noticed_at = now(), noticed_by = 'email', email_state = 'sent', mode = 'live' where message_id = 'cm-m1';
  update public.urgent_notices set reminders = 2, last_reminded_at = now() where message_id = 'cm-m1';
  begin
    update public.urgent_notices set reminders = 3 where message_id = 'cm-m1';
    raise exception 'FAIL: a third reminder was counted';
  exception when check_violation then null;
  end;
  begin
    update public.urgent_notices set state = 'acted' where message_id = 'cm-m1';
    raise exception 'FAIL: a notice ended without saying when';
  exception when check_violation then null;
  end;
  begin
    insert into public.urgent_notices (user_id, message_id, kind, link, received_at) values ('00000000-0000-4000-8000-0000000000c2', 'cm-bad', 'deadline', 'javascript:alert(1)', now());
    raise exception 'FAIL: a link that is not https was kept';
  exception when check_violation then null;
  end;
  begin
    insert into public.notice_prefs (user_id, reminders) values ('00000000-0000-4000-8000-0000000000c4', 3);
    raise exception 'FAIL: three reminders could be asked for';
  exception when check_violation then null;
  end;
  begin
    insert into public.scheduling_prefs (user_id, earliest_min, latest_min) values ('00000000-0000-4000-8000-0000000000c4', 600, 620);
    raise exception 'FAIL: a window shorter than an hour was saved';
  exception when check_violation then null;
  end;
  begin
    insert into public.scheduling_prefs (user_id, days) values ('00000000-0000-4000-8000-0000000000c4', array['mon', 'funday']);
    raise exception 'FAIL: a day that is not a day was saved';
  exception when check_violation then null;
  end;
end $$;

-- 4. Another person sees none of it and changes none of it; one not approved sees nothing.
insert into public.urgent_notices (user_id, message_id, kind, received_at) values ('00000000-0000-4000-8000-0000000000c4', 'cm-other', 'deadline', now());
begin;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000c2';
set local role authenticated;
do $$ begin
  if (select count(*) from public.urgent_notices) <> 1 then raise exception 'FAIL: a person saw another''s notices'; end if;
  update public.urgent_notices set state = 'dismissed', acted_at = now() where message_id = 'cm-other';
  delete from public.urgent_notices where message_id = 'cm-other';
  if (select count(*) from public.notice_prefs) <> 1 or (select count(*) from public.scheduling_prefs) <> 1 then raise exception 'FAIL: a person saw another''s settings'; end if;
end $$;
commit;
do $$ begin
  if (select state from public.urgent_notices where message_id = 'cm-other') <> 'open' then raise exception 'FAIL: a person changed another''s notice'; end if;
end $$;
begin;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000c3';
set local role authenticated;
do $$ begin
  if (select count(*) from public.urgent_notices) <> 0 or (select count(*) from public.scheduling_prefs) <> 0 or (select count(*) from public.booking_requests) <> 0 then raise exception 'FAIL: a person not approved saw rows'; end if;
  begin
    insert into public.notice_prefs (reminders) values (0);
    raise exception 'FAIL: a person not approved saved settings';
  exception when insufficient_privilege then null;
  end;
end $$;
commit;

-- 5. A booking request is refused unless BOTH of the person's switches are on.
begin;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000c2';
set local role authenticated;
do $$ begin
  begin
    insert into public.booking_requests (message_id, link, provider) values ('cm-m1', 'https://booking.example.test/x', 'synthetic');
    raise exception 'FAIL: a booking was asked for with both switches off';
  exception when sqlstate 'BK001' then null;
  end;
  update public.scheduling_prefs set book_from_links = true where true;
  begin
    insert into public.booking_requests (message_id, link, provider) values ('cm-m1', 'https://booking.example.test/x', 'synthetic');
    raise exception 'FAIL: a booking was asked for with "arrange interview times" off';
  exception when sqlstate 'BK001' then null;
  end;
  insert into public.reply_switches (scheduling) values (true) on conflict (user_id) do update set scheduling = true;
  update public.scheduling_prefs set book_from_links = false where true;
  begin
    insert into public.booking_requests (message_id, link, provider) values ('cm-m1', 'https://booking.example.test/x', 'synthetic');
    raise exception 'FAIL: a booking was asked for with "book from links" off';
  exception when sqlstate 'BK001' then null;
  end;
  update public.scheduling_prefs set book_from_links = true where true;
  begin
    insert into public.booking_requests (message_id, link, provider, state, pressed_at) values ('cm-m1', 'https://booking.example.test/x', 'synthetic', 'booked', now());
    raise exception 'FAIL: a booking began already pressed';
  exception when sqlstate 'BK001' then null;
           when check_violation then null;
  end;
  -- Both on: asked for, with two acceptable times, good for two hours.
  insert into public.booking_requests (message_id, link, provider, acceptable, valid_until)
    values ('cm-m1', 'https://booking.example.test/x', 'synthetic',
            jsonb_build_array(extract(epoch from timestamptz '2026-12-03 19:00+00')::bigint, extract(epoch from timestamptz '2026-12-03 19:30+00')::bigint),
            now() + interval '2 hours');
end $$;
commit;

-- 6. Only an acceptable time, only while fresh, only with the switches still on.
begin;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000c2';
set local role authenticated;
do $$ begin
  begin
    update public.booking_requests set state = 'holding', slot_start = timestamptz '2026-12-03 16:00+00', slot_end = timestamptz '2026-12-03 16:30+00' where message_id = 'cm-m1';
    raise exception 'FAIL: a time that is not acceptable was held';
  exception when sqlstate 'BK001' then null;
  end;
  begin
    update public.booking_requests set state = 'confirming', pressed_at = now(), slot_start = timestamptz '2026-12-03 16:00+00', slot_end = timestamptz '2026-12-03 16:30+00' where message_id = 'cm-m1';
    raise exception 'FAIL: a time that is not acceptable was pressed';
  exception when sqlstate 'BK001' then null;
  end;
  update public.booking_requests set valid_until = now() - interval '1 minute' where message_id = 'cm-m1';
  begin
    update public.booking_requests set state = 'holding', slot_start = timestamptz '2026-12-03 19:00+00', slot_end = timestamptz '2026-12-03 19:30+00' where message_id = 'cm-m1';
    raise exception 'FAIL: a time was held from a stale list';
  exception when sqlstate 'BK001' then null;
  end;
  update public.booking_requests set valid_until = now() + interval '2 hours' where message_id = 'cm-m1';
  update public.scheduling_prefs set book_from_links = false where true;
  begin
    update public.booking_requests set state = 'holding', slot_start = timestamptz '2026-12-03 19:00+00', slot_end = timestamptz '2026-12-03 19:30+00' where message_id = 'cm-m1';
    raise exception 'FAIL: a time was held after the person switched booking off';
  exception when sqlstate 'BK001' then null;
  end;
  update public.scheduling_prefs set book_from_links = true where true;
  update public.booking_requests set state = 'holding', slot_start = timestamptz '2026-12-03 19:00+00', slot_end = timestamptz '2026-12-03 19:30+00' where message_id = 'cm-m1';
  begin
    update public.booking_requests set state = 'booked' where message_id = 'cm-m1';
    raise exception 'FAIL: booked without the press on record';
  -- Refused by the step rule (BK001, 20261208120000) before the table's check is reached; either refusal is the one wanted.
  exception when check_violation or sqlstate 'BK001' then null;
  end;
  -- 7. The one press, recorded once; never tried again, whatever happens next.
  update public.booking_requests set state = 'confirming', pressed_at = now() where message_id = 'cm-m1';
  begin
    update public.booking_requests set state = 'requested' where message_id = 'cm-m1';
    raise exception 'FAIL: a pressed booking went back to be tried again';
  exception when sqlstate 'BK001' then null;
  end;
  begin
    update public.booking_requests set state = 'holding' where message_id = 'cm-m1';
    raise exception 'FAIL: a pressed booking went back to holding';
  exception when sqlstate 'BK001' then null;
  end;
  begin
    update public.booking_requests set pressed_at = now() + interval '1 minute' where message_id = 'cm-m1';
    raise exception 'FAIL: the press was recorded a second time';
  exception when sqlstate 'BK001' then null;
  end;
  begin
    update public.booking_requests set slot_start = timestamptz '2026-12-03 19:30+00', slot_end = timestamptz '2026-12-03 20:00+00' where message_id = 'cm-m1';
    raise exception 'FAIL: the time of a pressed booking changed';
  exception when sqlstate 'BK001' then null;
  end;
  update public.booking_requests set state = 'uncertain', stop_reason = 'the page did not say it was booked' where message_id = 'cm-m1';
  begin
    update public.booking_requests set state = 'booked' where message_id = 'cm-m1';
    raise exception 'FAIL: an uncertain booking was changed after it ended';
  exception when sqlstate 'BK001' then null;
  end;
  -- What it was told to the person may still be noted on it.
  update public.booking_requests set evidence = '{"told_at": "2026-12-01T15:00:00Z"}'::jsonb where message_id = 'cm-m1';
end $$;
commit;

-- 8. Assessments: the agent is still refused without both permissions, and for the kinds that are the person's own.
do $$
declare a uuid;
begin
  insert into public.assessments (user_id, message_id, kind) values ('00000000-0000-4000-8000-0000000000c2', 'cm-a1', 'unknown') returning id into a;
  begin
    update public.assessments set executor = 'agent' where id = a;
    raise exception 'FAIL: the agent was set without both permissions';
  exception when check_violation then null;
  end;
  update public.assessments set ai_stance = 'permitted', delegation = 'permitted', test_kind = 'background_check' where id = a;
  begin
    update public.assessments set executor = 'agent' where id = a;
    raise exception 'FAIL: the agent was set for a background check';
  exception when check_violation then null;
  end;
  update public.assessments set test_kind = 'reference_check' where id = a;
  begin
    update public.assessments set executor = 'agent' where id = a;
    raise exception 'FAIL: the agent was set for a reference check';
  exception when check_violation then null;
  end;
  begin
    update public.assessments set executor = 'form_engine' where id = a;
    raise exception 'FAIL: the form engine was set for something that is not a factual questionnaire';
  exception when check_violation then null;
  end;
  begin
    update public.assessments set nudges = 3 where id = a;
    raise exception 'FAIL: a third note about an open assessment was counted';
  exception when check_violation then null;
  end;
  begin
    update public.assessments set closed_reason = 'because' where id = a;
    raise exception 'FAIL: a reason that is not one of the reasons was kept';
  exception when check_violation then null;
  end;
  update public.assessments set status = 'completed', completed_at = now(), completed_by = 'person', nudges = 2, final_reminded_at = now(), due_from = 'stated', closed_reason = null where id = a;
end $$;

-- 9. An emptied workspace takes its notices, settings, preferences and booking requests with it; nobody else's.
delete from public.profile where user_id = '00000000-0000-4000-8000-0000000000c2';
do $$ begin
  if exists (select 1 from public.urgent_notices where user_id = '00000000-0000-4000-8000-0000000000c2')
    or exists (select 1 from public.notice_prefs where user_id = '00000000-0000-4000-8000-0000000000c2')
    or exists (select 1 from public.scheduling_prefs where user_id = '00000000-0000-4000-8000-0000000000c2')
    or exists (select 1 from public.booking_requests where user_id = '00000000-0000-4000-8000-0000000000c2') then
    raise exception 'FAIL: communication rows outlived the workspace';
  end if;
  if not exists (select 1 from public.urgent_notices where user_id = '00000000-0000-4000-8000-0000000000c4') then raise exception 'FAIL: another person''s notice went with it'; end if;
end $$;

-- 10. No function here runs with its owner's rights, and none can be called by somebody signed out.
do $$ begin
  if exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in ('comms_touch', 'comms_notices_profile_gone', 'comms_scheduling_profile_gone', 'booking_requests_guard', 'urgent_notices_live')
      and (p.prosecdef or not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%'))
  ) then raise exception 'FAIL: a communication function runs with its owner''s rights, or without a fixed search path'; end if;
  if has_function_privilege('anon', 'public.urgent_notices_live()', 'execute') then raise exception 'FAIL: anon may call the switch'; end if;
end $$;

select 'communication tables: all checks passed' as result;
