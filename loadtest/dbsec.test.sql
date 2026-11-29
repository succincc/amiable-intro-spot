-- Database security, held by rule (corrective migration 20261130160000).
--
-- Part 1, the catalogue: no function in public runs a statement it puts
-- together at run time (EXECUTE) or makes a temporary table; every SECURITY
-- DEFINER function names its search_path with pg_temp last (or empty), is
-- closed to anonymous visitors (two harmless ones apart), checks who is
-- calling, and checks for the owner where it is handed somebody's id; every
-- table has row-level security, no policy speaks to anonymous visitors,
-- every view runs with its reader's rights.
--
-- Part 2, behaviour, on made-up people (loadtest/dbsec.seed.sql: an owner,
-- two members, one person still pending, and an anonymous visitor), with
-- hostile words in every column the audit reads: stored values are data and
-- change nothing that runs; each caller reaches only their own rows; the
-- corrected audit returns exactly what the old one did.
--
-- An exception fails the run. Nothing here touches a real database.

-- ---- Part 1: the catalogue --------------------------------------------
do $$
declare bad text;
begin
  -- Source with its comments and quoted words taken out, so the word
  -- "execute" inside a string (a JSON key, a message) is not a statement.
  select string_agg(p.proname, ', ' order by p.proname) into bad
    from pg_proc p
   where p.pronamespace = 'public'::regnamespace and p.prolang = (select oid from pg_language where lanname = 'plpgsql')
     and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
     and regexp_replace(regexp_replace(p.prosrc, '--[^\n]*', '', 'g'), '''[^'']*''', '', 'g') ~* '\mexecute\M';
  if bad is not null then raise exception 'FAIL: dynamic SQL (EXECUTE) in: %', bad; end if;

  select string_agg(p.proname, ', ' order by p.proname) into bad
    from pg_proc p where p.pronamespace = 'public'::regnamespace
     and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
     and p.prosrc ~* 'create\s+(global\s+|local\s+)?(temp|temporary)\s+table';
  if bad is not null then raise exception 'FAIL: a temporary table is made in: %', bad; end if;

  select string_agg(p.proname || ' [' || coalesce(sp.v, 'none') || ']', ', ' order by p.proname) into bad
    from pg_proc p
    left join lateral (select substring(c from 13) as v from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%') sp on true
   where p.pronamespace = 'public'::regnamespace and p.prosecdef
     and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
     and not (sp.v in ('', '""') or sp.v ~* ',\s*"?pg_temp"?\s*$');
  if bad is not null then raise exception 'FAIL: SECURITY DEFINER without a search_path that ends in pg_temp (or is empty): %', bad; end if;

  select string_agg(p.proname, ', ' order by p.proname) into bad
    from pg_proc p
   where p.pronamespace = 'public'::regnamespace and p.prosecdef
     and (has_function_privilege('anon', p.oid, 'execute')
          or exists (select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a where a.grantee = 0 and a.privilege_type = 'EXECUTE'))
     -- Asked by row-level security for whoever is reading; they tell an
     -- anonymous visitor nothing (null, false).
     and p.proname not in ('app_uid', 'is_active_member');
  if bad is not null then raise exception 'FAIL: SECURITY DEFINER open to anonymous visitors: %', bad; end if;

  select string_agg(p.proname, ', ' order by p.proname) into bad
    from pg_proc p
   where p.pronamespace = 'public'::regnamespace and p.prosecdef and p.prorettype <> 'trigger'::regtype
     and has_function_privilege('authenticated', p.oid, 'execute')
     and p.prosrc !~* 'app_uid\(|auth\.uid\(|is_app_owner\(|is_active_member\(|app_owner';
  if bad is not null then raise exception 'FAIL: SECURITY DEFINER callable by any signed-in person with no check of who calls: %', bad; end if;

  select string_agg(p.proname, ', ' order by p.proname) into bad
    from pg_proc p
   where p.pronamespace = 'public'::regnamespace and p.prosecdef
     and has_function_privilege('authenticated', p.oid, 'execute')
     and pg_get_function_arguments(p.oid) ~* '\m(p_user|uid|user_id|p_uid)\M[^,]*uuid'
     and p.prosrc !~* 'is_app_owner\(|app_owner';
  if bad is not null then raise exception 'FAIL: handed a person''s id and no owner check: %', bad; end if;

  select string_agg(p.proname, ', ' order by p.proname) into bad
    from pg_proc p
   where p.pronamespace = 'public'::regnamespace and p.prosecdef and p.prorettype = 'trigger'::regtype
     and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute'));
  if bad is not null then raise exception 'FAIL: a SECURITY DEFINER trigger function can be called directly: %', bad; end if;

  select string_agg(c.relname, ', ' order by c.relname) into bad
    from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and not c.relrowsecurity
     and c.relname <> 'dbsec_before';
  if bad is not null then raise exception 'FAIL: tables without row-level security: %', bad; end if;

  select string_agg(polrelid::regclass::text || '/' || polname, ', ') into bad
    from pg_policy where polrelid in (select oid from pg_class where relnamespace = 'public'::regnamespace)
     and (0 = any(polroles) or 'anon'::regrole = any(polroles));
  if bad is not null then raise exception 'FAIL: policies that speak to anonymous visitors: %', bad; end if;

  select string_agg(c.relname, ', ' order by c.relname) into bad
    from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'v'
     and not (coalesce(c.reloptions, '{}') @> array['security_invoker=true']);
  if bad is not null then raise exception 'FAIL: views that run with their owner''s rights: %', bad; end if;
end $$;

-- ---- Part 2: behaviour -------------------------------------------------
create temporary table counts_before as
  select (select count(*) from public.jobs) jobs, (select count(*) from public.answers) answers, (select count(*) from public.profile) profiles,
         (select md5(string_agg(to_jsonb(j)::text, '|' order by j.id)) from public.jobs j) jobs_sum,
         (select md5(string_agg(to_jsonb(a)::text, '|' order by a.id)) from public.answers a) answers_sum,
         (select md5(string_agg(to_jsonb(p)::text, '|' order by p.user_id)) from public.profile p) profile_sum;
grant select on counts_before to authenticated, anon;
grant select on public.dbsec_before to authenticated;

-- An anonymous visitor: refused at the door, each one.
do $$
begin
  set local role anon;
  begin perform public.audit_past_applications(); raise exception 'FAIL: anonymous ran the audit';
  exception when insufficient_privilege then null; end;
  begin perform public.reconsider_posting(gen_random_uuid(), true); raise exception 'FAIL: anonymous ran reconsider_posting';
  exception when insufficient_privilege then null; end;
  begin perform public.app_uid_or_owner(); raise exception 'FAIL: anonymous was given the owner''s id';
  exception when insufficient_privilege then null; end;
  begin perform public.request_access('x'); raise exception 'FAIL: anonymous ran request_access';
  exception when insufficient_privilege then null; end;
  begin perform public.schema_report(); raise exception 'FAIL: anonymous ran schema_report';
  exception when insufficient_privilege then null; end;
  begin perform public.archive_path_locked('x'); raise exception 'FAIL: anonymous asked about an archive path';
  exception when insufficient_privilege then null; end;
  if (select count(*) from public.jobs) <> 0 or (select count(*) from public.answers) <> 0 or (select count(*) from public.profile) <> 0 then
    raise exception 'FAIL: anonymous read rows';
  end if;
end $$;

-- A person whose access is still pending: signed in, not a member.
do $$
declare r jsonb;
begin
  set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000a4';
  set local role authenticated;
  r := public.audit_past_applications();
  if r ->> 'error' is null then raise exception 'FAIL: a pending person ran the audit: %', r; end if;
  reset role;
  if exists (select 1 from public.past_application_audit) then raise exception 'FAIL: a pending person''s call wrote rows'; end if;
end $$;

-- Member B first, so there is something of somebody else's to disturb.
do $$
declare r jsonb;
begin
  set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000a3';
  set local role authenticated;
  r := public.audit_past_applications();
  if r is distinct from (select ret from public.dbsec_before where who = '00000000-0000-4000-8000-0000000000a3') then
    raise exception 'FAIL: the corrected audit returns something else for B: %', r;
  end if;
end $$;
create temporary table b_rows as select md5(string_agg(to_jsonb(x)::text, '|' order by x.job_id)) s, count(*) n from public.past_application_audit x where x.user_id = '00000000-0000-4000-8000-0000000000a3';

-- Member A, whose every stored word is hostile, and who also names B in
-- the owner's header.
do $$
declare r jsonb; a jsonb; q text; bjob uuid; res jsonb;
begin
  set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000a2';
  set local request.headers = '{"x-act-as":"00000000-0000-4000-8000-0000000000a3"}';
  set local role authenticated;
  if public.app_uid() <> '00000000-0000-4000-8000-0000000000a2' then raise exception 'FAIL: a member acted as another by naming them'; end if;
  r := public.audit_past_applications();
  if r is distinct from (select ret from public.dbsec_before where who = '00000000-0000-4000-8000-0000000000a2') then
    raise exception 'FAIL: the corrected audit returns something else for A: % (was %)', r, (select ret from public.dbsec_before where who = '00000000-0000-4000-8000-0000000000a2');
  end if;
  if (r ->> 'rows')::int < 1 then raise exception 'FAIL: nothing was audited for A, so nothing was tested: %', r; end if;
  -- A sees their own rows only, and the hostile words came through as words.
  if exists (select 1 from public.past_application_audit where user_id <> '00000000-0000-4000-8000-0000000000a2') then raise exception 'FAIL: A reads another person''s audit'; end if;
  select coalesce(jsonb_agg(to_jsonb(x) - 'built_at' - 'id' order by x.job_id), '[]') into a from public.past_application_audit x;
  if a is distinct from (select audit from public.dbsec_before where who = '00000000-0000-4000-8000-0000000000a2') then raise exception 'FAIL: A''s audit rows differ from the old function''s'; end if;
  select string_agg(e ->> 'answer', ' ') into q from public.past_application_audit x, jsonb_array_elements(x.answers) e;
  if q is null or position('update public.profile' in q) = 0 then raise exception 'FAIL: the hostile answer is not in the audit as text: %', q; end if;
  -- Somebody else's posting cannot be reconsidered, with or without the confirmation.
  reset role;
  select id into bjob from public.jobs where url = 'b/2';
  set local role authenticated;
  res := public.reconsider_posting(bjob, true);
  if coalesce(res ->> 'state', '') in ('queued', 'warning') then raise exception 'FAIL: A reconsidered B''s posting: %', res; end if;
  -- Owner-only things refuse a member.
  if public.archive_path_locked('anything') is not true then raise exception 'FAIL: a member was told about an archive path'; end if;
  begin perform public.schema_export(); raise exception 'FAIL: a member exported the schema';
  exception when others then if sqlerrm not like '%owner only%' then raise; end if; end;
  begin perform public.schema_report(); raise exception 'FAIL: a member read the schema report';
  exception when others then if sqlerrm not like '%owner only%' then raise; end if; end;
  begin perform public.admin_reset_workspace('00000000-0000-4000-8000-0000000000a3'); raise exception 'FAIL: a member reset another''s workspace';
  exception when others then if sqlerrm like 'FAIL:%' then raise; end if; end;
  begin perform public.archive_plan('00000000-0000-4000-8000-0000000000a3'); raise exception 'FAIL: a member planned another''s archive';
  exception when others then if sqlerrm like 'FAIL:%' then raise; end if; end;
end $$;

-- After every hostile word had its chance: every table is there, nothing
-- of anybody's changed but the audit lists, B's list is as B left it, and
-- no grant moved.
do $$
declare c record;
begin
  select * into c from counts_before;
  if to_regclass('public.jobs') is null or to_regclass('public.profile') is null or to_regclass('public.answers') is null then raise exception 'FAIL: a table is gone'; end if;
  if (select count(*) from public.jobs) <> c.jobs or (select count(*) from public.answers) <> c.answers or (select count(*) from public.profile) <> c.profiles then raise exception 'FAIL: rows were added or removed'; end if;
  if (select md5(string_agg(to_jsonb(j)::text, '|' order by j.id)) from public.jobs j) <> c.jobs_sum then raise exception 'FAIL: a posting changed'; end if;
  if (select md5(string_agg(to_jsonb(a)::text, '|' order by a.id)) from public.answers a) <> c.answers_sum then raise exception 'FAIL: an answer changed'; end if;
  if (select md5(string_agg(to_jsonb(p)::text, '|' order by p.user_id)) from public.profile p) <> c.profile_sum then raise exception 'FAIL: a profile changed'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '|' order by x.job_id)) from public.past_application_audit x where x.user_id = '00000000-0000-4000-8000-0000000000a3') <> (select s from b_rows) then raise exception 'FAIL: B''s audit rows changed when A ran theirs'; end if;
  if has_table_privilege('anon', 'public.past_application_audit', 'select') then raise exception 'FAIL: a grant moved'; end if;
