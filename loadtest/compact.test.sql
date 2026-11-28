-- Lean storage (migration 20261128080000) on made-up rows, on the production
-- structure (supabase/baseline + the shim). Every row that must be kept is
-- checked by name; an exception fails the run.
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000000001', 'owner@example.test'),
  ('00000000-0000-4000-8000-000000000002', 'member@example.test');
insert into public.app_owner (user_id) values ('00000000-0000-4000-8000-000000000001');
insert into public.members (user_id, email, full_name, status) values
  ('00000000-0000-4000-8000-000000000002', 'member@example.test', 'Member Example', 'approved');
insert into public.search_config (id, user_id, titles, radius_miles) values
  (1, '00000000-0000-4000-8000-000000000001', array['Store Associate'], 25),
  (1, '00000000-0000-4000-8000-000000000002', array['Cashier'], 25);

-- o: owner, m: member
insert into public.jobs (url, title, status, skip_reason, description, found_at, applied_at, attempts, help_reason, user_id) values
  ('u/far-miles', 't', 'skipped', '412 mi away (limit 25)', repeat('d', 3000), now() - interval '2 days', null, 0, null, '00000000-0000-4000-8000-000000000001'),
  ('u/far-state', 't', 'skipped', 'CA is far beyond 25 mi', repeat('d', 3000), now(), null, 0, null, '00000000-0000-4000-8000-000000000001'),
  ('u/far-country', 't', 'skipped', 'outside the US: Paris, France', repeat('d', 3000), now(), null, 0, null, '00000000-0000-4000-8000-000000000002'),
  ('u/far-title', 't', 'skipped', 'excluded title: driver', repeat('d', 3000), now(), null, 0, null, '00000000-0000-4000-8000-000000000002'),
  ('u/scored-old', 't', 'skipped', 'score below review threshold', repeat('d', 3000), now() - interval '30 days', null, 0, null, '00000000-0000-4000-8000-000000000001'),
  ('u/keep-scored-recent', 't', 'skipped', 'score below review threshold', repeat('d', 3000), now() - interval '3 days', null, 0, null, '00000000-0000-4000-8000-000000000001'),
  ('u/keep-unplaced', 't', 'skipped', 'location not placed yet: kept, and tried again when', repeat('d', 3000), now(), null, 0, null, '00000000-0000-4000-8000-000000000001'),
  ('u/keep-far-but-tried', 't', 'skipped', '90 mi away (limit 25)', repeat('d', 3000), now(), null, 1, null, '00000000-0000-4000-8000-000000000001'),
  ('u/keep-far-emailed', 't', 'skipped', '90 mi away (limit 25)', repeat('d', 3000), now(), null, 0, null, '00000000-0000-4000-8000-000000000001'),
  ('u/keep-far-assessed', 't', 'skipped', '90 mi away (limit 25)', repeat('d', 3000), now(), null, 0, null, '00000000-0000-4000-8000-000000000001'),
  ('u/keep-far-evented', 't', 'skipped', '90 mi away (limit 25)', repeat('d', 3000), now(), null, 0, null, '00000000-0000-4000-8000-000000000001'),
  ('u/keep-queued', 't', 'queued', null, repeat('d', 3000), now(), null, 0, null, '00000000-0000-4000-8000-000000000001'),
  ('u/keep-needs-help', 't', 'needs_help', null, repeat('d', 3000), now(), null, 0, 'captcha', '00000000-0000-4000-8000-000000000001'),
  ('u/applied-old', 't', 'applied', null, repeat('d', 3000), now() - interval '50 days', now() - interval '45 days', 1, null, '00000000-0000-4000-8000-000000000001'),
  ('u/keep-applied-recent', 't', 'applied', null, repeat('d', 3000), now() - interval '10 days', now() - interval '5 days', 1, null, '00000000-0000-4000-8000-000000000001'),
  ('u/keep-interview', 't', 'interview', null, repeat('d', 3000), now() - interval '50 days', now() - interval '45 days', 1, null, '00000000-0000-4000-8000-000000000001');
