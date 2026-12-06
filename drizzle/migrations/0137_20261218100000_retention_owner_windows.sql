-- ============================================================================
-- Retention by the owner's windows (owner, 6 Dec 2026: "yes, especially if
-- it's older than 30d the posting too"): postings nobody applied to are let go
--   * closed, skipped or failed, and untouched for 14 days;
--   * any of them, queued and waiting ones too, whose posting is over 30 days
--     old (applying takes only the last 14 days, so none of these is ever sent).
--
-- retention_apply(step => 'prune') does it, at most max_rows rows a call, owner
-- only, like 'thin' and 'delete' (20261128030000_storage_and_retention.sql).
--
-- Never touched: anything applied to, confirmed, tried even once, pressed or
-- perhaps pressed (submitted_at, confirm_state, an 'error' or 'unconfirmed' stop),
-- being applied to now, called about, an interview, an offer or a rejection;
-- and any posting another table points at (emails, outreach, saved sign-ins,
-- interview preparation, follow-ups, assessments, notices, bookings, résumés
-- sent, application evidence, communication actions; the board's routing note
-- alone goes with it). Additive: the 'thin' and 'delete' steps are as they were.
-- ============================================================================

set lock_timeout = '5s';

create or replace function public.retention_prunable(j public.jobs)
returns boolean
language sql
stable
set search_path = public
as $$
  select j.status in ('new', 'review', 'queued', 'skipped', 'failed', 'needs_help')
     and j.applied_at is null
     and j.confirmed_at is null
     and j.submitted_at is null
     and j.confirm_state is null
     and j.call_at is null
     and j.call_state is null
     and coalesce(j.attempts, 0) = 0
     and coalesce(j.help_reason, '') not in ('error', 'unconfirmed')
     and j.found_at < now() - interval '14 days'
     and (
       (j.status in ('skipped', 'failed') and coalesce(j.updated_at, j.found_at) < now() - interval '14 days')
        or coalesce(j.posted_at, j.found_at) < now() - interval '30 days'
     )
$$;

-- Pointed at by nothing: emails, outreach and saved sign-ins (retention_unreferenced), and every other table whose
-- foreign key names the posting. Each is read only where this database has it (a plpgsql statement is planned when it
-- runs, so a table this database lacks is never touched); no statement is put together. The board's routing note
-- (board_routes, on delete cascade) goes with its posting.
create or replace function public.retention_unreferenced_all(job uuid)
returns boolean
language plpgsql
stable
set search_path = public
as $$
begin
  if not public.retention_unreferenced(job) then return false; end if;
  if to_regclass('public.interview_prep') is not null then
    if exists (select 1 from public.interview_prep where job_id = job) then return false; end if;
  end if;
  if to_regclass('public.followups') is not null then
    if exists (select 1 from public.followups where job_id = job) then return false; end if;
  end if;
  if to_regclass('public.assessments') is not null then
    if exists (select 1 from public.assessments where job_id = job) then return false; end if;
  end if;
  if to_regclass('public.urgent_notices') is not null then
    if exists (select 1 from public.urgent_notices where job_id = job) then return false; end if;
  end if;
  if to_regclass('public.booking_requests') is not null then
    if exists (select 1 from public.booking_requests where job_id = job) then return false; end if;
  end if;
  if to_regclass('public.resume_submissions') is not null then
    if exists (select 1 from public.resume_submissions where job_id = job) then return false; end if;
  end if;
  if to_regclass('public.application_evidence') is not null then
    if exists (select 1 from public.application_evidence where job_id = job) then return false; end if;
  end if;
  if to_regclass('public.communication_actions') is not null then
    if exists (select 1 from public.communication_actions where job_id = job) then return false; end if;
  end if;
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'assessments' and column_name = 'queued_job_id') then
    if exists (select 1 from public.assessments where queued_job_id = job) then return false; end if;
  end if;
  return true;
end;
$$;

revoke all on function public.retention_prunable(public.jobs) from public, anon, authenticated;
revoke all on function public.retention_unreferenced_all(uuid) from public, anon, authenticated;

create or replace function public.retention_apply(step text, max_rows integer default 2000)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  n integer := 0;
  lim integer := least(greatest(coalesce(max_rows, 2000), 1), 5000);
begin
  if not public.is_app_owner() then
    raise exception 'owner only';
  end if;
  if step = 'thin' then
    with pick as (
      select j.id from public.jobs j
      where public.retention_eligible(j, 'thin')
        and (j.description is not null or j.tailored_resume is not null)
      limit lim
    )
     update public.jobs set description = null, tailored_resume = null
    where id in (select id from pick);
    get diagnostics n = row_count;
  elsif step = 'delete' then
    with pick as (
      select j.id from public.jobs j
      where public.retention_eligible(j, 'delete') and public.retention_unreferenced(j.id)
      limit lim
    )
    delete from public.jobs where id in (select id from pick);
    get diagnostics n = row_count;
  elsif step = 'prune' then
    with pick as (
      select j.id from public.jobs j
      where public.retention_prunable(j) and public.retention_unreferenced_all(j.id)
      limit lim
    )
    delete from public.jobs where id in (select id from pick);
    get diagnostics n = row_count;
  else
    raise exception 'step is thin, delete or prune';
  end if;
  return jsonb_build_object('step', step, 'rows', n);
end;
$$;
-- create or replace keeps the function's existing grants (authenticated: owner-checked inside).
