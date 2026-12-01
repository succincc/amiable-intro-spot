-- ============================================================================
-- Inbound recruiter visibility (Workstream 10): opt-in, revocable, private by
-- default (src/lib/visibility.ts, visibility.server.ts, visibility.functions.ts,
-- src/routes/api/public/portfolio/$slug.ts; docs/completion/fc-mail2.md).
--
-- recruiter_visibility   one row per person, OFF unless they turn it on:
--                          enabled          the whole feature (default false)
--                          fields           which facts may be shown, chosen
--                                           one by one ({"headline": true, ...});
--                                           an absent key is not shown
--                          public_page      the optional public portfolio page
--                          slug             its address (random, never a name)
--                          published        what the page shows, built from the
--                                           person's VERIFIED facts only at the
--                                           moment they published (never contact
--                                           details unless contact_opt_in)
--                          portfolio_url    an existing portfolio link of theirs
--                          contact_opt_in   contact details on the page
--                          talent_communities  official talent-community forms
--                                           the person chose to join (they submit
--                                           them; nothing is registered for them)
--                          revoked_at       set when they revoke: the page is gone
--                                           at once and published is emptied
--
-- recruiter_intro_auth   one row per introduction the person authorised, for one
--                        exact message (its sha-256) to one recipient domain.
--                        No introduction is ever sent without its own row; a row
--                        is used once; revoking stops it. (No sender exists yet:
--                        introductions are not built to send.)
--
-- Each person sees and changes only their own rows (own_rows). Nothing here runs
-- with its owner's rights; the public page is served by the panel's server, which
-- returns only the published, chosen fields of an enabled, unrevoked page.
-- Additive and idempotent: two tables, no existing row or column changes. The
-- server functions feature-detect the table and answer "not set up" without it.
-- ============================================================================

set lock_timeout = '5s';

-- Lovable Cloud's rules for a new table (2 Dec 2026): it may not reference the
-- managed sign-in users table, and its grants come before row level security is
-- enabled. The person is therefore referenced through the application's own
-- public.profile (user_id is its primary key; one row per person, made by
-- ensure_workspace at their first sign-in, itself removed with the login), so
-- ownership, isolation and removal with the login are as before.
create table if not exists public.recruiter_visibility (
  user_id uuid primary key default public.app_uid() references public.profile (user_id) on delete cascade,
  enabled boolean not null default false,
  fields jsonb not null default '{}'::jsonb check (jsonb_typeof(fields) = 'object' and pg_column_size(fields) <= 4096),
  public_page boolean not null default false,
  slug text unique check (slug is null or slug ~ '^[a-z0-9]{16,32}$'),
  published jsonb check (published is null or (jsonb_typeof(published) = 'object' and pg_column_size(published) <= 16384)),
  published_at timestamptz,
  portfolio_url text check (portfolio_url is null or (portfolio_url ~ '^https://' and length(portfolio_url) <= 500)),
  contact_opt_in boolean not null default false,
  talent_communities jsonb not null default '[]'::jsonb check (jsonb_typeof(talent_communities) = 'array' and pg_column_size(talent_communities) <= 8192),
  revoked_at timestamptz,
  updated_at timestamptz not null default now()
);

revoke all on public.recruiter_visibility from anon;
grant select, insert, update, delete on public.recruiter_visibility to authenticated;
grant all on public.recruiter_visibility to service_role;
alter table public.recruiter_visibility enable row level security;
drop policy if exists own_rows on public.recruiter_visibility;
create policy own_rows on public.recruiter_visibility for all to authenticated
  using (user_id = (select public.app_uid()) and (select public.is_active_member()))
  with check (user_id = (select public.app_uid()) and (select public.is_active_member()));

create table if not exists public.recruiter_intro_auth (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default public.app_uid() references public.profile (user_id) on delete cascade,
  draft_hash text not null check (draft_hash ~ '^[0-9a-f]{64}$'),
  recipient_domain text not null check (recipient_domain ~ '^[a-z0-9.-]{3,253}$'),
  authorized_at timestamptz not null default now(),
  used_at timestamptz,
  revoked_at timestamptz,
  unique (user_id, draft_hash)
);

revoke all on public.recruiter_intro_auth from anon;
grant select, insert, update, delete on public.recruiter_intro_auth to authenticated;
grant all on public.recruiter_intro_auth to service_role;
alter table public.recruiter_intro_auth enable row level security;
drop policy if exists own_rows on public.recruiter_intro_auth;
create policy own_rows on public.recruiter_intro_auth for all to authenticated
  using (user_id = (select public.app_uid()) and (select public.is_active_member()))
  with check (user_id = (select public.app_uid()) and (select public.is_active_member()));

notify pgrst, 'reload schema';
