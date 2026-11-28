-- ============================================================================
-- profile.facts_at: when the person's own facts last changed.
--
-- Answers the model wrote are reused only when they are newer than the
-- person's facts (normalize.mjs withRemembered). The rule read
-- profile.updated_at, which every bookkeeping write moves too: the interview
-- holds, the health check, the derived home state. So nearly every saved
-- answer read as older than the person: measured 28 Nov, 1 reusable answer
-- loaded where 46 were saved.
--
-- facts_at moves when any column moves except the bookkeeping columns named
-- below. A column added later counts as a fact until it is named here, so
-- the rule errs toward asking the model again, never toward an answer
-- written before a fact changed.
--
-- Existing rows start at their updated_at: answers written before today's
-- last write are not trusted retroactively.
-- ============================================================================

set lock_timeout = '5s';

alter table public.profile add column if not exists facts_at timestamptz;
update public.profile set facts_at = updated_at where facts_at is null;

create or replace function public.profile_facts_at()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  bookkeeping text[] := array[
    'updated_at', 'facts_at', 'interview_holds', 'health_state', 'health_notified_at',
    'notify_moments', 'autopilot', 'auto_reply', 'create_accounts', 'follow_up',
    'daily_summary', 'calls_enabled', 'calls_min_score', 'calls_targets_only',
    'tailor_resumes', 'resume_word_count', 'resume_error', 'resume_file_path',
    'resume_file_name', 'account_recovery'];
begin
  if tg_op = 'INSERT' then
    new.facts_at := now();
  elsif (to_jsonb(new) - bookkeeping) is distinct from (to_jsonb(old) - bookkeeping) then
    new.facts_at := now();
  else
    -- Set only here: a client cannot move it back.
    new.facts_at := old.facts_at;
  end if;
  return new;
end;
$$;
revoke all on function public.profile_facts_at() from public, anon, authenticated;

drop trigger if exists trg_profile_facts_at on public.profile;
create trigger trg_profile_facts_at before insert or update on public.profile
  for each row execute function public.profile_facts_at();
