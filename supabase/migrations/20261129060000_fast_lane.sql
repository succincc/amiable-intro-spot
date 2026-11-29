-- ============================================================================
-- The fast lane: a genuinely fresh, strongly qualified posting is taken
-- before the backlog.
--
-- Measured before this (scorecard, 7 days): fresh postings (put up at most
-- 72 h before they were found) went from discovery to submission in a median
-- 5 h, the backlog in 9 h. claim_next_job handed out the highest score of the
-- whole queue, so a posting put up this morning waited behind every older
-- posting that scored a point above it.
--
-- claim_next_job, as redefined here. Every condition it had stays: the
-- caller's own rows only, status queued, fewer than three attempts, nothing
-- once today's sends reach the person's daily_cap, one row locked and skipped
-- by any other caller (each posting is taken once). What changes is the order:
--
--   1. the fast lane first: posted within the last 48 hours and scored at or
--      above the person's own auto_apply_score (their bar, read, never
--      changed), highest score first;
--   2. then the backlog, highest score first, as before.
--
-- So that the backlog is never starved by a steady stream of fresh postings,
-- one claim in four goes to the backlog first: when the person's sends today
-- stand at 3, 7, 11, ... (done % 4 = 3) the two tiers swap places. Either tier
-- falls through to the other when it is empty, so nothing waits for nothing.
-- The same rule is in fastlane.mjs (backlogTurn), which the applier's portal
-- lanes follow; unit.mjs checks the two agree on it.
--
-- And the cap is held exactly. Sends today were counted, but not the
-- postings other workers already had in hand: at one short of the cap, every
-- worker of every lane could claim at once and each send, the cap passed by
-- as many as were working. The postings in hand now count against the cap
-- too, and one person's claims are taken one after another (a lock held for
-- the length of the claim, a few milliseconds), so two claims cannot both
-- read the same count. Other people's claims are not held up by it.
--
-- A function body only: no table, no row and no setting changes.
-- ============================================================================

set lock_timeout = '5s';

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
  counted int; -- sent today, and in hand now
  backlog_turn boolean;
begin
  if me is null then
    return;
  end if;
  -- One person's claims one at a time, until this claim's transaction ends.
  perform pg_advisory_xact_lock(20261129, hashtext(me::text));
  select daily_cap, auto_apply_score into cap, bar from public.search_config where search_config.user_id = me;
  -- Sent today, and what other workers have in hand (each may yet be sent),
  -- read in one statement: read in two, a send landing between them was
  -- counted in neither, and the cap was passed by one (the race test).
  select count(*) filter (where applied_at::date = current_date),
         count(*) filter (where applied_at::date = current_date or jobs.status = 'applying')
    into done, counted
    from public.jobs
   where jobs.user_id = me and (applied_at::date = current_date or jobs.status = 'applying');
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
    where j.user_id = me and j.status = 'queued' and j.attempts < 3
    order by
      -- 0 for the tier that goes first this claim, 1 for the other.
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
