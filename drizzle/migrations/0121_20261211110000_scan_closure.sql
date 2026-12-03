-- ============================================================================
-- asr/life (3 Dec 2026): closure of the deep scan of 0949b97 (six findings).
-- Follows 20261208110000 (engine identity), 20261209100000 (trusted evidence)
-- and 20261210100000; it needs the second (ap_trusted_writer).
--
-- The shared root, once more: a privileged step trusted something a member's
-- own session can write. Trusted evidence closed that for what was SENT; three
-- things were still a member's to write and still moved something:
--
--   1. jobs.score. A member's own session could set a score on a posting of
--      theirs that was waiting on its score; route_scored_job then queued it,
--      the score ordered the claim and opened the fast lane. A score is the
--      scorer's reading of the posting, not the person's word.
--        - score, score_reason, scored_at and fit_rank are written by a trusted
--          writer only (the engine, the panel's server); a member's own
--          session neither sets nor changes them, and adds a posting unscored;
--        - route_scored_job routes only for a trusted writer.
--      The person's own controls are untouched: add a posting, queue again,
--      set aside, "I applied". The panel's "score now" runs on the server for
--      the signed-in, active person (engine.functions.ts), as mail sync does.
--
--   2. assessments. A member's own session could write any column of their
--      assessment rows: who may complete it (executor), what the employer
--      permits (ai_stance, delegation, permission_evidence), that the
--      provider's page showed it complete, that the application was resumed.
--      A member's own session now does two things only: says "I did it"
--      (completed, by "person") or "not needed" (expired). It records no
--      assessment, and changes nothing else on one. Saying "done" resumes no
--      application: the panel's function no longer does (assessagent.server.ts),
--      and the engine resumes only on its own evidence.
--
--   3 and 4 (retained from the scan of 6c993ac): closed by 20261209100000's
--      BEFORE triggers, which a reader of row level security alone does not
--      see. Said here as policies too, where a policy can say it: mail and
--      submission evidence are INSERTED by a trusted writer only (restrictive
--      policies; the triggers stay and still decide updates, which a policy
--      cannot compare column by column).
--
--   5 and 6 are in the panel's server functions (calling.functions.ts): no
--      database change; every table they touch already requires an active
--      member in its row level security.
--
-- Not done on purpose: column-level REVOKE on the trusted columns. The engine
-- signs in through the same API role (authenticated) as a member, so a column
-- taken from that role is taken from the engine. Identity, not role, tells
-- them apart: ap_trusted_writer().
--
-- Additive and idempotent: three functions, two triggers, three restrictive
-- policies, route_scored_job replaced with one added condition. No table,
-- column or row changes; nothing granted to anon; no dynamic SQL. The engine
-- is unchanged by it and works without it.
-- ============================================================================

set lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- 1. Scores are the scorer's.
create or replace function public.jobs_score_trusted_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if public.ap_trusted_writer() then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.score is not null or new.fit_rank is not null or new.scored_at is not null or new.score_reason is not null then
      raise exception 'a posting is added unscored: the score is the scorer''s' using errcode = '42501';
    end if;
    return new;
  end if;
  if new.score is distinct from old.score or new.fit_rank is distinct from old.fit_rank
     or new.scored_at is distinct from old.scored_at or new.score_reason is distinct from old.score_reason then
    raise exception 'a posting''s score is given by the scorer only' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function public.jobs_score_trusted_guard() from public, anon, authenticated;

drop trigger if exists trg_zz_jobs_score_trusted on public.jobs;
create trigger trg_zz_jobs_score_trusted
  before insert or update on public.jobs
  for each row execute function public.jobs_score_trusted_guard();

-- 20261209100000's body, with one condition added: a score routes only when a
-- trusted writer gave it.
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
  if not public.ap_trusted_writer() then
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
-- 2. An assessment's record is the mailbox's and the engine's; the person says
-- only "I did it" or "not needed".
create or replace function public.assessments_trusted_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  -- What the person's own word may touch; every other column stays as it was.
  theirs constant text[] := array['status', 'completed_at', 'completed_by', 'closed_reason', 'updated_at'];
begin
  if public.ap_trusted_writer() then
    return new;
  end if;
  if tg_op = 'INSERT' then
    raise exception 'an assessment is recorded from the mailbox and the engine only' using errcode = '42501';
  end if;
  if (pg_catalog.to_jsonb(new) - theirs) is distinct from (pg_catalog.to_jsonb(old) - theirs) then
    raise exception 'an assessment''s permissions, executor, evidence and links are the engine''s record' using errcode = '42501';
  end if;
  if new.status is distinct from old.status then
    if old.status = 'completed' or new.status not in ('completed', 'expired') then
      raise exception 'the person says an assessment is done or not needed, nothing else' using errcode = '42501';
    end if;
  end if;
  -- Done by the person's word is recorded as the person's word, never as the provider's or the engine's.
  if new.completed_by is distinct from old.completed_by and new.completed_by is distinct from 'person' then
    raise exception 'who completed an assessment is recorded as the person only on the person''s word' using errcode = '42501';
  end if;
  if new.status = 'completed' and old.status is distinct from 'completed' and new.completed_by is distinct from 'person' then
    raise exception 'who completed an assessment is recorded as the person only on the person''s word' using errcode = '42501';
  end if;
  if new.closed_reason is distinct from old.closed_reason and new.closed_reason is distinct from 'not_needed' then
    raise exception 'the person closes an assessment only as not needed' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function public.assessments_trusted_guard() from public, anon, authenticated;

drop trigger if exists trg_zz_assessments_trusted on public.assessments;
create trigger trg_zz_assessments_trusted
  before insert or update on public.assessments
  for each row execute function public.assessments_trusted_guard();

-- ---------------------------------------------------------------------------
-- 3 and 4. What the BEFORE triggers of 20261209100000 already refuse, said as
-- row level security as well (restrictive: every permissive policy still has
-- to pass, and this one too). The caller's identity is asked once a statement;
-- the row is still the caller's own person's, as in every policy here.
drop policy if exists trusted_insert on public.emails;
create policy trusted_insert on public.emails
  as restrictive for insert to authenticated
  with check (user_id = (select public.app_uid()) and (select public.ap_trusted_writer()));

drop policy if exists trusted_insert on public.application_evidence;
create policy trusted_insert on public.application_evidence
  as restrictive for insert to authenticated
  with check (user_id = (select public.app_uid()) and (select public.ap_trusted_writer()));

drop policy if exists trusted_insert on public.assessments;
create policy trusted_insert on public.assessments
  as restrictive for insert to authenticated
  with check (user_id = (select public.app_uid()) and (select public.ap_trusted_writer()));

comment on function public.jobs_score_trusted_guard() is
  'A posting''s score, its reason, when it was scored and its rank are written by a trusted writer only (ap_trusted_writer); a member''s own session adds a posting unscored and never changes a score.';
comment on function public.assessments_trusted_guard() is
  'A member''s own session records no assessment and changes only its own word on one: completed by the person, or not needed. Permissions, executor, evidence, links and resumption are the engine''s record.';
