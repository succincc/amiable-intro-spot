-- The fast lane (migration 20261129060000) on the production structure:
-- fresh qualified postings first, highest score first within each tier, the
-- backlog still taken (one claim in four, and whenever the fast lane is
-- empty), the daily cap respected, nothing claimed twice, two people apart.
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000000001', 'owner@example.test'),
  ('00000000-0000-4000-8000-000000000002', 'member@example.test');
insert into public.app_owner (user_id) values ('00000000-0000-4000-8000-000000000001');
insert into public.members (user_id, email, full_name, status) values
  ('00000000-0000-4000-8000-000000000002', 'member@example.test', 'Member Example', 'approved');
insert into public.search_config (id, user_id, auto_apply_score, daily_cap) values
  (1, '00000000-0000-4000-8000-000000000001', 7, 5),
  (1, '00000000-0000-4000-8000-000000000002', 8, 300);
insert into public.jobs (url, title, status, score, posted_at, found_at, attempts, user_id) values
  -- The owner's backlog: the two best scores in the queue.
  ('o/b1', 't', 'queued', 10, now() - interval '10 days', now() - interval '9 days', 0, '00000000-0000-4000-8000-000000000001'),
  ('o/b2', 't', 'queued', 9, null, now() - interval '3 days', 0, '00000000-0000-4000-8000-000000000001'),
  -- Put up an hour ago but under the owner's bar (queued by hand): backlog.
  ('o/x1', 't', 'queued', 5, now() - interval '1 hour', now() - interval '50 minutes', 0, '00000000-0000-4000-8000-000000000001'),
  -- Just outside the window: backlog.
  ('o/x2', 't', 'queued', 9, now() - interval '49 hours', now() - interval '48 hours', 0, '00000000-0000-4000-8000-000000000001'),
  -- The fast lane.
  ('o/f1', 't', 'queued', 7, now() - interval '2 hours', now() - interval '1 hour', 0, '00000000-0000-4000-8000-000000000001'),
  ('o/f2', 't', 'queued', 9, now() - interval '40 hours', now() - interval '30 minutes', 0, '00000000-0000-4000-8000-000000000001'),
  ('o/f4', 't', 'queued', 8, now() - interval '5 hours', now() - interval '4 hours', 0, '00000000-0000-4000-8000-000000000001'),
  ('o/f5', 't', 'queued', 7, now() - interval '6 hours', now() - interval '5 hours', 0, '00000000-0000-4000-8000-000000000001'),
  -- Never claimed: tried three times, and not in the queue.
  ('o/a3', 't', 'queued', 10, now() - interval '1 hour', now() - interval '1 hour', 3, '00000000-0000-4000-8000-000000000001'),
  ('o/rv', 't', 'review', 10, now() - interval '1 hour', now() - interval '1 hour', 0, '00000000-0000-4000-8000-000000000001'),
  -- The member's: their own bar is 8.
  ('m/f', 't', 'queued', 9, now() - interval '1 hour', now() - interval '1 hour', 0, '00000000-0000-4000-8000-000000000002'),
  ('m/low', 't', 'queued', 7, now() - interval '1 hour', now() - interval '1 hour', 0, '00000000-0000-4000-8000-000000000002'),
  ('m/b', 't', 'queued', 10, now() - interval '20 days', now() - interval '19 days', 0, '00000000-0000-4000-8000-000000000002');

create temporary table claimed (n serial, who text, url text);
grant all on claimed to authenticated;
grant all on sequence claimed_n_seq to authenticated;

-- One claim, as a person signed in, and sent at once (applied_at today), as
-- the engine does: the next claim then sees one more sent today.
create or replace function pg_temp.claim_as(who uuid, tag text, send boolean default true) returns text
language plpgsql as $$
declare got record; u text;
begin
  perform set_config('request.jwt.claim.sub', who::text, true);
  perform set_config('request.headers', '{}', true);
  execute 'set local role authenticated';
  select * into got from public.claim_next_job();
  if got.id is null then
    execute 'reset role';
    return null;
  end if;
  select j.url into u from public.jobs j where j.id = got.id;
  insert into claimed (who, url) values (tag, u);
  if send then
    update public.jobs set status = 'applied', applied_at = now() where public.jobs.id = got.id;
  end if;
  execute 'reset role';
  return u;
end $$;

do $$
declare
  o uuid := '00000000-0000-4000-8000-000000000001';
  m uuid := '00000000-0000-4000-8000-000000000002';
  got text[];
