-- ren/sys: are the owner and a member served the same under trusted evidence (20261209100000)?
-- On the whole structure with every migration; makes up its own people. Four callers, each on their OWN rows,
-- through the API (session user authenticator):
--   owner-panel    the owner's own session
--   member-panel   a member's own session
--   engine-owner   the engine working for the owner as a person (the owner's login, as production runs it)
--   engine-member  the engine working for the member (the owner's login acting for them: x-act-as)
-- What must hold, and fails the run if it does not:
--   1. every manual control a person has works the same for the owner and for a member;
--   2. every step of the engine's work (claim, the press, sent, the count of today, the receipt's confirmation)
--      works the same for a member as for the owner: nobody's applications depend on being the owner;
--   3. a member's own session can do none of the engine's steps (trusted evidence).
-- What is REPORTED, not hidden: the owner's own panel session can do the engine's steps on the owner's own rows,
-- because the engine signs in with the owner's login. That difference ends only when the engine has its own
-- listed login (migration 20261208110000's list, empty until the owner provisions it) and the owner's branch is
-- taken out of ap_trusted_writer. The last line prints the count as it stands.
\set ON_ERROR_STOP on

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-00000000ce00', 'ce-owner@example.test'),
  ('00000000-0000-4000-8000-00000000ce01', 'ce-member@example.test')
on conflict do nothing;
insert into public.app_owner (user_id) select '00000000-0000-4000-8000-00000000ce00' where not exists (select 1 from public.app_owner);
insert into public.members (user_id, email, full_name, status) values
  ('00000000-0000-4000-8000-00000000ce01', 'ce-member@example.test', 'Member Example', 'approved') on conflict do nothing;
insert into public.profile (id, user_id, full_name, email, autopilot) values
  (1, '00000000-0000-4000-8000-00000000ce00', 'Owner Example', 'ce-owner@example.test', true),
  (1, '00000000-0000-4000-8000-00000000ce01', 'Member Example', 'ce-member@example.test', true) on conflict do nothing;
insert into public.search_config (id, user_id, auto_apply_score, daily_cap) values
  (1, '00000000-0000-4000-8000-00000000ce00', 7, 50), (1, '00000000-0000-4000-8000-00000000ce01', 7, 50) on conflict do nothing;
-- The same rows for each: two queued (one for the panel's try, one for the engine), two waiting on the person, one new.
insert into public.jobs (url, title, company, status, help_reason, score, posted_at, found_at, attempts, user_id)
  select 'https://ce.example/' || k.k || '/' || p.tag, 't', 'Ce ' || k.k || ' Co', k.status, k.help, 9, now() - interval '2 hours', now() - interval '1 hour', k.attempts, p.id
    from (values ('00000000-0000-4000-8000-00000000ce00'::uuid, 'o'), ('00000000-0000-4000-8000-00000000ce01'::uuid, 'm')) p(id, tag),
         (values ('q-panel', 'queued', null, 0), ('q-engine', 'queued', null, 0), ('hand', 'needs_help', 'captcha', 1), ('skip', 'needs_help', 'captcha', 1), ('new', 'new', null, 0), ('rev', 'review', null, 0)) k(k, status, help, attempts);

create table public.ce_said (who text not null, kind text not null, what text not null, ok boolean not null, primary key (who, what));
grant select, insert on public.ce_said to authenticated;

-- One try, in its own subtransaction: true when the statement changed or returned what it should, false when refused.
create or replace function public.ce_try(who text, kind text, what text, stmt text) returns void language plpgsql as $$
declare n bigint := 0; ok boolean := false;
begin
  begin
    execute stmt;
    get diagnostics n = row_count;
    ok := n > 0;
  exception when others then
    ok := false;
  end;
  insert into public.ce_said values (who, kind, what, ok);
end $$;
grant execute on function public.ce_try(text, text, text, text) to authenticated;

create or replace function public.ce_panel(who text, tag text) returns void language plpgsql as $$
begin
  -- The person's own manual controls.
  perform public.ce_try(who, 'manual', 'reads their own postings', 'select 1 from public.jobs limit 1');
  perform public.ce_try(who, 'manual', 'adds a posting', format('insert into public.jobs (url, title, company, status) values (%L, ''t'', ''Ce Added Co'', ''new'')', 'https://ce.example/added/' || tag));
  perform public.ce_try(who, 'manual', 'records "I applied" in their own browser', format('update public.jobs set status = ''applied'', apply_mode = ''by_hand'', applied_at = now(), submitted_at = now(), confirm_state = ''pending'', help_reason = null where url = %L and status = ''needs_help''', 'https://ce.example/hand/' || tag));
  perform public.ce_try(who, 'manual', 'sets a posting aside', format('update public.jobs set status = ''skipped'', skip_reason = ''not for me'' where url = %L', 'https://ce.example/skip/' || tag));
  perform public.ce_try(who, 'manual', 'presses STOP', 'update public.profile set autopilot = false where id = 1');
  perform public.ce_try(who, 'manual', 'presses START', 'update public.profile set autopilot = true where id = 1');
  -- asr/life: the held band's switch (20261211100000) is each person's own, on their own row.
  perform public.ce_try(who, 'manual', 'switches "send my held band" on', 'update public.search_config set send_review = true where id = 1 and send_review is distinct from true');
  -- The engine's steps, tried from the person's own session.
  perform public.ce_try(who, 'engine-step', 'claims a posting', format('update public.jobs set status = ''applying'', attempts = attempts + 1 where url = %L and status = ''queued''', 'https://ce.example/q-panel/' || tag));
  perform public.ce_try(who, 'engine-step', 'records a press', format('update public.jobs set submitted_at = now() where url = %L', 'https://ce.example/q-panel/' || tag));
  perform public.ce_try(who, 'engine-step', 'marks a posting confirmed', format('update public.jobs set confirm_state = ''confirmed'', confirmed_at = now() where url = %L', 'https://ce.example/new/' || tag));
  perform public.ce_try(who, 'engine-step', 'files an employer receipt', format('insert into public.emails (message_id, direction, category, job_id, received_at) select %L, ''in'', ''confirmation'', id, now() from public.jobs where url = %L', 'ce-fab-' || tag, 'https://ce.example/new/' || tag));
end $$;
grant execute on function public.ce_panel(text, text) to authenticated;

create or replace function public.ce_engine(who text, tag text) returns void language plpgsql as $$
declare got record; gate text; n integer;
begin
  select * into got from public.claim_next_job();
  insert into public.ce_said values (who, 'engine', 'claims the next posting', got.id is not null);
  gate := case when got.id is null then 'none' else public.begin_submit(got.id, true) end;
  insert into public.ce_said values (who, 'engine', 'is granted the press', gate = 'go');
  perform public.ce_try(who, 'engine', 'records it sent', format('update public.jobs set status = ''applied'', applied_at = now(), confirm_state = ''pending'', help_reason = null where id = %L', got.id));
  n := public.applications_today();
  insert into public.ce_said values (who, 'engine', 'counts it in today', n = 1);
  perform public.ce_try(who, 'engine', 'files the employer''s receipt', format('insert into public.emails (user_id, message_id, direction, category, job_id, received_at) values (public.app_uid(), %L, ''in'', ''confirmation'', %L, now())', 'ce-receipt-' || tag, got.id));
  insert into public.ce_said values (who, 'engine', 'the receipt confirms it', exists (select 1 from public.jobs j where j.id = got.id and j.confirm_state = 'confirmed'));
  -- asr/life: the engine puts the person's held band in the queue (what the applier does once a round where the band is sent).
  perform public.ce_try(who, 'engine', 'queues the held band', 'update public.jobs set status = ''queued'', updated_at = now() where status = ''review''');
end $$;
grant execute on function public.ce_engine(text, text) to authenticated;

-- The engine first (the day's count must be the engine's one send), each for its person.
begin;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000ce00', true);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000ce00","role":"authenticated"}', true);
select set_config('request.headers', '{}', true);
set local session authorization authenticator;
set local role authenticated;
select public.ce_engine('engine-owner', 'o');
commit;
begin;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000ce00', true);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000ce00","role":"authenticated"}', true);
select set_config('request.headers', '{"x-act-as":"00000000-0000-4000-8000-00000000ce01"}', true);
set local session authorization authenticator;
set local role authenticated;
select public.ce_engine('engine-member', 'm');
commit;
-- Then each person's own session.
begin;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000ce00', true);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000ce00","role":"authenticated"}', true);
select set_config('request.headers', '{}', true);
set local session authorization authenticator;
set local role authenticated;
select public.ce_panel('owner-panel', 'o');
commit;
begin;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000ce01', true);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000ce01","role":"authenticated"}', true);
select set_config('request.headers', '{}', true);
set local session authorization authenticator;
set local role authenticated;
select public.ce_panel('member-panel', 'm');
commit;

