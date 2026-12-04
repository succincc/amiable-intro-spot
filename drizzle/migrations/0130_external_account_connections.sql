-- Vanguard (reconciled): a member's connection to an external job platform (ZipRecruiter, Indeed, LinkedIn,
-- Monster) through that platform's own authorization, when the platform issues one.
--
-- Supersedes the drafts drizzle/migrations/0130 and 0131, which were never applied to production and referenced the
-- managed users table. Same columns, grants and guard, with these corrections:
--   * user_id references public.profile (user_id), never auth.users (the platform's rule; the loadtest guard).
--   * Grants are given before row level security is enabled; nothing is granted to anon or PUBLIC.
--   * access_token / refresh_token hold only values sealed by the panel (src/lib/sealed.ts, registered in
--     SEALED_COLUMNS so key rotation reseals them). No member role can read either column.
--   * Members read their own rows' non-secret columns. Every write is the trusted server's (service_role), and
--     apply_enabled can never be set true: no platform has authorized submission for a candidate.
-- Additive and idempotent (safe to run twice). Nothing in the engine requires it: without it the panel shows the
-- platforms as not connected.

create table if not exists public.external_account_connections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default public.app_uid() references public.profile (user_id) on delete cascade,
  provider text not null check (provider in ('ziprecruiter', 'indeed', 'linkedin', 'monster')),
  status text not null default 'disconnected'
    check (status in ('disconnected', 'awaiting_approval', 'connected', 'expired', 'error', 'revoked')),
  account_label text,
  access_token text,
  refresh_token text,
  token_expires_at timestamptz,
  scopes text[] not null default '{}'::text[],
  search_enabled boolean not null default false,
  apply_enabled boolean not null default false,
  respect_autopilot boolean not null default true,
  last_validated_at timestamptz,
  last_error text,
  connected_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, provider)
);

create index if not exists idx_external_account_connections_user
  on public.external_account_connections (user_id, provider);

-- Grants first: members read non-secret columns of their own rows; the trusted server does everything else.
revoke all on public.external_account_connections from anon, authenticated, public;
grant select (
  id, user_id, provider, status, account_label, token_expires_at, scopes, search_enabled, apply_enabled,
  respect_autopilot, last_validated_at, last_error, connected_at, revoked_at, created_at, updated_at
) on public.external_account_connections to authenticated;
grant all on public.external_account_connections to service_role;

alter table public.external_account_connections enable row level security;

drop policy if exists "own_rows" on public.external_account_connections;
drop policy if exists "own_rows_select" on public.external_account_connections;
create policy "own_rows_select" on public.external_account_connections for select to authenticated
  using (user_id = (select public.app_uid()) and (select public.is_active_member()));

-- Writes only by the trusted server, and never with application submission switched on.
create or replace function public.external_accounts_trusted_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if current_user not in ('service_role', 'postgres', 'supabase_admin') then
    raise exception 'Direct writes to external_account_connections are not permitted' using errcode = '42501';
  end if;
  if new.apply_enabled is true then
    raise exception 'External application submission cannot be enabled without verified provider authorization'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke all on function public.external_accounts_trusted_guard() from public, anon, authenticated;
grant execute on function public.external_accounts_trusted_guard() to service_role;

drop trigger if exists trg_zz_external_accounts_trusted on public.external_account_connections;
create trigger trg_zz_external_accounts_trusted
  before insert or update on public.external_account_connections
  for each row execute function public.external_accounts_trusted_guard();