insert into public.emails (message_id, job_id, user_id, direction, category, body, received_at) values
  ('m-linked', (select id from public.jobs where url = 'u/keep-far-emailed'), '00000000-0000-4000-8000-000000000001', 'in', 'other', 'linked', now()),
  ('m-alert-old', null, '00000000-0000-4000-8000-000000000001', 'in', 'other', repeat('b', 2000), now() - interval '40 days'),
  ('m-receipt-old', null, '00000000-0000-4000-8000-000000000001', 'in', 'confirmation', repeat('b', 2000), now() - interval '40 days'),
  ('m-rejection-old', null, '00000000-0000-4000-8000-000000000001', 'in', 'rejection', repeat('b', 2000), now() - interval '40 days'),
  ('m-alert-new', null, '00000000-0000-4000-8000-000000000001', 'in', 'other', repeat('b', 2000), now() - interval '3 days');

-- An assessment and an event pointing at two far postings (migration 120000).
insert into public.assessments (user_id, message_id, job_id, kind, status) values
  ('00000000-0000-4000-8000-000000000001', 'm-assessment', (select id from public.jobs where url = 'u/keep-far-assessed'), 'skills_exam', 'invited');
insert into public.job_events (user_id, job_id, kind) values
  ('00000000-0000-4000-8000-000000000001', (select id from public.jobs where url = 'u/keep-far-evented'), 'qualified');

-- The old application's last work was 40 days ago: cutting its text is not work.
set session_replication_role = replica;
update public.jobs set updated_at = now() - interval '40 days' where url = 'u/applied-old';
set session_replication_role = origin;

-- A member is refused.
begin;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000002';
set local role authenticated;
do $$ begin
  perform public.compact_postings('report');
  raise exception 'FAIL: a member ran compact_postings';
exception when raise_exception then
  if sqlerrm like 'FAIL%' then raise; end if;
end $$;
rollback;

-- The report changes nothing; the apply does exactly what it says.
begin;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
set local role authenticated;
do $$
declare r jsonb := public.compact_postings('report');
declare a jsonb;
begin
  if (r->>'far')::int <> 4 then raise exception 'FAIL: far %', r; end if;
  if (r->>'scored')::int <> 1 then raise exception 'FAIL: scored %', r; end if;
  if (r->>'applied')::int <> 1 then raise exception 'FAIL: applied %', r; end if;
  if (r->>'mail')::int <> 1 then raise exception 'FAIL: mail %', r; end if;
  -- As the owner, under the ownership rule: the owner's own 14 of the 16.
  if (select count(*) from public.jobs) <> 14 then raise exception 'FAIL: the report changed rows'; end if;
  a := public.compact_postings('apply');
  if (a->>'far')::int <> 4 or (a->>'scored')::int <> 1 or (a->>'applied')::int <> 1 or (a->>'mail')::int <> 1 then raise exception 'FAIL: apply %', a; end if;
  a := public.compact_postings('apply');
  if (a->>'far')::int + (a->>'scored')::int + (a->>'applied')::int + (a->>'mail')::int <> 0 then raise exception 'FAIL: apply again touched rows %', a; end if;
end $$;
commit;

-- What must remain, by name.
do $$
declare
  keep text[] := array['u/keep-scored-recent', 'u/keep-unplaced', 'u/keep-far-but-tried', 'u/keep-far-emailed', 'u/keep-far-assessed', 'u/keep-far-evented', 'u/keep-queued', 'u/keep-needs-help', 'u/applied-old', 'u/keep-applied-recent', 'u/keep-interview'];
  gone text[] := array['u/far-miles', 'u/far-state', 'u/far-country', 'u/far-title', 'u/scored-old'];
  u text;
