-- Opportunity ranking (migration 20261202130000, OWNER-APPROVAL REQUIRED) on
-- the production structure: fit_rank only reorders postings already cleared
-- to apply. Within the fast lane and within the backlog the claim takes the
-- highest rating + fit first; the fresh/backlog alternation is still by the
-- rating against the bar; a posting pressed, held, out of attempts or not
-- queued is never claimed whatever its fit; the day's cap holds; the bound
-- refuses an adjustment that would outweigh the rating. An exception fails.
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000000001', 'owner@example.test'),
  ('00000000-0000-4000-8000-000000000002', 'member@example.test');
insert into public.app_owner (user_id) values ('00000000-0000-4000-8000-000000000001');
insert into public.members (user_id, email, full_name, status) values
  ('00000000-0000-4000-8000-000000000002', 'member@example.test', 'Member Example', 'approved');
insert into public.search_config (id, user_id, auto_apply_score, daily_cap) values
  (1, '00000000-0000-4000-8000-000000000001', 7, 5),
  (1, '00000000-0000-4000-8000-000000000002', 8, 300);
insert into public.jobs (url, title, status, score, fit_rank, posted_at, found_at, attempts, user_id, submitted_at, send_hold) values
  -- Fast lane: 8 with a poor fit (7.0) after 7 with a good fit (8.2); 9 with no fit stays first.
  ('o/f9', 't', 'queued', 9, null, now() - interval '2 hours', now() - interval '2 hours', 0, '00000000-0000-4000-8000-000000000001', null, null),
  ('o/f8', 't', 'queued', 8, -1.0, now() - interval '3 hours', now() - interval '3 hours', 0, '00000000-0000-4000-8000-000000000001', null, null),
  ('o/f7', 't', 'queued', 7, 1.2, now() - interval '4 hours', now() - interval '4 hours', 0, '00000000-0000-4000-8000-000000000001', null, null),
  -- Backlog: 9 with a poor fit (6.5) after 8 with a good one (8.5).
  ('o/b9', 't', 'queued', 9, -2.5, now() - interval '10 days', now() - interval '9 days', 0, '00000000-0000-4000-8000-000000000001', null, null),
  ('o/b8', 't', 'queued', 8, 0.5, now() - interval '12 days', now() - interval '11 days', 0, '00000000-0000-4000-8000-000000000001', null, null),
  -- Never claimed, however well they fit.
  ('o/pressed', 't', 'queued', 10, 5, now() - interval '1 hour', now() - interval '1 hour', 0, '00000000-0000-4000-8000-000000000001', now() - interval '1 day', null),
  ('o/held', 't', 'queued', 10, 5, now() - interval '1 hour', now() - interval '1 hour', 0, '00000000-0000-4000-8000-000000000001', null, 'uncertain'),
  ('o/tried', 't', 'queued', 10, 5, now() - interval '1 hour', now() - interval '1 hour', 3, '00000000-0000-4000-8000-000000000001', null, null),
  ('o/review', 't', 'review', 10, 5, now() - interval '1 hour', now() - interval '1 hour', 0, '00000000-0000-4000-8000-000000000001', null, null),
  -- The member's: never the owner's to take.
  ('m/f', 't', 'queued', 9, 5, now() - interval '1 hour', now() - interval '1 hour', 0, '00000000-0000-4000-8000-000000000002', null, null);

create temporary table claimed (n serial, who text, url text);
grant all on claimed to authenticated;
grant all on sequence claimed_n_seq to authenticated;
create or replace function pg_temp.claim_as(who uuid, tag text) returns text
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
  update public.jobs set status = 'applied', applied_at = now() where public.jobs.id = got.id;
  execute 'reset role';
  return u;
end $$;

do $$
declare order_got text := '';
begin
  -- Cap 5: fast, fast, fast, backlog (the fourth claim), backlog; then nothing.
  for i in 1..7 loop
    order_got := order_got || coalesce(pg_temp.claim_as('00000000-0000-4000-8000-000000000001', 'o'), '-') || ' ';
  end loop;
  if order_got <> 'o/f9 o/f7 o/f8 o/b8 o/b9 - - ' then raise exception 'FAIL: claim order with fit: %', order_got; end if;
  if exists (select 1 from claimed where url in ('o/pressed', 'o/held', 'o/tried', 'o/review', 'm/f')) then raise exception 'FAIL: claimed something never claimable'; end if;
  if (select count(*) from claimed) <> 5 then raise exception 'FAIL: the cap'; end if;
  if (select count(*) from claimed) <> (select count(distinct url) from claimed) then raise exception 'FAIL: claimed twice'; end if;
  raise notice 'fit order: %(cap 5 held; nothing pressed, held, out of attempts, in review or another person''s claimed)', order_got;
end $$;

-- The bound.
do $$
begin
  begin
    update public.jobs set fit_rank = 6 where url = 'm/f';
    raise exception 'FAIL: fit_rank 6 accepted';
  exception when check_violation then null;
  end;
  update public.jobs set fit_rank = -5 where url = 'm/f';
  update public.jobs set fit_rank = null where url = 'm/f';
  raise notice 'fit bound: OK';
end $$;
