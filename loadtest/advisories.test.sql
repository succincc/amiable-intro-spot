-- The database advisor's four families, as catalogue facts (docs/SECURITY-ADVISORIES.md).
-- Run on the full structure with every migration applied. It fails when a new
-- function or table adds to a family without being classified in the document.
do $$
declare
  got text;
begin
  -- 1. Functions with no search_path of their own: only the three the planner folds into the archive queries.
  select coalesce(string_agg(p.proname, ',' order by p.proname), '') into got
  from pg_catalog.pg_proc p
  where p.pronamespace = 'public'::regnamespace and p.prokind in ('f', 'p')
    and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%')
    and not exists (select 1 from pg_catalog.pg_depend d where d.objid = p.oid and d.deptype = 'e');
  if got <> 'archive_period_bounds,archive_set,archive_set2' then
    raise exception 'FAILED: functions without a search_path: %', got;
  end if;
  -- ... and none of those three runs with its owner's rights or may be called through the API.
  if exists (select 1 from pg_catalog.pg_proc p where p.pronamespace = 'public'::regnamespace
             and p.proname in ('archive_period_bounds', 'archive_set', 'archive_set2')
             and (p.prosecdef or (p.proname <> 'archive_period_bounds' and
                  (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))))) then
    raise exception 'FAILED: an unpinned archive function runs with owner rights or is callable';
  end if;
  -- Every function that runs with its owner's rights has a pinned path.
  if exists (select 1 from pg_catalog.pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosecdef
             and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c in ('search_path=""', 'search_path=public, pg_temp'))) then
    raise exception 'FAILED: an owner-rights function without a pinned search_path';
  end if;
  -- 2. Owner-rights functions anonymous may call: the two identity helpers, and they tell anonymous nothing.
  select coalesce(string_agg(p.proname, ',' order by p.proname), '') into got
  from pg_catalog.pg_proc p
  where p.pronamespace = 'public'::regnamespace and p.prosecdef and has_function_privilege('anon', p.oid, 'execute');
  if got <> 'app_uid,is_active_member' then
    raise exception 'FAILED: owner-rights functions anonymous may call: %', got;
  end if;
  -- 4. Tables with row level security and no rule: none is reachable by anonymous or a signed-in person.
  select coalesce(string_agg(c.relname, ',' order by c.relname), '') into got
  from pg_catalog.pg_class c
  where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relrowsecurity
    and not exists (select 1 from pg_catalog.pg_policy q where q.polrelid = c.oid)
    and (has_table_privilege('anon', c.oid, 'select, insert, update, delete')
         or has_table_privilege('authenticated', c.oid, 'select, insert, update, delete'));
  if got <> '' then
    raise exception 'FAILED: a table with no rule is granted to a client role: %', got;
  end if;
  -- No table in public is without row level security.
  if exists (select 1 from pg_catalog.pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and not c.relrowsecurity) then
    raise exception 'FAILED: a table without row level security';
  end if;
end $$;

-- Anonymous learns nothing from the two helpers.
set role anon;
select set_config('request.jwt.claims', '', true), set_config('request.headers', '{"x-act-as":"00000000-0000-4000-8000-00000000f002"}', true) \gset
do $$ begin
  if public.app_uid() is not null or public.is_active_member() then raise exception 'FAILED: an identity helper answers anonymous'; end if;
end $$;
reset role;

select 'advisories: ok (' ||
  (select count(*) from pg_catalog.pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosecdef and has_function_privilege('authenticated', p.oid, 'execute')) || ' owner-rights functions callable when signed in, ' ||
  (select count(*) from pg_catalog.pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relrowsecurity and not exists (select 1 from pg_catalog.pg_policy q where q.polrelid = c.oid)) || ' server-only tables)';