begin
  foreach u in array keep loop
    if not exists (select 1 from public.jobs where url = u) then raise exception 'FAIL: % was removed', u; end if;
  end loop;
  foreach u in array gone loop
    if exists (select 1 from public.jobs where url = u) then raise exception 'FAIL: % was kept', u; end if;
    if not exists (select 1 from public.posting_seen where url_hash = public.url_fingerprint(u)) then raise exception 'FAIL: % was removed without its memory', u; end if;
  end loop;
  if (select length(description) from public.jobs where url = 'u/applied-old') <> 600 then raise exception 'FAIL: the old application text was not cut to 600'; end if;
  if (select length(description) from public.jobs where url in ('u/keep-applied-recent')) <> 3000 then raise exception 'FAIL: a recent application lost text'; end if;
  if (select length(description) from public.jobs where url = 'u/keep-interview') <> 3000 then raise exception 'FAIL: an interview lost its posting'; end if;
  if (select applied_at from public.jobs where url = 'u/applied-old') is null then raise exception 'FAIL: the application record changed'; end if;
  if (select updated_at from public.jobs where url = 'u/applied-old') > now() - interval '39 days' then raise exception 'FAIL: cutting the text counted as work on the application'; end if;
  if (select body from public.emails where message_id = 'm-alert-old') is not null then raise exception 'FAIL: the old alert body stayed'; end if;
  if (select count(*) from public.emails where message_id in ('m-receipt-old', 'm-rejection-old', 'm-alert-new', 'm-linked') and body is not null) <> 4 then raise exception 'FAIL: a body that must stay was let go'; end if;
  if (select count(*) from public.posting_seen where user_id = '00000000-0000-4000-8000-000000000002') <> 2 then raise exception 'FAIL: the member''s memories'; end if;
end $$;

-- A reader saving a remembered posting again: not saved. As applied: saved.
-- Another person's same address: saved (memories are each person's own).
insert into public.jobs (url, title, status, user_id) values ('u/far-miles', 't', 'new', '00000000-0000-4000-8000-000000000001') on conflict do nothing;
insert into public.jobs (url, title, status, user_id) values ('u/far-miles', 't', 'new', '00000000-0000-4000-8000-000000000002');
do $$ begin
  if exists (select 1 from public.jobs where url = 'u/far-miles' and user_id = '00000000-0000-4000-8000-000000000001') then raise exception 'FAIL: a remembered posting was saved again'; end if;
  if not exists (select 1 from public.jobs where url = 'u/far-miles' and user_id = '00000000-0000-4000-8000-000000000002') then raise exception 'FAIL: another person''s posting was held back'; end if;
end $$;
insert into public.jobs (url, title, status, applied_at, user_id) values ('u/far-state', 't', 'applied', now(), '00000000-0000-4000-8000-000000000001');
do $$ begin
  if not exists (select 1 from public.jobs where url = 'u/far-state' and status = 'applied') then raise exception 'FAIL: an application record was held back'; end if;
end $$;

-- Each person sees only their own memories.
begin;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000002';
set local role authenticated;
do $$ begin
  if exists (select 1 from public.posting_seen where user_id <> '00000000-0000-4000-8000-000000000002') then raise exception 'FAIL: a member read another person''s memories'; end if;
  if (select count(*) from public.posting_seen) <> 2 then raise exception 'FAIL: a member could not read their own'; end if;
end $$;
rollback;

-- The person changes their search: their memories go, and the posting comes back.
update public.search_config set radius_miles = 500 where user_id = '00000000-0000-4000-8000-000000000001';
insert into public.jobs (url, title, status, user_id) values ('u/far-miles', 't', 'new', '00000000-0000-4000-8000-000000000001');
do $$ begin
  if exists (select 1 from public.posting_seen where user_id = '00000000-0000-4000-8000-000000000001') then raise exception 'FAIL: memories kept after the search changed'; end if;
  if not exists (select 1 from public.jobs where url = 'u/far-miles' and user_id = '00000000-0000-4000-8000-000000000001') then raise exception 'FAIL: the posting did not come back'; end if;
  if (select count(*) from public.posting_seen where user_id = '00000000-0000-4000-8000-000000000002') <> 2 then raise exception 'FAIL: another person''s memories went too'; end if;
