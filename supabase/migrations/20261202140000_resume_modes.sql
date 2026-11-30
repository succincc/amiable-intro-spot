-- ============================================================================
-- How each person's resumes are made (resumemode.mjs), and what the optional
-- premium writer has spent.
--
-- 1. profile: the person's choice of mode — 'smart' (the free default),
--    'connected' (a connected subscription; off for this service until an
--    officially supported route is confirmed) or 'premium' (their own OpenAI
--    key) — with, for premium, every job or only the strongest, the model
--    they chose, the prices they entered and their monthly limit in dollars.
--    Mode A, their own resume as it is, stays profile.tailor_resumes = false.
--    Everything defaults to free: nothing is spent until the person sets a
--    key, a model, prices and a limit above zero.
-- 2. user_keys.openai_key: the person's own key, stored sealed (sealed.ts)
--    like the keys beside it; readable only by its person and their runner.
-- 3. resume_usage: one row per premium call, written by the engine as the
--    person, read back before every call so the limit is enforced on what
--    was actually spent. Rows are never changed or removed by a person.
--
-- Columns and one table only; no existing row changes. Idempotent.
-- ============================================================================

set lock_timeout = '5s';

-- 1. -------------------------------------------------------------------------
alter table public.profile add column if not exists resume_mode text not null default 'smart';
alter table public.profile add column if not exists premium_scope text not null default 'every';
alter table public.profile add column if not exists premium_cap_usd numeric(8, 2) not null default 0;
alter table public.profile add column if not exists premium_model text;
alter table public.profile add column if not exists premium_price_in numeric(10, 4) not null default 0;
alter table public.profile add column if not exists premium_price_out numeric(10, 4) not null default 0;

alter table public.profile drop constraint if exists profile_resume_mode_check;
alter table public.profile add constraint profile_resume_mode_check check (resume_mode in ('smart', 'connected', 'premium'));
alter table public.profile drop constraint if exists profile_premium_scope_check;
alter table public.profile add constraint profile_premium_scope_check check (premium_scope in ('every', 'strongest'));
alter table public.profile drop constraint if exists profile_premium_cap_check;
alter table public.profile add constraint profile_premium_cap_check check (premium_cap_usd >= 0 and premium_cap_usd <= 500);
alter table public.profile drop constraint if exists profile_premium_model_check;
alter table public.profile add constraint profile_premium_model_check check (premium_model is null or (length(premium_model) between 1 and 64 and premium_model ~ '^[A-Za-z0-9._:-]+$'));
alter table public.profile drop constraint if exists profile_premium_prices_check;
alter table public.profile add constraint profile_premium_prices_check check (premium_price_in >= 0 and premium_price_in <= 1000 and premium_price_out >= 0 and premium_price_out <= 1000);

-- 2. -------------------------------------------------------------------------
do $do$
begin
  if to_regclass('public.user_keys') is not null then
    alter table public.user_keys add column if not exists openai_key text;
  end if;
end
$do$;

-- 3. -------------------------------------------------------------------------
create table if not exists public.resume_usage (
  id bigint generated always as identity primary key,
  user_id uuid not null default public.app_uid() references auth.users (id) on delete cascade,
  job_id uuid,
  at timestamptz not null default now(),
  provider text not null check (provider in ('openai')),
  model text not null check (length(model) between 1 and 64),
  input_tokens integer not null default 0 check (input_tokens >= 0),
  output_tokens integer not null default 0 check (output_tokens >= 0),
  cost_usd numeric(12, 6) not null default 0 check (cost_usd >= 0)
);

create index if not exists idx_resume_usage_user_at on public.resume_usage (user_id, at);

alter table public.resume_usage enable row level security;
drop policy if exists own_rows_read on public.resume_usage;
drop policy if exists own_rows_add on public.resume_usage;
create policy own_rows_read on public.resume_usage for select to authenticated
  using (user_id = (select public.app_uid()) and (select public.is_active_member()));
create policy own_rows_add on public.resume_usage for insert to authenticated
  with check (user_id = (select public.app_uid()) and (select public.is_active_member()));
revoke all on public.resume_usage from public, anon;
grant select, insert on public.resume_usage to authenticated;
grant all on public.resume_usage to service_role;
