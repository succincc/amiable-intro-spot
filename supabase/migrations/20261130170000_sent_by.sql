-- ============================================================================
-- An application the person sent themselves is theirs, in the day's count too.
--
-- jobs.apply_mode (a column the table has always had, written by nothing
-- until now) says who sent an application:
--
--   by_hand        the person applied themselves and said so: "I applied" on
--                  a posting that waited on a human check, a sign-in, or the
--                  Apply-yourself list of job-board postings
--                  (recordHandledMyself, src/lib/journey.server.ts), or a
--                  job board's own receipt said they applied there
--                  (src/lib/alerts.server.ts)
--   found_applied  the employer's page said an application was already
--                  there; that round sent nothing (apply.mjs)
--   assisted       the optional extension's by-hand list: the person passed
--                  the human check, the extension filled and pressed
--   (empty)        the engine, with nobody at the keyboard: every row before
--                  this, and every send of the engine's
--
-- The panel's feed and every report already read it (src/lib/journey.ts,
-- reporting.mjs) and need nothing from this migration: an application marked
-- by_hand is never shown or counted as sent by ApplyNow.
--
-- What this adds is the same truth in the day's cap. daily_cap is the limit
-- on what ApplyNow sends in a day. An application the person made themselves
-- was counted against it (its applied_at and submitted_at are today's), so
-- five applications made by hand took five of the engine's sends away, and
-- "N of cap sent today" counted them as sent by ApplyNow. From here:
--
--   applications_today()  the engine's own sends today (by_hand left out):
--                         what apply.mjs reads before each claim and what
--                         the panel shows as "sent today"
--   claim_next_job()      20261129171000's, with by_hand left out of what
--                         is counted against the cap (and each table named
--                         by its schema and an alias)
--   begin_submit()        20261129171000's, likewise
--
-- Nothing else changes. What the engine itself may press in a day is exactly
-- daily_cap, as before: every press of its own carries submitted_at or
-- applied_at today and is counted. An application found already with the
-- employer (found_applied), and one sent from the extension's by-hand list
-- (assisted), still count, as they always did. A posting marked by_hand
-- stays as held as any other pressed one: it carries submitted_at, so it is
-- never claimed, never pressed and never put back in the queue.
--
-- Until this is applied the old count stands (an application made by hand
-- uses one of the day's sends): fewer sent, never more.
--
-- Three function bodies and a comment. No row changes, no setting changes.
-- No function here is a definer: each runs as its caller, under row-level
-- security, and names every object with its schema.
-- ============================================================================

set lock_timeout = '5s';

comment on column public.jobs.apply_mode is
  'Who sent the application. by_hand: the person themselves (never counted as sent by ApplyNow, nor against daily_cap). found_applied: the employer''s page said one was already there. assisted: the extension''s by-hand list, the person at the human check. Empty: the engine.';

-- ---------------------------------------------------------------------------
-- applications_today: what ApplyNow sent today.
-- ---------------------------------------------------------------------------
create or replace function public.applications_today()
returns integer
language sql
stable
set search_path = ''
as $$
  select count(*)::int
    from public.jobs j
   where j.user_id = public.app_uid()
     and j.applied_at >= date_trunc('day', now())
     and j.apply_mode is distinct from 'by_hand';
$$;
-- Signed in only: with nobody signed in there is nobody's count to give.
revoke all on function public.applications_today() from public, anon;
grant execute on function public.applications_today() to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- begin_submit: 20261129171000's; the person's own applications are not
-- presses of the engine's and do not use its cap.
-- ---------------------------------------------------------------------------
create or replace function public.begin_submit(p_job uuid, p_watched boolean default true)
returns text
language plpgsql
set search_path = ''
as $$
declare
  me uuid := public.app_uid();
  cap int;
  on_now boolean;
  pressed int;
  row_status text;
  row_pressed timestamptz;
  row_hold text;
begin
  if me is null or p_job is null then
    return 'gone';
  end if;
  perform pg_advisory_xact_lock(20261129, hashtext(me::text));
  select j.status, j.submitted_at, j.send_hold into row_status, row_pressed, row_hold
    from public.jobs j where j.id = p_job and j.user_id = me
    for update;
  if not found or row_status is distinct from 'applying' then
    return 'gone';
  end if;
  if row_pressed is not null or row_hold is not null then
    return 'pressed';
  end if;
  if p_watched then
    select p.autopilot into on_now from public.profile p where p.user_id = me limit 1;
    if on_now is not true then
      return 'stopped';
    end if;
  end if;
  select coalesce(c.daily_cap, 50) into cap from public.search_config c where c.user_id = me limit 1;
  cap := coalesce(cap, 50);
  select count(*) into pressed
    from public.jobs j
   where j.user_id = me and j.id <> p_job
     and j.apply_mode is distinct from 'by_hand'
     and (j.applied_at >= date_trunc('day', now()) or j.submitted_at >= date_trunc('day', now()));
  if pressed >= cap then
    return 'cap';
  end if;
  update public.jobs
     set submitted_at = now(), help_reason = 'submitting'
   where id = p_job and user_id = me;
  return 'go';
end;
$$;
revoke all on function public.begin_submit(uuid, boolean) from public, anon;
grant execute on function public.begin_submit(uuid, boolean) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- claim_next_job: 20261129171000's; likewise.
-- ---------------------------------------------------------------------------
create or replace function public.claim_next_job()
returns table(id uuid, url text, apply_url text, title text, company text, ats text, score integer, tailored_resume text, description text)
language plpgsql
set search_path = ''
as $$
declare
  me uuid := public.app_uid();
  cap int;
  bar int;
  done int;
  counted int; -- pressed today (sent or unconfirmed), and in hand now
  backlog_turn boolean;
begin
  if me is null then
    return;
  end if;
  perform pg_advisory_xact_lock(20261129, hashtext(me::text));
  select c.daily_cap, c.auto_apply_score into cap, bar from public.search_config c where c.user_id = me;
  select count(*) filter (where q.applied_at::date = current_date),
         count(*) filter (where q.applied_at::date = current_date or q.submitted_at::date = current_date or q.status = 'applying')
    into done, counted
    from public.jobs q
   where q.user_id = me
     and q.apply_mode is distinct from 'by_hand'
     and (q.applied_at::date = current_date or q.submitted_at::date = current_date or q.status = 'applying');
  if done >= cap then
    return;
  end if;
  if counted >= cap then
    return;
  end if;
  backlog_turn := (done % 4) = 3;
  return query
  with picked as (
    select j.id from public.jobs j
    where j.user_id = me and j.status = 'queued' and j.attempts < 3 and j.submitted_at is null and j.send_hold is null
    order by
      case
        when coalesce(j.posted_at >= now() - interval '48 hours' and j.score >= bar, false) <> backlog_turn then 0
        else 1
      end,
      j.score desc nulls last, j.found_at asc
    limit 1
    for update skip locked
  )
  update public.jobs j
     set status = 'applying', attempts = j.attempts + 1, updated_at = now()
    from picked
   where j.id = picked.id
  returning j.id, j.url, j.apply_url, j.title, j.company, j.ats, j.score, j.tailored_resume, j.description;
end $$;
revoke all on function public.claim_next_job() from public, anon;
grant execute on function public.claim_next_job() to authenticated, service_role;

notify pgrst, 'reload schema';
