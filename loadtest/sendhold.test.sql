-- The hold on uncertain sends (migration 20261129171000), on made-up rows
-- (loadtest/sendhold.seed.sql) loaded before it: applying it holds exactly
-- the rows uncertain.mjs lists and moves none; a held or uncertain posting
-- is never put back by a panel button, never claimed and never pressed; a
-- posting comes back only by the person's reconsider_posting, an uncertain
-- one only after its warning, with confirm. An exception fails the run.
grant select on public.sendhold_test_was to authenticated;
create or replace function pg_temp.st(u text) returns text language sql as $$
  select status || '/' || coalesce(help_reason, '-') || '/' || coalesce(send_hold, '-') from public.jobs where url = u
$$;
create or replace function pg_temp.unchanged(u text) returns boolean language sql as $$
  select j.status = w.status and j.help_reason is not distinct from w.help_reason and j.attempts = w.attempts and j.last_error is not distinct from w.last_error
    from public.jobs j join public.sendhold_test_was w using (url) where j.url = u
$$;
create or replace function pg_temp.id(u text) returns uuid language sql as $$ select id from public.jobs where url = u $$;

-- 1. Applying it held the uncertain ones, and moved nothing.
do $$
declare u text;
begin
  foreach u in array array['o/unconfirmed', 'o/page-loaded', 'o/never-again', 'm/unconfirmed'] loop
    if (select send_hold from public.jobs where url = u) is distinct from 'uncertain' then raise exception 'FAIL: % was not held (%)', u, pg_temp.st(u); end if;
  end loop;
  foreach u in array array['o/interrupted', 'o/captcha', 'o/applied', 'o/queued'] loop
    if (select send_hold from public.jobs where url = u) is not null then raise exception 'FAIL: % was held', u; end if;
  end loop;
  for u in select url from public.sendhold_test_was loop
    if not pg_temp.unchanged(u) then raise exception 'FAIL: applying the migration moved % (%)', u, pg_temp.st(u); end if;
  end loop;
end $$;

-- 2. The panel's buttons as they are ("done", "queue": status queued,
--    attempts 0), and every other way round: nothing held comes back.
begin;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
set local role authenticated;
update public.jobs set status = 'queued', attempts = 0 where url in ('o/unconfirmed', 'o/page-loaded', 'o/never-again', 'o/interrupted');
update public.jobs set send_hold = null where url = 'o/unconfirmed';
update public.jobs set status = 'queued', help_reason = null, send_hold = null, submitted_at = null where url = 'o/page-loaded';
update public.jobs set status = 'new' where url = 'o/never-again';
commit;
do $$
declare u text;
begin
  foreach u in array array['o/unconfirmed', 'o/page-loaded', 'o/never-again', 'o/interrupted'] loop
    if not pg_temp.unchanged(u) then raise exception 'FAIL: a panel update put back % (%)', u, pg_temp.st(u); end if;
  end loop;
  if (select send_hold from public.jobs where url = 'o/unconfirmed') is distinct from 'uncertain' then raise exception 'FAIL: the hold was taken off by a plain update'; end if;
end $$;

-- 3. Filed as sent and unconfirmed from now on: held at once.
update public.jobs set status = 'applying' where url = 'o/queued';
update public.jobs set status = 'needs_help', help_reason = 'unconfirmed' where url = 'o/queued';
do $$ begin
  if (select send_hold from public.jobs where url = 'o/queued') is distinct from 'uncertain' then raise exception 'FAIL: a posting filed as unconfirmed was not held (%)', pg_temp.st('o/queued'); end if;
end $$;

-- 4. Never claimed, never pressed.
insert into public.jobs (url, title, company, status, attempts, send_hold, user_id) values
  ('o/held-queued', 't', 'Hotel Co', 'queued', 0, 'uncertain', '00000000-0000-4000-8000-000000000001'),
  ('o/held-applying', 't', 'India Co', 'applying', 1, 'uncertain', '00000000-0000-4000-8000-000000000001'),
  ('o/free', 't', 'Juliet Co', 'queued', 0, null, '00000000-0000-4000-8000-000000000001');
