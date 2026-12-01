-- ============================================================================
-- The Companies panel's numbers, precomputed (fc/dbeff, Workstream 22; the
-- owner's request of 1 Dec 2026). The live panel showed "Companies (1000)"
-- and "Failed employers (1000)": it counted the rows of one list request,
-- which the database cuts at 1,000. The true counts are worked out by the
-- engine (catsummary.mjs, with the measure round) and kept here as one small
-- row per person, so the panel asks one cheap query instead of reading every
-- row.
--
-- One row per person (user_id), the counts as jsonb (`body`) with when they
-- were worked out (`as_of`). A person reads only their own row. Only the
-- owner's engine writes, and only through save_panel_summary, for the
-- person it acts for (app_uid: x-act-as). The row goes with the login.
-- Additive and idempotent; the panel's server function falls back to live
-- counts when this table is missing or has no row yet.
-- ============================================================================

set lock_timeout = '5s';

-- Lovable Cloud's rules for a new table (2 Dec 2026): it may not reference the
-- managed sign-in users table, and its grants come before row level security is
-- enabled. The person is therefore referenced through the application's own
-- public.profile (user_id is its primary key; one row per person, made by
-- ensure_workspace at their first sign-in, itself removed with the login), so
-- ownership, isolation and removal with the login are as before.
create table if not exists public.panel_summary (
  user_id uuid primary key references public.profile (user_id) on delete cascade,
  body jsonb not null default '{}'::jsonb,
  as_of timestamptz not null default now()
);

revoke all on public.panel_summary from anon, authenticated;
grant select on public.panel_summary to authenticated;
grant all on public.panel_summary to service_role;
alter table public.panel_summary enable row level security;

drop policy if exists own_summary on public.panel_summary;
create policy own_summary on public.panel_summary for select to authenticated
  using (user_id = (select public.app_uid()) and (select public.is_active_member()));

create or replace function public.save_panel_summary(p_body jsonb)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  who uuid := (select public.app_uid());
begin
  -- The owner's engine only, for the person it acts for, and only an
  -- active member's row; a small object only.
  if not coalesce((select public.is_app_owner()), false) or who is null then
    return false;
  end if;
  if not exists (select 1 from public.app_owner o where o.user_id = who)
     and not exists (select 1 from public.members m where m.user_id = who and m.status = 'approved') then
    return false;
  end if;
  -- The row hangs from the person's own profile row (made at their first
  -- sign-in): nothing is kept for a person who has none yet.
  if not exists (select 1 from public.profile p where p.user_id = who) then
    return false;
  end if;
  if p_body is null or jsonb_typeof(p_body) <> 'object' or octet_length(p_body::text) > 65536 then
    raise exception 'save_panel_summary: an object of at most 64 KB is expected' using errcode = '22023';
  end if;
  insert into public.panel_summary as s (user_id, body, as_of)
  values (who, p_body, now())
  on conflict (user_id) do update set body = excluded.body, as_of = excluded.as_of;
  return true;
end;
$$;
revoke all on function public.save_panel_summary(jsonb) from public, anon;
grant execute on function public.save_panel_summary(jsonb) to authenticated, service_role;

notify pgrst, 'reload schema';
