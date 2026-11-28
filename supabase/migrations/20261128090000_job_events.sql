-- ============================================================================
-- job_events: when each posting reached each step, written once and never
-- changed, so a week's figures stay what they were when the week ended
-- (a recheck rewrites jobs.updated_at; it cannot rewrite these).
--
--   qualified  queued to be applied to
--   attempted  taken in hand by an applying run
--   sent       recorded as applied
--   waiting    set out for the person (needs_help)
--   confirmed  the employer's receipt matched (confirmed_at first set)
--   interview / offer / rejected   the employer's answer
--
-- A few rows a day a person: only these steps are written, not every
-- update. Structure and a trigger only: no existing row changes.
-- ============================================================================

set lock_timeout = '5s';

create table if not exists public.job_events (
  id bigint generated always as identity primary key,
  user_id uuid not null default public.app_uid(),
  job_id uuid not null,
  kind text not null check (kind in ('qualified', 'attempted', 'sent', 'waiting', 'confirmed', 'interview', 'offer', 'rejected')),
  at timestamptz not null default now()
);

create index if not exists idx_job_events_user_at on public.job_events (user_id, at);
create index if not exists idx_job_events_job on public.job_events (job_id);

alter table public.job_events enable row level security;
drop policy if exists own_rows on public.job_events;
-- Read and written as one's own; never changed or removed by a person.
create policy own_rows on public.job_events for select to authenticated
  using (user_id = (select public.app_uid()) and (select public.is_active_member()));
revoke all on public.job_events from anon;
grant select on public.job_events to authenticated;
grant all on public.job_events to service_role;

create or replace function public.jobs_record_event()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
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
  if new.confirmed_at is not null and (tg_op = 'INSERT' or old.confirmed_at is null) then
    insert into public.job_events (user_id, job_id, kind, at) values (new.user_id, new.id, 'confirmed', new.confirmed_at);
  end if;
  return null;
end;
$$;
revoke all on function public.jobs_record_event() from public, anon, authenticated;

drop trigger if exists trg_jobs_record_event on public.jobs;
create trigger trg_jobs_record_event after insert or update of status, confirmed_at on public.jobs
  for each row execute function public.jobs_record_event();
