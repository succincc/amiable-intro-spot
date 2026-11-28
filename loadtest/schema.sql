-- A local stand-in for the production database's shape, for tests only:
-- the tables the engine's multi-person paths touch, with the columns the
-- live schema report lists (tenancy.yml, 28 Nov), the same ownership rule
-- (own_rows: a person's own rows, the owner may name another person with
-- the x-act-as header) and the functions it rests on. Never run against the
-- real database. Supabase's auth is imitated by loadtest/supabase-shim.sql.

create table public.app_owner (user_id uuid primary key);
create table public.members (
  user_id uuid primary key, email text not null, full_name text not null,
  status text not null, created_at timestamptz not null default now(), approved_at timestamptz
);

create or replace function public.is_app_owner() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from app_owner where user_id = auth.uid())
$$;

create or replace function public.is_active_member() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from app_owner where user_id = auth.uid())
      or exists (select 1 from members where user_id = auth.uid() and status = 'approved')
$$;

create or replace function public.app_uid() returns uuid
language plpgsql stable security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  named text;
begin
  if me is null then return null; end if;
  begin
    named := nullif(current_setting('request.headers', true), '')::json ->> 'x-act-as';
  exception when others then named := null;
  end;
  if named is not null
     and named ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     and exists (select 1 from app_owner where user_id = me) then
    return named::uuid;
  end if;
  return me;
end $$;

create table public.jobs (
  id uuid primary key default gen_random_uuid(),
  url text not null, apply_url text, title text not null, company text, location text,
  remote boolean, salary_text text, salary_min integer, salary_max integer, description text,
  source text, ats text, score integer, score_reason text, scored_at timestamptz,
  tailored_resume text, tailored_at timestamptz, status text not null default 'new',
  skip_reason text, help_reason text, applied_at timestamptz, confirmed_at timestamptz,
  confirm_state text, attempts integer default 0, last_error text, posted_at timestamptz,
  found_at timestamptz default now(), updated_at timestamptz default now(),
  lat double precision, lon double precision, distance_miles integer, phone text,
  call_state text, call_note text, call_at timestamptz, call_sid text,
  user_id uuid not null default public.app_uid(), apply_mode text, ats_match integer,
  ats_gaps text[], submit_confidence text,
  unique (user_id, url)
);
create table public.emails (
  id uuid primary key default gen_random_uuid(), message_id text not null, from_addr text,
  subject text, snippet text, body text, received_at timestamptz, category text,
  job_id uuid references public.jobs(id) on delete set null, is_read boolean default false,
  created_at timestamptz default now(), thread_id text, to_addr text, direction text,
  confidence text, reply_state text, replied_at timestamptz, reply_error text, moment text,
  user_id uuid not null default public.app_uid(), kind text,
  unique (user_id, message_id)
);
create table public.outreach (
  id uuid primary key default gen_random_uuid(),
  job_id uuid references public.jobs(id) on delete set null, company text not null,
  to_addr text, found_on text, subject text, body text, state text not null, reason text,
  created_at timestamptz not null default now(), sent_at timestamptz,
  user_id uuid not null default public.app_uid()
);
create table public.site_accounts (
  id uuid primary key default gen_random_uuid(), host text not null, email text not null,
  password text not null, status text not null default 'active', note text,
  job_id uuid references public.jobs(id) on delete set null, created_at timestamptz default now(),
  last_used_at timestamptz, user_id uuid not null default public.app_uid(),
  session_state jsonb, session_updated_at timestamptz,
  unique (user_id, host)
);
create table public.answers (
  id uuid primary key default gen_random_uuid(), question text not null, answer text,
  user_id uuid not null default public.app_uid(), updated_at timestamptz default now(),
  unique (user_id, question)
);

do $$
declare t text;
begin
  foreach t in array array['jobs', 'emails', 'outreach', 'site_accounts', 'answers'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create index if not exists %I on public.%I (user_id)', 'idx_' || t || '_user', t);
    execute format(
      'create policy own_rows on public.%I for all to authenticated ' ||
      'using (user_id = (select public.app_uid()) and (select public.is_active_member())) ' ||
      'with check (user_id = (select public.app_uid()) and (select public.is_active_member()))', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;
grant select on public.app_owner, public.members to authenticated;
