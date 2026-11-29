-- ============================================================================
-- An application whose sending is uncertain is held by the database itself,
-- and is sent again only by the person, on purpose, after a warning.
--
-- 29 postings were filed before the press was written down
-- (jobs.submitted_at, migration 20261129090000) as sent and unconfirmed, or
-- with a note that says the page left the form after Submit ("page is
-- loaded"), or that they are never to be sent again. Their submitted_at is
-- empty, so until now only the engine's own reading of the note kept them
-- from being claimed or put back in the queue; a panel button that set one
-- to "queued" (the dashboard's "done", the jobs page's "queue") did put it
-- back, with help_reason still "unconfirmed".
--
-- What this adds:
--
--   jobs.send_hold, jobs.send_hold_at
--       'uncertain': whether this application reached the employer is not
--       known. Set here for those 29 (the rows uncertain.mjs lists), and
--       from now on by the database on every posting filed as sent and
--       unconfirmed or interrupted. Held, a posting is never claimed, never
--       pressed, and never moved back to new, review, queued or applying by
--       any update; and the hold comes off only by reconsider_posting
--       below. The same goes for a posting whose help_reason is
--       "unconfirmed" or "interrupted", held or not.
--
--   reconsider_posting(job, confirm)
--       The person's own decision about one of their postings, with their
--       own session. A posting never pressed (parked on a question, a human
--       check, a sign-in...) goes back to the queue. One whose sending is
--       uncertain (held, Submit pressed, unconfirmed, interrupted, or a
--       note that says it may have been pressed) is answered first with a
--       warning and nothing changed: how many confirmation emails are on
--       file for this posting, how many more from this employer, and when
--       Submit was pressed. Only with confirm = true does it go back, the
--       press and the hold taken off, and the decision kept
--       (posting_reconsiderations). A posting the employer confirmed, or
--       one already sent, is never put back.
--
--   claim_next_job, begin_submit: 20261129090000's, and a held posting is
--       never handed out nor pressed.
--
--   posting_reconsiderations: what was decided, when, and what the record
--       said at that moment (each person's own rows).
--
-- Applying this: send_hold set on the rows above (their updated_at moves);
-- no posting changes status, nothing is sent, nothing is resent.
-- ============================================================================

set lock_timeout = '5s';

alter table public.jobs add column if not exists send_hold text;
alter table public.jobs add column if not exists send_hold_at timestamptz;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'jobs_send_hold_check' and conrelid = 'public.jobs'::regclass) then
    alter table public.jobs add constraint jobs_send_hold_check check (send_hold is null or send_hold in ('uncertain'));
  end if;
end $$;
comment on column public.jobs.send_hold is
  'uncertain: whether this application reached the employer is not known. Never claimed, pressed or requeued; only reconsider_posting (the person, on purpose) takes it off.';

-- ---------------------------------------------------------------------------
-- The hold, at every update.
-- ---------------------------------------------------------------------------
create or replace function public.jobs_hold_submitted()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  release boolean := coalesce(current_setting('app.release_hold', true), '') = 'on';
begin
  -- Filed as sent and unconfirmed, or interrupted: held from now on.
  if new.send_hold is null and old.send_hold is null
     and new.help_reason in ('unconfirmed', 'interrupted')
     and new.help_reason is distinct from old.help_reason then
    new.send_hold := 'uncertain';
    new.send_hold_at := now();
  end if;
  -- A hold comes off only by the person's own reconsider_posting.
  if old.send_hold is not null and new.send_hold is null and not release then
    new.send_hold := old.send_hold;
    new.send_hold_at := old.send_hold_at;
  end if;
  if new.status in ('new', 'review', 'queued', 'applying')
     and new.status is distinct from old.status
     and not release
     and ((old.submitted_at is not null and new.submitted_at is not null)
          or new.send_hold is not null
          or old.help_reason in ('unconfirmed', 'interrupted')) then
    -- Left where it was: whatever asked for this may not send it again.
    -- (Clearing submitted_at in the same update still sends one again on
    -- purpose where nothing else holds it: a press the form itself refused.)
    new.status := old.status;
    new.help_reason := old.help_reason;
    new.attempts := old.attempts;
  end if;
  return new;
end;
$$;
revoke all on function public.jobs_hold_submitted() from public, anon, authenticated;

drop trigger if exists trg_submitted_hold on public.jobs;
create trigger trg_submitted_hold before update on public.jobs
  for each row execute function public.jobs_hold_submitted();

-- The 29, and any other posting of the same kinds: the rows uncertain.mjs
-- lists (help_reason unconfirmed, or a note saying the page left the form
-- after Submit, or that it is never to be sent again).
update public.jobs
   set send_hold = 'uncertain', send_hold_at = now()
 where send_hold is null
   and (help_reason = 'unconfirmed'
        or last_error ilike '%page is loaded%'
        or last_error ilike '%never sent again%');

-- ---------------------------------------------------------------------------
-- What the person decided.
-- ---------------------------------------------------------------------------
create table if not exists public.posting_reconsiderations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default public.app_uid() references auth.users (id) on delete cascade,
  job_id uuid not null,
  at timestamptz not null default now(),
  uncertain boolean not null,
  before_status text,
  before_help_reason text,
  before_note text,
  submitted_at timestamptz,
  confirmations_for_posting integer not null default 0,
  confirmations_from_employer integer not null default 0
);
create index if not exists posting_reconsiderations_user_job on public.posting_reconsiderations (user_id, job_id);
alter table public.posting_reconsiderations enable row level security;
drop policy if exists own_rows on public.posting_reconsiderations;
create policy own_rows on public.posting_reconsiderations for select to authenticated
  using (user_id = (select public.app_uid()) and (select public.is_active_member()));
