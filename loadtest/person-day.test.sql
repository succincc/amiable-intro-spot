-- "Today" is the person's own day (migration 20261210100000), on the
-- production structure with every migration applied. applications_today()
-- counts from midnight in the person's own time zone: scheduling_prefs.timezone
-- where they set one the database knows, otherwise America/New_York. A send
-- at the first moment of that day counts and one a second before does not;
-- a zone the database does not know falls back and never raises; what the
-- person sent themselves is still left out; each person's count is their
-- own; nobody not signed in is answered; the press guard and the claim are
-- as they were. An exception fails the run.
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
-- The owner set no zone; the member lives in Tokyo; the third's row names a zone the database does not know.
insert into public.scheduling_prefs (user_id, timezone) values
  ('00000000-0000-4000-8000-000000000002', 'Asia/Tokyo'),
  ('00000000-0000-4000-8000-000000000003', 'Mars/Phobos');

create or replace function pg_temp.as_person(who uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(who::text, ''), true);
  perform set_config('request.headers', '{}', true);
  execute 'set local role authenticated';
end $$;
create or replace function pg_temp.as_engine(who uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', (select user_id::text from public.app_owner limit 1), true);
  perform set_config('request.headers', json_build_object('x-act-as', who)::text, true);
  execute 'set local role authenticated';
end $$;

do $$
declare
  o uuid := '00000000-0000-4000-8000-000000000001';
  m uuid := '00000000-0000-4000-8000-000000000002';
  t uuid := '00000000-0000-4000-8000-000000000003';
  ny timestamptz := date_trunc('day', now() at time zone 'America/New_York') at time zone 'America/New_York';
  tk timestamptz := date_trunc('day', now() at time zone 'Asia/Tokyo') at time zone 'Asia/Tokyo';
  s timestamptz; n integer; refused boolean := false;
begin
  -- Each person's start of day, with their own session and through the engine acting for them.
  perform pg_temp.as_person(o); s := public.person_day_start(); reset role;
  if s <> ny then raise exception 'FAIL: the owner''s day starts % and not at midnight New York (%)', s, ny; end if;
  perform pg_temp.as_person(m); s := public.person_day_start(); reset role;
  if s <> tk then raise exception 'FAIL: the member''s day starts % and not at midnight Tokyo (%)', s, tk; end if;
  perform pg_temp.as_engine(m); s := public.person_day_start(); reset role;
  if s <> tk then raise exception 'FAIL: for the engine acting for the member the day starts % (%)', s, tk; end if;
  perform pg_temp.as_person(t); s := public.person_day_start(); reset role;
  if s <> ny then raise exception 'FAIL: a zone the database does not know did not fall back (%)', s; end if;
  if ny > now() or ny <= now() - interval '25 hours' or tk > now() or tk <= now() - interval '25 hours' then
    raise exception 'FAIL: a day that starts in the future or more than a day ago';
  end if;
  raise notice 'ok: the day starts at midnight in the person''s own zone (no zone: New York; Tokyo; unknown zone: New York), the same for the engine acting for them';

  -- The first moment of the day counts; a second before does not; by hand never; another person's never.
  insert into public.jobs (url, title, company, status, score, applied_at, apply_mode, attempts, user_id) values
    ('o/first', 't', 'A Co', 'applied', 9, ny, null, 1, o),
    ('o/before', 't', 'B Co', 'applied', 9, ny - interval '1 second', null, 1, o),
    ('o/hand', 't', 'C Co', 'applied', 9, ny, 'by_hand', 1, o),
    ('o/found', 't', 'D Co', 'applied', 9, ny, 'found_applied', 1, o),
    ('m/first', 't', 'A Co', 'applied', 9, tk, null, 1, m),
    ('m/before', 't', 'B Co', 'applied', 9, tk - interval '1 second', null, 1, m),
    ('t/first', 't', 'A Co', 'applied', 9, ny, null, 1, t);
  perform pg_temp.as_person(o); n := public.applications_today(); reset role;
  if n <> 2 then raise exception 'FAIL: the owner''s today is % and not 2 (the first moment and the one found already; not the second before, not by hand)', n; end if;
  perform pg_temp.as_person(m); n := public.applications_today(); reset role;
  if n <> 1 then raise exception 'FAIL: the member''s today (Tokyo) is % and not 1', n; end if;
  perform pg_temp.as_engine(m); n := public.applications_today(); reset role;
  if n <> 1 then raise exception 'FAIL: the engine acting for the member counts % and not 1', n; end if;
  perform pg_temp.as_person(t); n := public.applications_today(); reset role;
  if n <> 1 then raise exception 'FAIL: the third''s today is % and not 1', n; end if;
  raise notice 'ok: the first moment of the person''s day counts, a second before does not; by hand left out; each person''s count their own';

  -- Nobody not signed in is answered.
  begin
    set local role anon;
    perform public.applications_today();
    reset role;
  exception when insufficient_privilege then
    refused := true;
    reset role;
  end;
  if not refused then raise exception 'FAIL: applications_today answered a caller not signed in'; end if;
  refused := false;
  begin
    set local role anon;
    perform public.person_day_start();
    reset role;
  exception when insufficient_privilege then
    refused := true;
    reset role;
  end;
  if not refused then raise exception 'FAIL: person_day_start answered a caller not signed in'; end if;
  raise notice 'ok: nobody not signed in is answered';

  -- The press guard and the claim are as they were (their own day): this migration loosened nothing.
  if position('person_day_start' in pg_get_functiondef('public.begin_submit(uuid, boolean)'::regprocedure)) > 0
     or position('person_day_start' in pg_get_functiondef('public.claim_next_job()'::regprocedure)) > 0 then
    raise exception 'FAIL: the press guard or the claim was changed';
  end if;
  if (select count(*) from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
       where ns.nspname = 'public' and p.proname in ('person_day_start', 'applications_today') and (p.prosecdef or p.proconfig is null)) <> 0 then
    raise exception 'FAIL: one of the two functions runs with its owner''s rights or without a fixed search path';
  end if;
  raise notice 'ok: the press guard and the claim untouched; both functions run with the caller''s rights and a fixed search path';
end $$;
