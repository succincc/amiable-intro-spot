-- ============================================================================
-- Which exact resume went with each application (resumesubmit.mjs).
--
-- One row each time the applier puts a resume into an application's file
-- box: the job, when, the SHA-256 of the exact text and of the exact file,
-- its kind (pdf, docx, or own: the person's own uploaded file), size, pages,
-- how it was made (mode, generator, model requests), what its read-back found
-- (counts only, in `checks`), and the text itself (null for an own file) so
-- the person can be shown exactly what an employer received. Whether the
-- application was then sent is the job's own submitted_at: the last row
-- before it is the version that went.
--
-- Written by the engine as the person; read by the person (and the owner's
-- reports, through the person's own session). Rows are never changed or
-- removed by a person; they go with the job or the account (cascade).
-- One new table only; no existing row or table changes. Idempotent; the
-- engine feature-detects it and works without it.
-- ============================================================================

set lock_timeout = '5s';

-- Lovable Cloud's rules for a new table (2 Dec 2026): it may not reference the
-- managed sign-in users table, and its grants come before row level security is
-- enabled. The person is therefore referenced through the application's own
-- public.profile (user_id is its primary key; one row per person, made by
-- ensure_workspace at their first sign-in, itself removed with the login), so
-- ownership, isolation and removal with the login are as before.
create table if not exists public.resume_submissions (
  id bigint generated always as identity primary key,
  user_id uuid not null default public.app_uid() references public.profile (user_id) on delete cascade,
  job_id uuid not null references public.jobs (id) on delete cascade,
  at timestamptz not null default now(),
  text_sha256 text not null check (text_sha256 ~ '^[0-9a-f]{64}$'),
  file_sha256 text check (file_sha256 is null or file_sha256 ~ '^[0-9a-f]{64}$'),
  file_kind text not null default 'pdf' check (file_kind in ('pdf', 'docx', 'own')),
  file_bytes integer check (file_bytes is null or (file_bytes >= 0 and file_bytes <= 20000000)),
  pages smallint check (pages is null or (pages >= 0 and pages <= 50)),
  mode text not null check (length(mode) between 1 and 32),
  generator text check (generator is null or length(generator) <= 64),
  model_requests smallint not null default 0 check (model_requests >= 0 and model_requests <= 50),
  outcome text check (outcome is null or length(outcome) <= 40),
  checks jsonb not null default '{}'::jsonb check (jsonb_typeof(checks) = 'object' and pg_column_size(checks) <= 4000),
  body text check (body is null or length(body) <= 20000)
);

-- The same file attached twice to the same application is one row.
create unique index if not exists resume_submissions_once on public.resume_submissions (user_id, job_id, file_sha256);
-- Row-level security filters by user_id; reports read a person's recent rows; the job's cascade looks rows up by job.
create index if not exists idx_resume_submissions_user_at on public.resume_submissions (user_id, at desc);
create index if not exists idx_resume_submissions_job on public.resume_submissions (job_id);

revoke all on public.resume_submissions from public, anon, authenticated;
grant select, insert on public.resume_submissions to authenticated;
grant all on public.resume_submissions to service_role;
alter table public.resume_submissions enable row level security;
drop policy if exists own_rows_read on public.resume_submissions;
drop policy if exists own_rows_add on public.resume_submissions;
create policy own_rows_read on public.resume_submissions for select to authenticated
  using (user_id = (select public.app_uid()) and (select public.is_active_member()));
create policy own_rows_add on public.resume_submissions for insert to authenticated
  with check (
    user_id = (select public.app_uid()) and (select public.is_active_member())
    -- only against one of the person's own applications (a foreign key alone would take anyone's job id)
    and exists (select 1 from public.jobs j where j.id = job_id and j.user_id = (select public.app_uid()))
  );
