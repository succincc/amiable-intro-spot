-- ============================================================================
-- What an application form held when Submit was pressed (2 Dec 2026, the
-- owner's requirement to retain submitted answers, professional responses
-- and submission evidence before a wider rollout).
--
-- One row per press, written by the engine (formstate.mjs) right after the
-- submit gate and right before the press: every visible field of the form by
-- its label and value, open-ended answers included. Passwords, files, hidden
-- fields and any social security, date of birth, bank or card field are never
-- kept. The resume that went is in resume_submissions.
--
-- Access: the person's own rows only, to read and to add; nobody can change
-- or remove a row through the API (evidence stays as it was written). Rows
-- go with the posting, and with the person (through their profile row, which
-- goes with the login: Lovable Cloud's rule for a new table). Nothing to
-- anonymous.
--
-- Additive; can be applied twice.
-- ============================================================================

create table if not exists public.application_evidence (
  id bigint generated always as identity primary key,
  user_id uuid not null default public.app_uid() references public.profile (user_id) on delete cascade,
  job_id uuid not null references public.jobs (id) on delete cascade,
  at timestamptz not null default now(),
  stage text not null default 'form' check (length(stage) <= 60),
  fields jsonb not null default '[]'::jsonb check (jsonb_typeof(fields) = 'array' and octet_length(fields::text) <= 262144),
  field_count integer not null default 0 check (field_count between 0 and 150)
);
create index if not exists idx_application_evidence_job on public.application_evidence (job_id);
create index if not exists idx_application_evidence_user_at on public.application_evidence (user_id, at desc);

revoke all on public.application_evidence from public, anon, authenticated;
grant select, insert on public.application_evidence to authenticated;
grant all on public.application_evidence to service_role;
alter table public.application_evidence enable row level security;

drop policy if exists own_rows_read on public.application_evidence;
drop policy if exists own_rows_add on public.application_evidence;
create policy own_rows_read on public.application_evidence for select to authenticated
  using (user_id = (select public.app_uid()) and (select public.is_active_member()));
create policy own_rows_add on public.application_evidence for insert to authenticated
  with check (
    user_id = (select public.app_uid()) and (select public.is_active_member())
    and exists (select 1 from public.jobs j where j.id = job_id and j.user_id = (select public.app_uid()))
  );

notify pgrst, 'reload schema';