revoke all on public.posting_reconsiderations from anon;
grant select on public.posting_reconsiderations to authenticated;
grant all on public.posting_reconsiderations to service_role;

-- ---------------------------------------------------------------------------
-- reconsider_posting: one posting, the person's own, on purpose.
-- ---------------------------------------------------------------------------
create or replace function public.reconsider_posting(p_job uuid, p_confirm boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := public.app_uid();
  j record;
  uncertain boolean;
  linked integer := 0;
  loose integer := 0;
  pressed timestamptz;
  firm text;
  word text;
  info jsonb;
begin
  if me is null or p_job is null or not public.is_active_member() then
    return jsonb_build_object('state', 'gone');
  end if;
  -- The same lock as claim_next_job and begin_submit.
  perform pg_advisory_xact_lock(20261129, hashtext(me::text));
  select * into j from public.jobs where id = p_job and user_id = me for update;
  if not found then
    return jsonb_build_object('state', 'gone');
  end if;
  if j.applied_at is not null or j.confirmed_at is not null or j.status in ('applied', 'interview', 'offer', 'rejected') then
    return jsonb_build_object('state', 'refused', 'reason', 'sent');
  end if;
  if j.status in ('queued', 'applying') then
    return jsonb_build_object('state', 'refused', 'reason', j.status);
  end if;
  uncertain := j.send_hold is not null or j.submitted_at is not null
    or j.help_reason in ('unconfirmed', 'interrupted', 'submitting')
    or public.note_says_pressed(j.last_error);
  -- What the employer said: confirmations linked to this posting, and
  -- those from its employer linked to none (matched by the employer's name).
  select count(*) into linked from public.emails e
   where e.user_id = me and e.job_id = p_job and e.direction = 'in' and e.category = 'confirmation';
  firm := public.question_firm(j.company);
  word := split_part(firm, ' ', 1);
  if length(word) >= 3 then
    select count(*) into loose from public.emails e
     where e.user_id = me and e.job_id is null and e.direction = 'in' and e.category = 'confirmation'
       and strpos(lower(coalesce(e.from_addr, '') || ' ' || coalesce(e.subject, '') || ' ' || coalesce(e.snippet, '')), word) > 0;
  end if;
  pressed := j.submitted_at;
  if pressed is null and to_regclass('public.job_events') is not null then
    execute 'select min(at) from public.job_events where job_id = $1 and kind = ''submitting''' into pressed using p_job;
  end if;
  info := jsonb_build_object(
    'uncertain', uncertain,
    'held', j.send_hold is not null,
    'helpReason', j.help_reason,
    'pressedAt', pressed,
    'confirmationsForPosting', linked,
    'confirmationsFromEmployer', loose);
  if uncertain and p_confirm is not true then
    return info || jsonb_build_object('state', 'warning');
  end if;
  insert into public.posting_reconsiderations (user_id, job_id, uncertain, before_status, before_help_reason, before_note, submitted_at,
                                               confirmations_for_posting, confirmations_from_employer)
  values (me, p_job, uncertain, j.status, j.help_reason, left(j.last_error, 600), pressed, linked, loose);
  perform set_config('app.release_hold', 'on', true);
  update public.jobs
     set status = 'queued', help_reason = null, attempts = 0,
         submitted_at = null, send_hold = null, send_hold_at = null,
         last_error = case when uncertain
                           then 'Offered again by the person, after the warning that it may have been sent before.'
                           else last_error end,
         updated_at = now()
   where id = p_job and user_id = me;
  perform set_config('app.release_hold', 'off', true);
  return info || jsonb_build_object('state', 'requeued');
end;
$$;
revoke all on function public.reconsider_posting(uuid, boolean) from public, anon;
grant execute on function public.reconsider_posting(uuid, boolean) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- begin_submit: 20261129090000's, and a held posting is never pressed.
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
-- claim_next_job: 20261129090000's, and a held posting is never handed out.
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