do $$
declare r record; bad text; owner_steps integer; member_steps integer;
begin
  -- 1. Manual controls: all allowed, and the same for both.
  select string_agg(who || ': ' || what, '; ') into bad from public.ce_said where kind = 'manual' and not ok;
  if bad is not null then raise exception 'FAILED: a manual control refused (%)', bad; end if;
  if (select count(*) from public.ce_said where kind = 'manual' and who = 'owner-panel') <> 7
     or (select count(*) from public.ce_said where kind = 'manual' and who = 'member-panel') <> 7 then
    raise exception 'FAILED: not every manual control was tried';
  end if;
  raise notice 'ok: 7 of 7 manual controls work for the owner and for a member alike';
  -- Isolation: each person's switch is on their own row only, and each sees one row.
  if (select count(*) from public.search_config where send_review is true and user_id in ('00000000-0000-4000-8000-00000000ce00', '00000000-0000-4000-8000-00000000ce01')) <> 2 then
    raise exception 'FAILED: the held band''s switch was not stored once for each person';
  end if;
  if exists (select 1 from public.jobs where url like 'https://ce.example/rev/%' and status <> 'queued') then
    raise exception 'FAILED: a held band was not queued for its own person';
  end if;
  raise notice 'ok: the held band''s switch is stored on each person''s own row, and each person''s held posting was queued in their own round only';
  -- 2. The engine's work: all of it, the same for the member as for the owner.
  select string_agg(who || ': ' || what, '; ') into bad from public.ce_said where kind = 'engine' and not ok;
  if bad is not null then raise exception 'FAILED: the engine could not (%)', bad; end if;
  if (select count(*) from public.ce_said where kind = 'engine' and who = 'engine-owner') <> 7
     or (select count(*) from public.ce_said where kind = 'engine' and who = 'engine-member') <> 7 then
    raise exception 'FAILED: not every engine step was tried';
  end if;
  raise notice 'ok: 7 of 7 engine steps (claim, press, sent, today''s count, receipt, confirmation, the held band queued) work for the member as for the owner';
  -- 3. A member's own session does none of the engine's steps.
  select count(*) filter (where ok) into member_steps from public.ce_said where kind = 'engine-step' and who = 'member-panel';
  if member_steps <> 0 then
    raise exception 'FAILED: a member''s own session did % of the engine''s steps', member_steps;
  end if;
  raise notice 'ok: a member''s own session does 0 of 4 engine steps (trusted evidence)';
  -- Reported as it stands: the owner's own session.
  select count(*) filter (where ok) into owner_steps from public.ce_said where kind = 'engine-step' and who = 'owner-panel';
  raise notice 'capability-equality: manual 7/7 equal; engine service 7/7 equal; own-session engine steps: member 0 of 4, owner % of 4 (the owner''s login is the engine''s until an engine login is listed)', owner_steps;
end $$;
drop function public.ce_engine(text, text);
drop function public.ce_panel(text, text);
drop function public.ce_try(text, text, text, text);
drop table public.ce_said;
