-- ============================================================================
-- Lean storage: a posting an assessment or the event log points at is kept.
--
-- compact_kind_of asked whether an email, an outreach or a saved sign-in
-- points at a posting before letting it go; assessments (060000) and
-- job_events (090000) came later and were not asked. Removing such a
-- posting would cut an assessment's link to its employer and leave events
-- pointing at nothing. Now both are asked too. Found before compaction ran.
-- ============================================================================

set lock_timeout = '5s';

create or replace function public.compact_kind_of(
  status text, skip_reason text, found_at timestamptz, applied_at timestamptz,
  confirmed_at timestamptz, attempts integer, help_reason text,
  call_at timestamptz, call_state text, text_bytes integer, job uuid)
returns text
language sql
stable
-- No SET clause: a function with one is never inlined, and this one runs for
-- every posting. Every name in it is schema-qualified; it is not a definer.
as $$
  select case
    when status = 'skipped'
         and applied_at is null and confirmed_at is null
         and coalesce(attempts, 0) = 0 and help_reason is null
         and call_at is null and call_state is null
    then case
      when coalesce(skip_reason, '') ~* '^(\d+ mi away \(limit|beyond the \d+ mi radius|[a-z]{2} is far beyond|outside the us\y|outside the united states|outside [a-z]{2}:|remote, (but only for )?residents of other states|excluded title:)'
        then case when not exists (select 1 from public.emails e where e.job_id = job)
               and not exists (select 1 from public.outreach o where o.job_id = job)
               and not exists (select 1 from public.site_accounts sa where sa.job_id = job)
               and not exists (select 1 from public.assessments a where a.job_id = job)
               and not exists (select 1 from public.job_events ev where ev.job_id = job) then 'far' end
      when coalesce(skip_reason, '') ~* '^score below' and found_at < now() - interval '21 days'
        then case when not exists (select 1 from public.emails e where e.job_id = job)
               and not exists (select 1 from public.outreach o where o.job_id = job)
               and not exists (select 1 from public.site_accounts sa where sa.job_id = job)
               and not exists (select 1 from public.assessments a where a.job_id = job)
               and not exists (select 1 from public.job_events ev where ev.job_id = job) then 'scored' end
    end
    when status in ('applied', 'rejected')
         and applied_at < now() - interval '30 days'
         and coalesce(text_bytes, 0) > 600
    then 'applied'
  end
$$;
revoke all on function public.compact_kind_of(text, text, timestamptz, timestamptz, timestamptz, integer, text, timestamptz, text, integer, uuid) from public, anon, authenticated;
