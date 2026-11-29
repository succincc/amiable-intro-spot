-- ============================================================================
-- Submit pressed, written down before it is pressed.
--
-- Two Workday applications went out twice on 28 Nov: Submit was pressed,
-- the page said something that was read as an error, the posting was filed
-- as an error, and a later round offered it again. Nothing in the record
-- said that Submit had been pressed, so nothing could stop the second send.
-- A runner killed between the press and the confirmation left even less: a
-- row "being applied to", with no way to tell a form half filled from one
-- already with the employer.
--
-- What this adds:
--
--   jobs.submitted_at   when the final Submit of this posting was pressed,
--                       written immediately BEFORE the press (begin_submit
--                       below) and never cleared by the engine except when
--                       the form itself refused the press on its fields, with
--                       the form still standing (nothing went). A posting
--                       with it set is never handed out again by a claim,
--                       and is never moved back to the queue by any update
--                       that leaves it set (the trigger below): to send one
--                       again on purpose, the same update clears it.
--
--   begin_submit(job, watched)
--                       asked by the applier right before the press, under
--                       the same per-person lock as claim_next_job, so that
--                       every worker of every lane is answered one after
--                       another:
--                         'stopped' autopilot is off now (asked only of a
--                                   run that follows the switch): not pressed
--                         'cap'     today's daily_cap is already used by what
--                                   was pressed today (sent, or pressed and
--                                   unconfirmed): not pressed
--                         'pressed' this posting was pressed before: never
--                                   pressed twice
--                         'gone'    the posting is not in this caller's hands
--                         'go'      submitted_at written; press now
--
--   claim_next_job      as in 20261129060000 (fast lane, cap held exactly
--                       with what is in hand), and two more conditions: a
--                       posting whose Submit was ever pressed is not handed
--                       out, and what was pressed today without a
--                       confirmation counts against the cap like a send.
--
--   job_events 'submitting'  the moment of the press, kept for good (where
--                       the event log exists).
--
-- A column (empty for every existing row), two functions, one trigger. No
-- row changes and no setting changes.
-- ============================================================================

set lock_timeout = '5s';

alter table public.jobs add column if not exists submitted_at timestamptz;
comment on column public.jobs.submitted_at is
  'When the final Submit of this posting was pressed (written just before the press). Set: never handed out or requeued again.';

-- ---------------------------------------------------------------------------
-- A pressed posting is never put back in the queue by an update that keeps
-- the press on its record.
-- ---------------------------------------------------------------------------
create or replace function public.jobs_hold_submitted()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if old.submitted_at is not null
     and new.submitted_at is not null
     and new.status in ('new', 'review', 'queued', 'applying')
     and new.status is distinct from old.status then
    -- Left where it was: whatever asked for this is not allowed to send it
    -- again. (Clearing submitted_at in the same update is how a person
    -- sends one again on purpose.)
    new.status := old.status;
    new.help_reason := old.help_reason;
    new.attempts := old.attempts;
  end if;
  return new;
end;
$$;
revoke all on function public.jobs_hold_submitted() from public, anon, authenticated;

-- Named to run after trg_route_scored (triggers of one kind run in name
-- order), so a status that trigger chose is held too.
drop trigger if exists trg_submitted_hold on public.jobs;
create trigger trg_submitted_hold before update on public.jobs
  for each row execute function public.jobs_hold_submitted();

-- ---------------------------------------------------------------------------
-- begin_submit: the last word before the press.
-- ---------------------------------------------------------------------------
create or replace function public.begin_submit(p_job uuid, p_watched boolean default true)
returns text
language plpgsql
set search_path = public
as $$
declare
  me uuid := public.app_uid();
  cap int;
  on_now boolean;
  pressed int;
  row_status text;
  row_pressed timestamptz;
begin
  if me is null or p_job is null then
    return 'gone';
  end if;
  -- The same lock as claim_next_job: one person's claims and presses one
  -- after another, until this transaction ends.
  perform pg_advisory_xact_lock(20261129, hashtext(me::text));
  select j.status, j.submitted_at into row_status, row_pressed
    from public.jobs j where j.id = p_job and j.user_id = me
    for update;
  if not found or row_status is distinct from 'applying' then
    return 'gone';
  end if;
  if row_pressed is not null then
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
  -- Everything pressed today: sent, or pressed and not (yet) confirmed.
  select count(*) into pressed
    from public.jobs j
   where j.user_id = me and j.id <> p_job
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
-- claim_next_job: 20261129060000's, with the press on the record.
-- ---------------------------------------------------------------------------
create or replace function public.claim_next_job()
returns table(id uuid, url text, apply_url text, title text, company text, ats text, score integer, tailored_resume text, description text)
language plpgsql
set search_path = public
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
  select daily_cap, auto_apply_score into cap, bar from public.search_config where search_config.user_id = me;
  select count(*) filter (where applied_at::date = current_date),
         count(*) filter (where applied_at::date = current_date or submitted_at::date = current_date or jobs.status = 'applying')
    into done, counted
    from public.jobs
   where jobs.user_id = me and (applied_at::date = current_date or submitted_at::date = current_date or jobs.status = 'applying');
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
    where j.user_id = me and j.status = 'queued' and j.attempts < 3 and j.submitted_at is null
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

-- ---------------------------------------------------------------------------
-- The press in the event log, where there is one (20261128090000).
-- ---------------------------------------------------------------------------
do $do$
begin
  if to_regclass('public.job_events') is null then
    return;
  end if;
  alter table public.job_events drop constraint if exists job_events_kind_check;
  alter table public.job_events add constraint job_events_kind_check
    check (kind in ('qualified', 'attempted', 'submitting', 'sent', 'waiting', 'confirmed', 'interview', 'offer', 'rejected'));
  create or replace function public.jobs_record_event()
  returns trigger
  language plpgsql
  security definer
  set search_path = public
  as $f$
  declare
    k text;
  begin
    if tg_op = 'INSERT' or new.status is distinct from old.status then
      k := case new.status
        when 'queued' then 'qualified'
        when 'applying' then 'attempted'
        when 'applied' then 'sent'
        when 'needs_help' then 'waiting'
        when 'interview' then 'interview'
        when 'offer' then 'offer'
        when 'rejected' then 'rejected'
      end;
      if k is not null then
        insert into public.job_events (user_id, job_id, kind) values (new.user_id, new.id, k);
      end if;
    end if;
    if new.submitted_at is not null and (tg_op = 'INSERT' or old.submitted_at is distinct from new.submitted_at) then
      insert into public.job_events (user_id, job_id, kind, at) values (new.user_id, new.id, 'submitting', new.submitted_at);
    end if;
    if new.confirmed_at is not null and (tg_op = 'INSERT' or old.confirmed_at is null) then
      insert into public.job_events (user_id, job_id, kind, at) values (new.user_id, new.id, 'confirmed', new.confirmed_at);
    end if;
    return null;
  end;
  $f$;
  revoke all on function public.jobs_record_event() from public, anon, authenticated;
  drop trigger if exists trg_jobs_record_event on public.jobs;
  create trigger trg_jobs_record_event after insert or update of status, confirmed_at, submitted_at on public.jobs
    for each row execute function public.jobs_record_event();
end
$do$;
