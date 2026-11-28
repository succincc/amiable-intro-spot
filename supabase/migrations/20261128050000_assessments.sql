-- ============================================================================
-- Each assessment an employer asks a person for, from invitation to done:
-- who gives it, by when, whether AI help is allowed in the invitation's own
-- words, practice material, a reminder before it is due, and when it was
-- completed (assessment.ts, moments.server.ts). Each person sees only their
-- own (own_rows, as every per-person table).
-- ============================================================================

create table if not exists public.assessments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default public.app_uid(),
  job_id uuid references public.jobs(id) on delete set null,
  message_id text not null,
  provider text,
  kind text not null default 'unknown',
  ai_stance text not null default 'not stated',
  link text,
  due_text text,
  due_at timestamptz,
  status text not null default 'invited' check (status in ('invited', 'reminded', 'completed', 'expired')),
  practice jsonb not null default '[]'::jsonb,
  ready jsonb not null default '[]'::jsonb,
  invited_at timestamptz not null default now(),
  reminded_at timestamptz,
  completed_at timestamptz,
  updated_at timestamptz not null default now(),
  unique (user_id, message_id)
);

create index if not exists idx_assessments_user on public.assessments (user_id);
create index if not exists idx_assessments_open on public.assessments (user_id, status, due_at);

alter table public.assessments enable row level security;
drop policy if exists own_rows on public.assessments;
create policy own_rows on public.assessments for all to authenticated
  using (user_id = (select public.app_uid()) and (select public.is_active_member()))
  with check (user_id = (select public.app_uid()) and (select public.is_active_member()));

revoke all on public.assessments from anon;
grant select, insert, update, delete on public.assessments to authenticated;
grant all on public.assessments to service_role;