begin
  -- Sends 0, 1, 2: the fast lane, best first (a tie: found first, first). Send 3: the backlog's turn.
  -- Send 4: the fast lane again. Then the cap (5) stops every claim.
  got := array[pg_temp.claim_as(o, 'o'), pg_temp.claim_as(o, 'o'), pg_temp.claim_as(o, 'o'), pg_temp.claim_as(o, 'o'), pg_temp.claim_as(o, 'o')];
  if got <> array['o/f2', 'o/f4', 'o/f5', 'o/b1', 'o/f1'] then raise exception 'FAIL: claim order %', got; end if;
  if pg_temp.claim_as(o, 'o') is not null then raise exception 'FAIL: a claim past the daily cap'; end if;
  if (select count(*) from public.jobs where user_id = o and applied_at::date = current_date) <> 5 then raise exception 'FAIL: sends today past the cap'; end if;

  -- The member is apart: their own queue and their own bar, untouched by the
  -- owner's cap. 7 is under their bar, so it waits with the backlog.
  got := array[pg_temp.claim_as(m, 'm', false), pg_temp.claim_as(m, 'm', false), pg_temp.claim_as(m, 'm', false)];
  if got <> array['m/f', 'm/b', 'm/low'] then raise exception 'FAIL: member claim order %', got; end if;
  if pg_temp.claim_as(m, 'm') is not null then raise exception 'FAIL: the member was handed something not theirs'; end if;
  if exists (select 1 from claimed where who = 'o' and url like 'm/%') or exists (select 1 from claimed where who = 'm' and url like 'o/%') then
    raise exception 'FAIL: one person claimed another''s posting';
  end if;

  -- The owner's cap raised (in this test only): with the fast lane empty,
  -- the backlog flows, best first; what is under the bar, outside the window
  -- or not in the queue is still never fresh, and tried-three-times never.
  update public.search_config set daily_cap = 300 where user_id = o;
  got := array[pg_temp.claim_as(o, 'o'), pg_temp.claim_as(o, 'o'), pg_temp.claim_as(o, 'o')];
  if got <> array['o/b2', 'o/x2', 'o/x1'] then raise exception 'FAIL: backlog order once the fast lane is empty %', got; end if;
  if pg_temp.claim_as(o, 'o') is not null then raise exception 'FAIL: a posting tried three times, or not queued, was claimed'; end if;

  -- Nothing claimed twice, and each claim counted as one attempt.
  if (select count(*) from claimed) <> (select count(distinct url) from claimed) then raise exception 'FAIL: a posting claimed twice'; end if;
  if exists (select 1 from public.jobs where url in (select url from claimed) and attempts <> 1) then raise exception 'FAIL: an attempt counted twice'; end if;
  if (select status from public.jobs where url = 'o/rv') <> 'review' or (select attempts from public.jobs where url = 'o/a3') <> 3 then
    raise exception 'FAIL: a posting outside the queue was touched';
  end if;
end $$;

-- A person who is not signed in is handed nothing.
do $$ begin
  perform set_config('request.jwt.claim.sub', '', true);
  if exists (select 1 from public.claim_next_job()) then raise exception 'FAIL: a claim without a person'; end if;
end $$;

-- The backlog's turn with a fresh posting waiting, at send 3 for the member
-- too: their sends are their own count.
update public.jobs set status = 'queued', applied_at = null, attempts = 0 where user_id = '00000000-0000-4000-8000-000000000002';
update public.jobs set applied_at = now(), status = 'applied' where url in ('m/low');
insert into public.jobs (url, title, status, score, posted_at, applied_at, user_id) values
  ('m/s1', 't', 'applied', 5, now() - interval '9 days', now(), '00000000-0000-4000-8000-000000000002'),
  ('m/s2', 't', 'applied', 5, now() - interval '9 days', now(), '00000000-0000-4000-8000-000000000002');
do $$ begin
  if pg_temp.claim_as('00000000-0000-4000-8000-000000000002', 'm', false) <> 'm/b' then raise exception 'FAIL: the member''s backlog turn at their third send'; end if;
  if pg_temp.claim_as('00000000-0000-4000-8000-000000000002', 'm', false) <> 'm/f' then raise exception 'FAIL: the fast lane after the backlog turn'; end if;
end $$;

-- Postings already in another worker's hand count against the cap: three
-- in hand under a cap of three, nothing more is claimed; one of them sent
-- still leaves the count at three; one set out for the person frees a place.
insert into auth.users (id, email) values ('00000000-0000-4000-8000-000000000003', 'third@example.test');
insert into public.members (user_id, email, full_name, status) values ('00000000-0000-4000-8000-000000000003', 'third@example.test', 'Third Example', 'approved');
insert into public.search_config (id, user_id, auto_apply_score, daily_cap) values (1, '00000000-0000-4000-8000-000000000003', 7, 3);
insert into public.jobs (url, title, status, score, posted_at, user_id)
  select 'p/' || g, 't', 'queued', 8, now() - interval '1 hour', '00000000-0000-4000-8000-000000000003' from generate_series(1, 6) g;
do $$
declare p uuid := '00000000-0000-4000-8000-000000000003';
begin
  if pg_temp.claim_as(p, 'p', false) is null or pg_temp.claim_as(p, 'p', false) is null or pg_temp.claim_as(p, 'p', false) is null then raise exception 'FAIL: three under a cap of three'; end if;
  if pg_temp.claim_as(p, 'p', false) is not null then raise exception 'FAIL: a fourth claimed with three in hand under a cap of three'; end if;
  update public.jobs set status = 'applied', applied_at = now() where id = (select id from public.jobs where user_id = p and status = 'applying' order by url limit 1);
  if pg_temp.claim_as(p, 'p', false) is not null then raise exception 'FAIL: one sent and two in hand, and a fourth claimed'; end if;
  update public.jobs set status = 'needs_help', help_reason = 'error' where id = (select id from public.jobs where user_id = p and status = 'applying' order by url limit 1);
  if pg_temp.claim_as(p, 'p', false) is null then raise exception 'FAIL: a place freed and nothing claimed'; end if;
  if pg_temp.claim_as(p, 'p', false) is not null then raise exception 'FAIL: past the cap once a place was taken again'; end if;
end $$;

select 'fast lane: all checks passed' as result;
