-- Scoped engine credentials, step 1 (docs/ENGINE-CREDENTIALS.md).
--
-- A list of non-person "engine" logins. A listed login may act (x-act-as)
-- for an approved member or for the owner as a person, and for nobody else;
-- it never has the owner's rights. Nothing else about anybody changes, and
-- with the list EMPTY (as this creates it) every function and rule below
-- answers exactly as before, for every caller: each change is one added
-- "or" branch that needs a row in the list. The owner's own login keeps
-- x-act-as until the cut-over is done (docs/drafts/engine_cutover.draft.sql).
--
-- Cloud rules: the new table references no managed users table and no
-- person's table (an engine login is not a person: it has no profile row
-- and is never used in the panel); its grants come before row level
-- security; nothing to anon or authenticated. No dynamic SQL.
--
-- The engine's allowlist of owner-only work, each reviewed on its own
-- (everything else owner-only stays the owner's; see the document):
--   * the approved members' ids and addresses, through engine_members();
--   * the owner's person id, through engine_owner() (the round acts for the
--     owner by id, not by sending no header);
--   * the shared catalogue's writes (company_candidates, employer_places);
--   * save_panel_summary (already only for the person acted for);
--   * storage_report (read only: the database's size for the round's guard).
-- Can be applied twice.

create table if not exists public.engine_identity (
  login_id uuid primary key,
  note text,
  created_at timestamptz not null default now()
);
comment on table public.engine_identity is
  'Non-person engine logins (scoped engine credentials). Empty by default; rows added by the owner in the SQL editor only. Service role only.';
revoke all on public.engine_identity from public, anon, authenticated;
grant select, insert, update, delete on public.engine_identity to service_role;
alter table public.engine_identity enable row level security;
-- No policy: nobody reaches the list through the API.

-- A listed login that is not also a person (a listed owner or member is
-- not an engine: a row added by mistake gives a person nothing new).
create or replace function public.is_engine()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid() is not null
     and exists (select 1 from public.engine_identity e where e.login_id = auth.uid())
     and not exists (select 1 from public.app_owner o where o.user_id = auth.uid())
     and not exists (select 1 from public.members m where m.user_id = auth.uid())
$$;
revoke all on function public.is_engine() from public, anon;
grant execute on function public.is_engine() to authenticated, service_role;

-- app_uid(): production's body word for word; ONE condition gains an "or":
-- a listed engine login may name an approved member or the owner.
create or replace function public.app_uid()
returns uuid
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  me uuid := auth.uid();
  named text;
begin
  if me is null then
    return null;
  end if;
  begin
    named := nullif(current_setting('request.headers', true), '')::json ->> 'x-act-as';
  exception when others then
    named := null;
  end;
  if named is not null
     and named ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     and (exists (select 1 from app_owner where user_id = me)
          or (public.is_engine()
              and (exists (select 1 from public.members m where m.user_id = named::uuid and m.status = 'approved')
                   or exists (select 1 from public.app_owner o where o.user_id = named::uuid)))) then
    return named::uuid;
  end if;
  return me;
end $$;

-- is_active_member(): the two existing conditions unchanged; one added: a
-- listed engine login validly acting for somebody (app_uid() moved off it).
-- A listed login naming nobody, or somebody it may not name, is nobody.
create or replace function public.is_active_member()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (select 1 from app_owner where user_id = auth.uid())
       or exists (select 1 from members where user_id = auth.uid() and status = 'approved')
       or (public.is_engine() and public.app_uid() is distinct from auth.uid())
$$;
-- create or replace keeps both functions' existing grants.

-- The owner's person id, for a listed engine only (null for anybody else):
-- the engine's own round names the owner by id.
create or replace function public.engine_owner()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select o.user_id from public.app_owner o where (select public.is_engine()) limit 1
$$;
revoke all on function public.engine_owner() from public, anon;
grant execute on function public.engine_owner() to authenticated, service_role;

