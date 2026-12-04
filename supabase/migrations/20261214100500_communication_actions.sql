-- Vanguard (reconciled): the communication record Phone 2.0 and the representative keep per application.
--
-- Vanguard wrote these events into job_events, whose kind admits only the eight application stages and which has no
-- detail column: every write failed, so a sent follow-up was never recorded and a scheduled callback was never seen.
-- This table holds them instead, with one row per (job, kind, key) so an action is reserved before it happens and
-- cannot happen twice (src/lib/commactions.server.ts).
-- Isolation: grants before row level security; nothing to anon or PUBLIC; a member reads and writes their own rows
-- only; references profile (user_id), never the managed users table. Additive and idempotent (safe to run twice).

create table if not exists public.communication_actions (
  id bigint generated always as identity primary key,
  user_id uuid not null default public.app_uid() references public.profile (user_id) on delete cascade,
  job_id uuid not null references public.jobs (id) on delete cascade,
  kind text not null check (kind ~ '^[a-z_]{3,40}$'),
  key text not null default '' check (length(key) <= 320),
  state text not null default 'done' check (state in ('reserved', 'done', 'failed', 'uncertain', 'cancelled')),
  due_at timestamptz,
  detail jsonb not null default '{}'::jsonb check (jsonb_typeof(detail) = 'object' and octet_length(detail::text) <= 16384),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (job_id, kind, key)
);

create index if not exists idx_communication_actions_user_due
  on public.communication_actions (user_id, kind, state, due_at);

revoke all on public.communication_actions from public, anon, authenticated;
grant select, insert, update on public.communication_actions to authenticated;
grant all on public.communication_actions to service_role;

alter table public.communication_actions enable row level security;

drop policy if exists own_rows_read on public.communication_actions;
drop policy if exists own_rows_add on public.communication_actions;
drop policy if exists own_rows_change on public.communication_actions;
create policy own_rows_read on public.communication_actions for select to authenticated
  using (user_id = (select public.app_uid()) and (select public.is_active_member()));
create policy own_rows_add on public.communication_actions for insert to authenticated
  with check (user_id = (select public.app_uid()) and (select public.is_active_member()));
create policy own_rows_change on public.communication_actions for update to authenticated
  using (user_id = (select public.app_uid()) and (select public.is_active_member()))
  with check (user_id = (select public.app_uid()) and (select public.is_active_member()));