end $$;

-- The owner, acting for B by the owner's header (how the reporters run):
-- B's rows, nobody else's.
do $$
declare r jsonb;
begin
  set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000a1';
  set local request.headers = '{"x-act-as":"00000000-0000-4000-8000-0000000000a3"}';
  set local role authenticated;
  if public.app_uid() <> '00000000-0000-4000-8000-0000000000a3' then raise exception 'FAIL: the owner''s header was not honoured'; end if;
  r := public.audit_past_applications();
  if r is distinct from (select ret from public.dbsec_before where who = '00000000-0000-4000-8000-0000000000a3') then raise exception 'FAIL: the owner acting for B got something else: %', r; end if;
  if public.archive_path_locked('no/such/path') is not false then raise exception 'FAIL: the owner is not told an unlocked path is unlocked'; end if;
end $$;

select 'dbsec: ok';

-- Sent by the person themselves: never on the audit list (migration
-- 20261130161000), and one already there leaves at the next look.
do $$
declare r jsonb; n int;
begin
  update public.jobs set apply_mode = 'by_hand' where url = 'b/1';
  set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000a3';
  set local role authenticated;
  r := public.audit_past_applications();
  select count(*) into n from public.past_application_audit x join public.jobs j on j.id = x.job_id where j.url = 'b/1';
  if n <> 0 then raise exception 'FAIL: an application the person sent by hand is on the audit list'; end if;
  if (r ->> 'sent')::int <> 1 then raise exception 'FAIL: by-hand counted among the audited: %', r; end if;
end $$;

select 'dbsec: by hand ok';