-- The approved members, oldest first, for a listed engine or the owner
-- (forusers.mjs's line); nothing for anybody else. Id and address only.
create or replace function public.engine_members(p_limit integer default 1000, p_offset integer default 0)
returns table (user_id uuid, email text)
language sql
stable
security definer
set search_path = ''
as $$
  select m.user_id, m.email
  from public.members m
  where m.status = 'approved'
    and ((select public.is_engine()) or (select public.is_app_owner()))
  order by m.created_at, m.user_id
  limit greatest(0, least(coalesce(p_limit, 1000), 1000)) offset greatest(0, coalesce(p_offset, 0))
$$;
revoke all on function public.engine_members(integer, integer) from public, anon;
grant execute on function public.engine_members(integer, integer) to authenticated, service_role;

-- The shared catalogue: the owner's rule, or a listed engine.
drop policy if exists catalogue_owner on public.company_candidates;
create policy catalogue_owner on public.company_candidates for all to authenticated
  using ((select public.is_app_owner()) or (select public.is_engine()))
  with check ((select public.is_app_owner()) or (select public.is_engine()));

drop policy if exists engine_adds on public.employer_places;
create policy engine_adds on public.employer_places for insert to authenticated
  with check ((select public.is_app_owner()) or (select public.is_engine()));

-- save_panel_summary: production's body word for word; the first check
-- accepts a listed engine too (still only for an approved member or the owner).
create or replace function public.save_panel_summary(p_body jsonb)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  who uuid := (select public.app_uid());
begin
  -- The owner's engine only, for the person it acts for, and only an
  -- active member's row; a small object only.
  if not coalesce((select public.is_app_owner()) or (select public.is_engine()), false) or who is null then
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
$function$;

-- storage_report: production's body word for word; the owner check accepts
-- a listed engine too (read only: sizes and counts, no person's content).
create or replace function public.storage_report()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $function$
declare
  out jsonb;
begin
  if not (public.is_app_owner() or public.is_engine()) then
    raise exception 'owner only';
  end if;
  select jsonb_build_object(
    'database_bytes', pg_database_size(current_database()),
    'tables', (
      select jsonb_object_agg(c.relname, jsonb_build_object(
        'total', pg_total_relation_size(c.oid),
        'indexes', pg_indexes_size(c.oid),
        'rows', coalesce(s.n_live_tup, 0),
        'dead', coalesce(s.n_dead_tup, 0)))
      from pg_class c
      left join pg_stat_user_tables s on s.relid = c.oid
      where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'),
    'jobs', (
      select jsonb_build_object(
        'rows', count(*),
        'people', count(distinct j.user_id),
        'avg_row_bytes', coalesce(round(avg(pg_column_size(j.*))), 0),
        'avg_description_bytes', coalesce(round(avg(coalesce(pg_column_size(j.description), 0))), 0),
        'avg_resume_bytes', coalesce(round(avg(coalesce(pg_column_size(j.tailored_resume), 0))), 0),
        'found_last_1_day', count(*) filter (where j.found_at >= now() - interval '1 day'),
        'found_last_7_days', count(*) filter (where j.found_at >= now() - interval '7 days'),
        'found_last_30_days', count(*) filter (where j.found_at >= now() - interval '30 days'),
        'oldest_found_days', coalesce(extract(day from now() - min(j.found_at))::int, 0),
        'by_status', (select jsonb_object_agg(status, n) from (select status, count(*) n from public.jobs group by status) x))
      from public.jobs j),
    'retention', jsonb_build_object(
      'thin', (
        select jsonb_build_object(
          'rows', count(*),
          'bytes', coalesce(sum(coalesce(pg_column_size(j.description), 0) + coalesce(pg_column_size(j.tailored_resume), 0)), 0))
        from public.jobs j
        where public.retention_eligible(j, 'thin')
          and (j.description is not null or j.tailored_resume is not null)),
      'delete', (
        select jsonb_build_object('rows', count(*), 'bytes', coalesce(sum(pg_column_size(j.*)), 0))
        from public.jobs j
        where public.retention_eligible(j, 'delete') and public.retention_unreferenced(j.id)))
  ) into out;
  return out;
end;
$function$;
-- create or replace keeps both functions' existing grants (authenticated, service_role).