do $$
declare got uuid; v text;
begin
  set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
  set local role authenticated;
  select id into got from public.claim_next_job();
  if got is distinct from pg_temp.id('o/free') then raise exception 'FAIL: the claim handed out % (held: %)', got, pg_temp.id('o/held-queued'); end if;
  select id into got from public.claim_next_job();
  if got is not null then raise exception 'FAIL: a held posting was claimed'; end if;
  v := public.begin_submit(pg_temp.id('o/held-applying'), true);
  if v <> 'pressed' then raise exception 'FAIL: begin_submit on a held posting said %', v; end if;
  if (select submitted_at from public.jobs where url = 'o/held-applying') is not null then raise exception 'FAIL: a press was written on a held posting'; end if;
  reset role;
end $$;

-- 5. The person's own decision. Uncertain: a warning first, with what the
--    employer said and when Submit was pressed, and nothing changed.
do $$
declare r jsonb;
begin
  set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
  set local role authenticated;
  r := public.reconsider_posting(pg_temp.id('o/unconfirmed'));
  if r ->> 'state' <> 'warning' then raise exception 'FAIL: an uncertain posting was not warned about first: %', r; end if;
  if (r ->> 'confirmationsForPosting')::int <> 1 or (r ->> 'confirmationsFromEmployer')::int <> 1 then raise exception 'FAIL: the employer''s confirmations were counted as %', r; end if;
  if (r ->> 'held')::boolean is not true then raise exception 'FAIL: the warning did not say it is held'; end if;
  if not pg_temp.unchanged('o/unconfirmed') then raise exception 'FAIL: the warning changed the posting'; end if;
  r := public.reconsider_posting(pg_temp.id('o/unconfirmed'), false);
  if r ->> 'state' <> 'warning' or not pg_temp.unchanged('o/unconfirmed') then raise exception 'FAIL: confirm false sent it back'; end if;
  -- Another person's posting: not there, for them.
  set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000002';
  r := public.reconsider_posting(pg_temp.id('o/unconfirmed'), true);
  if r ->> 'state' <> 'gone' or not pg_temp.unchanged('o/unconfirmed') then raise exception 'FAIL: another person reconsidered the owner''s posting: %', r; end if;
  reset role;
end $$;

-- 6. With confirm: back in the queue, the hold and the press taken off,
--    the decision kept; the member sees none of it.
do $$
declare r jsonb;
begin
  set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
  set local role authenticated;
  r := public.reconsider_posting(pg_temp.id('o/unconfirmed'), true);
  if r ->> 'state' <> 'requeued' then raise exception 'FAIL: confirmed, it was not sent back: %', r; end if;
  if pg_temp.st('o/unconfirmed') <> 'queued/-/-' then raise exception 'FAIL: after the decision it is %', pg_temp.st('o/unconfirmed'); end if;
  if (select count(*) from public.posting_reconsiderations) <> 1 then raise exception 'FAIL: the decision was not kept where the person can see it'; end if;
  set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000002';
  if (select count(*) from public.posting_reconsiderations) <> 0 then raise exception 'FAIL: another person sees the decision'; end if;
  if not pg_temp.unchanged('m/unconfirmed') then raise exception 'FAIL: the member''s posting moved'; end if;
  reset role;
end $$;

-- 7. Never pressed (a human check): back at once, no warning. Sent: never.
--    Interrupted: a warning first.
do $$
declare r jsonb;
begin
  set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
  set local role authenticated;
  r := public.reconsider_posting(pg_temp.id('o/captcha'));
  if r ->> 'state' <> 'requeued' or pg_temp.st('o/captcha') <> 'queued/-/-' then raise exception 'FAIL: a posting never pressed did not go back: % %', r, pg_temp.st('o/captcha'); end if;
  r := public.reconsider_posting(pg_temp.id('o/applied'), true);
  if r ->> 'state' <> 'refused' or not pg_temp.unchanged('o/applied') then raise exception 'FAIL: a sent application was put back: %', r; end if;
  r := public.reconsider_posting(pg_temp.id('o/interrupted'));
  if r ->> 'state' <> 'warning' or not pg_temp.unchanged('o/interrupted') then raise exception 'FAIL: an interrupted posting was not warned about: %', r; end if;
  reset role;
end $$;

select 'sendhold: uncertain sends held by the database, sent again only by the person after the warning';
