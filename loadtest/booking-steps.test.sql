-- booking_requests moves one step at a time (deep scan lov_finding_77fdff5770e402a1).
-- The exploit (requested -> booked by the person's own write) is refused; every step
-- booklink.mjs takes still works. Runs as the guard runs: whoever writes the row.
begin;
do $$
declare
  u uuid := gen_random_uuid();
  r uuid;
  t timestamptz := date_trunc('hour', now()) + interval '2 days';
  acc jsonb;
  refused boolean;
begin
  insert into auth.users (id, email) values (u, 'steps-' || u || '@example.test');
  insert into public.profile (user_id) values (u) on conflict do nothing;
  insert into public.reply_switches (user_id, scheduling) values (u, true)
    on conflict (user_id) do update set scheduling = true;
  insert into public.scheduling_prefs (user_id, book_from_links) values (u, true)
    on conflict (user_id) do update set book_from_links = true;
  acc := jsonb_build_array(extract(epoch from t)::bigint);

  insert into public.booking_requests (user_id, message_id, link, provider, minutes, acceptable, valid_until)
    values (u, 'm1', 'https://calendly.com/x/y', 'calendly', 30, acc, now() + interval '1 hour') returning id into r;

  -- the exploit: straight to booked with a time and a press
  refused := false;
  begin
    update public.booking_requests set state = 'booked', slot_start = t, pressed_at = now() where id = r;
  exception when sqlstate 'BK001' then refused := true;
  end;
  if not refused then raise exception 'FAIL: requested -> booked was allowed'; end if;

  -- requested -> confirming (skipping the hold) is refused too
  refused := false;
  begin
    update public.booking_requests set state = 'confirming', slot_start = t, pressed_at = now() where id = r;
  exception when sqlstate 'BK001' then refused := true;
  end;
  if not refused then raise exception 'FAIL: requested -> confirming was allowed'; end if;

  -- the engine's own path still works, step by step
  update public.booking_requests set state = 'holding', slot_start = t where id = r and state = 'requested';
  update public.booking_requests set state = 'confirming', pressed_at = now() where id = r and state = 'holding';
  update public.booking_requests set state = 'booked', evidence = '{"seen":"confirmation page"}' where id = r and state = 'confirming';
  if (select state from public.booking_requests where id = r) <> 'booked' then raise exception 'FAIL: the legitimate path did not reach booked'; end if;

  -- a second request: stopped before the press, and uncertain after it
  insert into public.booking_requests (user_id, message_id, link, provider, minutes, acceptable, valid_until)
    values (u, 'm2', 'https://calendly.com/x/z', 'calendly', 30, acc, now() + interval '1 hour') returning id into r;
  update public.booking_requests set state = 'stopped', stop_reason = 'x' where id = r and state = 'requested';
  insert into public.booking_requests (user_id, message_id, link, provider, minutes, acceptable, valid_until)
    values (u, 'm3', 'https://calendly.com/x/w', 'calendly', 30, acc, now() + interval '1 hour') returning id into r;
  update public.booking_requests set state = 'holding', slot_start = t where id = r;
  update public.booking_requests set state = 'confirming', pressed_at = now() where id = r;
  update public.booking_requests set state = 'uncertain', stop_reason = 'no confirmation seen' where id = r;
  -- updates that keep the state (told_at, times) still work
  update public.booking_requests set evidence = '{"told_at":"x"}' where id = r;
  raise notice 'booking steps: requested->booked refused, requested->confirming refused, the engine''s path and stops work';
end $$;
rollback;
