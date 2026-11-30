-- Approved by the owner on 30 Nov 2026 (Operation Stress Test, final
-- completion: "prepare and activate the opportunity-ranking migration after
-- independently certifying" the safeguards). Certified on the production
-- structure: fitrank.test.sql, the load test and the scenarios with it applied.
--
-- Opportunity ranking: among postings already cleared to apply, the claim
-- takes first the one the person fits best. jobs.fit_rank (nullable) is
-- fitrank.mjs's adjustment to the scorer's 1-10 rating, written by
-- fitwrite.mjs for queued postings only; it ORDERS ONLY. Nothing here queues,
-- skips or holds a posting.
--
-- claim_next_job is 20261130170000's, byte for byte, apart from one line of
-- its ORDER BY:
--   before: j.score desc nulls last, j.found_at asc
--   after:  coalesce(j.score, 0) + coalesce(j.fit_rank, 0) desc, j.found_at asc
-- Every safeguard is as it was: the per-person advisory lock, the day's cap
-- (pressed today, unconfirmed and in hand counted; by_hand left out), the
-- fresh/backlog alternation (still by the rating against the bar), queued
-- only, fewer than 3 attempts, never a posting pressed (submitted_at) or
-- held (send_hold), FOR UPDATE SKIP LOCKED, one posting a call.
-- begin_submit is not touched.
--
-- With fit_rank null everywhere (before the writer runs, or with it off) the
-- order is the rating's, as before (a posting without a rating sorts with 0
-- rather than after every rating; a queued posting always has one).
--
-- Idempotent: the column and its bound are added only where missing; the
-- function is replaced whole.

alter table public.jobs add column if not exists fit_rank real;

-- A bound, so no writer can make the adjustment outweigh the rating itself.
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'jobs_fit_rank_bound' and conrelid = 'public.jobs'::regclass) then
    alter table public.jobs add constraint jobs_fit_rank_bound check (fit_rank is null or (fit_rank >= -5 and fit_rank <= 5)) not valid;
    alter table public.jobs validate constraint jobs_fit_rank_bound;
  end if;
end $$;

comment on column public.jobs.fit_rank is 'fitrank.mjs adjustment to score (points of the 1-10 rating, -5..5); orders the claim only (claim_next_job). Written for queued postings by fitwrite.mjs.';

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
      coalesce(j.score, 0) + coalesce(j.fit_rank, 0) desc, j.found_at asc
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