end $$;

-- What set a posting aside changes: only the memories it could undo go
-- (migration 20261128100000). The member has two far memories; one scored
-- is added before each change.
insert into public.profile (id, user_id, resume_text, home_lat, home_lon) values
  (1, '00000000-0000-4000-8000-000000000002', 'cashier, two years', 40.0, -74.0);
insert into public.posting_seen (user_id, url_hash, why) values ('00000000-0000-4000-8000-000000000002', public.url_fingerprint('u/m-scored-1'), 'scored');
update public.profile set resume_text = 'cashier, three years' where user_id = '00000000-0000-4000-8000-000000000002';
do $$ begin
  if exists (select 1 from public.posting_seen where user_id = '00000000-0000-4000-8000-000000000002' and why = 'scored') then raise exception 'FAIL: a scored memory outlived a new resume'; end if;
  if (select count(*) from public.posting_seen where user_id = '00000000-0000-4000-8000-000000000002' and why = 'far') <> 2 then raise exception 'FAIL: a new resume undid distance memories'; end if;
end $$;
insert into public.posting_seen (user_id, url_hash, why) values ('00000000-0000-4000-8000-000000000002', public.url_fingerprint('u/m-scored-2'), 'scored');
update public.profile set health_state = 'ok' where user_id = '00000000-0000-4000-8000-000000000002';
update public.search_config set daily_cap = 300 where user_id = '00000000-0000-4000-8000-000000000002';
do $$ begin
  if (select count(*) from public.posting_seen where user_id = '00000000-0000-4000-8000-000000000002') <> 3 then raise exception 'FAIL: a change that judges nothing cleared memories'; end if;
end $$;
update public.search_config set review_score = 4 where user_id = '00000000-0000-4000-8000-000000000002';
do $$ begin
  if exists (select 1 from public.posting_seen where user_id = '00000000-0000-4000-8000-000000000002' and why = 'scored') then raise exception 'FAIL: a scored memory outlived a new review line'; end if;
  if (select count(*) from public.posting_seen where user_id = '00000000-0000-4000-8000-000000000002' and why = 'far') <> 2 then raise exception 'FAIL: a new review line undid distance memories'; end if;
end $$;
update public.profile set home_lat = 41.0 where user_id = '00000000-0000-4000-8000-000000000002';
do $$ begin
  if exists (select 1 from public.posting_seen where user_id = '00000000-0000-4000-8000-000000000002') then raise exception 'FAIL: memories outlived a move'; end if;
end $$;
insert into public.posting_seen (user_id, url_hash, why) values ('00000000-0000-4000-8000-000000000002', public.url_fingerprint('u/m-far'), 'far');
update public.search_config set include_unknown_location = not coalesce(include_unknown_location, false) where user_id = '00000000-0000-4000-8000-000000000002';
do $$ begin
  if exists (select 1 from public.posting_seen where user_id = '00000000-0000-4000-8000-000000000002') then raise exception 'FAIL: memories outlived a change to where one searches'; end if;
end $$;

-- storage_detail (migration 130000): the owner reads it, a member is refused.
begin;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
set local role authenticated;
do $$ begin
  if jsonb_array_length(public.storage_detail()->'tables') < 10 then raise exception 'FAIL: storage_detail tables'; end if;
end $$;
rollback;
begin;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000002';
set local role authenticated;
do $$ begin
  perform public.storage_detail();
  raise exception 'FAIL: a member ran storage_detail';
exception when raise_exception then
  if sqlerrm like 'FAIL%' then raise; end if;
end $$;
rollback;

select 'compact: all checks passed' as result;
