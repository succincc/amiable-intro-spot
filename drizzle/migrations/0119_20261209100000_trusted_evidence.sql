-- Trusted evidence (2 Dec 2026, deep scan of 6c993ac: C2 application
-- confirmation integrity, C3 scoring and queue integrity, and the retained
-- booking warning lov_finding_77fdff5770e402a1).
--
-- The shared root: privileged triggers and functions trusted columns a
-- member can write under row-level security (own_rows is FOR ALL). A
-- member's own write could insert a "confirmation" mail and so confirm an
-- application (sync_job_from_email), re-fire that trigger on a mail already
-- filed (UPDATE OF category with the same value), backdate or clear
-- applied_at / submitted_at (the day's count and the never-resend rule),
-- clear send_hold, move an application out of applied, set a score on a job
-- set aside for its place and have route_scored_job queue it, insert
-- submission evidence, or walk a booking to booked.
--
-- The model: who is writing, by the caller's identity (auth.uid()), never by
-- a column the caller wrote.
--   trusted = a direct database session (migrations, the SQL editor, cron:
--             not the API's own login, authenticator), or
--             no signed-in caller (the service role: the panel's server
--             paths that ingest Gmail and receipts, cron; the SQL editor), or
--             the owner's login (the engine before the cut-over, acting for
--             a person by x-act-as), or a listed engine login (is_engine(),
--             migration 20261208110000, which this one follows).
--   a member's own session (the browser, or a panel function on the
--   member's session) is not trusted, also inside a SECURITY DEFINER
--   function it calls: auth.uid() is the member there too.
-- A member keeps every manual control the panel gives: read state and
-- replies on mail; skip, review and queue again an application not sent;
-- "I applied in my own browser" (needs_help -> applied, stamped now);
-- discovery and scoring of postings not sent; stopping a booking.
--
-- Residual, documented: the owner's own panel session is trusted (it is the
-- engine's login until the cut-over, docs/ENGINE-CREDENTIALS.md step 3).
--
-- Additive and idempotent: one function, four guard triggers (named to run
-- after every other BEFORE trigger), the mail trigger re-created with a WHEN,
-- route_scored_job replaced with one added condition. No table, column or
-- row changes. Engine code is unchanged by it and works without it.

set lock_timeout = '5s';

create or replace function public.ap_trusted_writer()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select session_user::text <> 'authenticator'
      or auth.uid() is null
      or exists (select 1 from public.app_owner o where o.user_id = auth.uid())
      or public.is_engine()
$$;
revoke all on function public.ap_trusted_writer() from public, anon;
grant execute on function public.ap_trusted_writer() to authenticated, service_role;
comment on function public.ap_trusted_writer() is
  'Whether the caller may write trusted evidence: a direct database session, no signed-in caller (service role), the owner''s login, or a listed engine. A member''s own session through the API never.';

-- ---------------------------------------------------------------------------
-- C2: mail. Rows come from the mailbox (service role) or the engine; a member
-- changes only how they read and answer it.
create or replace function public.emails_trusted_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if public.ap_trusted_writer() then
    return new;
  end if;
  if tg_op = 'INSERT' then
    raise exception 'mail is recorded from the mailbox only' using errcode = '42501';
  end if;
  if new.user_id is distinct from old.user_id or new.message_id is distinct from old.message_id
     or new.thread_id is distinct from old.thread_id or new.from_addr is distinct from old.from_addr
     or new.to_addr is distinct from old.to_addr or new.subject is distinct from old.subject
     or new.snippet is distinct from old.snippet or new.body is distinct from old.body
     or new.received_at is distinct from old.received_at or new.direction is distinct from old.direction
     or new.category is distinct from old.category or new.kind is distinct from old.kind
     or new.job_id is distinct from old.job_id or new.confidence is distinct from old.confidence
     or new.classify_why is distinct from old.classify_why or new.created_at is distinct from old.created_at then
    raise exception 'a message''s content and filing come from the mailbox and the engine only' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function public.emails_trusted_guard() from public, anon, authenticated;

drop trigger if exists trg_zz_emails_trusted on public.emails;
create trigger trg_zz_emails_trusted
  before insert or update on public.emails
  for each row execute function public.emails_trusted_guard();

-- The status a mail moves is moved only for a trusted writer: a member's
-- "update emails set category = category" no longer replays it.
drop trigger if exists trg_sync_job_from_email on public.emails;
create trigger trg_sync_job_from_email
  after insert or update of category, kind, job_id on public.emails
  for each row when (public.ap_trusted_writer())
  execute function public.sync_job_from_email();

-- Submission evidence is the engine's record.
create or replace function public.evidence_trusted_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if public.ap_trusted_writer() then
    return new;
  end if;
  raise exception 'submission evidence is recorded by the engine only' using errcode = '42501';
end $$;
revoke all on function public.evidence_trusted_guard() from public, anon, authenticated;

drop trigger if exists trg_zz_evidence_trusted on public.application_evidence;
create trigger trg_zz_evidence_trusted
  before insert or update on public.application_evidence
  for each row execute function public.evidence_trusted_guard();

-- ---------------------------------------------------------------------------
-- C3: jobs. What was sent, when, with what confidence and evidence, and the
-- claim are the engine's; a member moves only what was not sent.
create or replace function public.jobs_trusted_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  sent constant text[] := array['applying', 'applied', 'interview', 'offer', 'rejected'];
begin
  if public.ap_trusted_writer() then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.status = any (sent) or new.applied_at is not null or new.submitted_at is not null
       or new.confirmed_at is not null or coalesce(new.confirm_state, 'pending') <> 'pending'
       or new.send_hold is not null or new.submit_confidence is not null or coalesce(new.attempts, 0) <> 0 then
      raise exception 'a posting starts unsent' using errcode = '42501';
    end if;
    return new;
  end if;
  if new.user_id is distinct from old.user_id then
    raise exception 'a posting keeps its person' using errcode = '42501';
  end if;
  -- "I applied in my own browser" (journey.server.ts): needs_help -> applied, never pressed by the
  -- engine, stamped now, waiting for a receipt. Nothing else of the sent state is a member's.
  if new.status = 'applied' and old.status = 'needs_help' and old.submitted_at is null and old.applied_at is null
     and new.applied_at between now() - interval '10 minutes' and now() + interval '1 minute'
     and (new.submitted_at is null or new.submitted_at between now() - interval '10 minutes' and now() + interval '1 minute')
     and coalesce(new.confirm_state, 'pending') = 'pending' and new.confirmed_at is null
     and new.send_hold is not distinct from old.send_hold and new.submit_confidence is not distinct from old.submit_confidence
     and new.attempts is not distinct from old.attempts then
    return new;
  end if;
  if old.status = any (sent) and new.status is distinct from old.status then
    raise exception 'an application sent or being sent keeps its state' using errcode = '42501';
  end if;
  if new.status = any (sent) and new.status is distinct from old.status then
    raise exception 'only the engine sends, and only mail moves an outcome' using errcode = '42501';
  end if;
  -- The person's own reconsider_posting (security definer, after its warning) takes a hold
  -- off and the press with it, queued again: app.release_hold, which only it sets.
  if coalesce(current_setting('app.release_hold', true), '') = 'on' and new.status = 'queued'
     and new.submitted_at is null and new.send_hold is null and new.attempts = 0
     and new.applied_at is not distinct from old.applied_at and new.confirmed_at is not distinct from old.confirmed_at
     and new.confirm_state is not distinct from old.confirm_state and new.submit_confidence is not distinct from old.submit_confidence then
    return new;
  end if;
  if new.applied_at is distinct from old.applied_at or new.submitted_at is distinct from old.submitted_at
     or new.confirmed_at is distinct from old.confirmed_at or new.confirm_state is distinct from old.confirm_state
     or new.send_hold is distinct from old.send_hold or new.submit_confidence is distinct from old.submit_confidence then
    raise exception 'when and how an application was sent is the engine''s record' using errcode = '42501';
  end if;
  -- Attempts only go back to none, with the posting queued again (reconsider), never up.
  if new.attempts is distinct from old.attempts and not (new.attempts = 0 and new.status = 'queued') then
    raise exception 'attempts are counted by the engine' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function public.jobs_trusted_guard() from public, anon, authenticated;

drop trigger if exists trg_zz_jobs_trusted on public.jobs;
create trigger trg_zz_jobs_trusted
  before insert or update on public.jobs
  for each row execute function public.jobs_trusted_guard();

-- A score routes only a posting that is waiting on its score: never one sent or
-- being sent, one waiting for the person, or one set aside for anything but its
-- score (a place out of range, a rule, the person's own pass). Its body as
-- 20261127070000 left it, with that one condition added.
create or replace function public.route_scored_job()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  cfg record;
begin
  if new.score is null or new.score is not distinct from old.score then
    return new;
  end if;
  if not (old.status in ('new', 'review', 'queued')
          or (old.status = 'skipped' and (old.skip_reason is null or old.skip_reason = 'score below review threshold'))) then
    return new;
  end if;
  -- The thresholds of whoever the posting belongs to.
  select * into cfg from public.search_config where user_id = new.user_id;
  if not found then
    return new;
  end if;
  if new.score >= cfg.auto_apply_score then
    new.status := 'queued';
  elsif new.score >= cfg.review_score then
    new.status := 'review';
  else
    new.status := 'skipped';
    new.skip_reason := coalesce(new.skip_reason, 'score below review threshold');
  end if;
  new.updated_at := now();
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- The retained booking warning: the steps (BK001, 20261208120000) are kept as
-- they are; a member's own write additionally never takes a step but stopping
-- or cancelling, and never chooses the time or records the press.
create or replace function public.booking_trusted_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if public.ap_trusted_writer() then
    return new;
  end if;
  if tg_op = 'UPDATE' then
    if new.state is distinct from old.state and new.state not in ('stopped', 'cancelled') then
      raise exception 'a booking is taken one step at a time by the engine only' using errcode = 'BK001';
    end if;
    if new.slot_start is distinct from old.slot_start or new.slot_end is distinct from old.slot_end
       or new.pressed_at is distinct from old.pressed_at then
      raise exception 'the time and the press of a booking are the engine''s' using errcode = 'BK001';
    end if;
  end if;
  return new;
end $$;
revoke all on function public.booking_trusted_guard() from public, anon, authenticated;

drop trigger if exists trg_zz_booking_trusted on public.booking_requests;
create trigger trg_zz_booking_trusted
  before insert or update on public.booking_requests
  for each row execute function public.booking_trusted_guard();
