-- ============================================================================
-- The whole structure of the public schema, as the database itself states it,
-- so it can be rebuilt from the repository (supabase/baseline/, rebuild.mjs).
--
-- Owner only. Structure only: no row of anybody's data, no secret. Every
-- part is in the database's own words (pg_get_functiondef, pg_get_indexdef,
-- pg_get_constraintdef, pg_get_triggerdef, pg_get_viewdef, pg_get_expr), so
-- what is rebuilt is what runs, not what a migration once meant.
-- ============================================================================

create or replace function public.schema_export()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  out jsonb;
begin
  if not public.is_app_owner() then
    raise exception 'owner only';
  end if;
  select jsonb_build_object(
    'extensions', (select coalesce(jsonb_agg(extname order by extname), '[]') from pg_extension),
    'enums', (
      select coalesce(jsonb_object_agg(t.typname, (select jsonb_agg(e.enumlabel order by e.enumsortorder) from pg_enum e where e.enumtypid = t.oid)), '{}')
      from pg_type t where t.typnamespace = 'public'::regnamespace and t.typtype = 'e'),
    'sequences', (
      select coalesce(jsonb_agg(c.relname order by c.relname), '[]')
      from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'S'
        and not exists (select 1 from pg_depend d where d.objid = c.oid and d.deptype in ('a', 'i'))),
    'tables', (
      select coalesce(jsonb_object_agg(c.relname, jsonb_build_object(
        'rls', c.relrowsecurity,
        'force_rls', c.relforcerowsecurity,
        'columns', (
          select jsonb_agg(jsonb_build_object(
            'name', a.attname,
            'type', format_type(a.atttypid, a.atttypmod),
            'not_null', a.attnotnull,
            'default', pg_get_expr(ad.adbin, ad.adrelid),
            'identity', nullif(a.attidentity, ''),
            'generated', nullif(a.attgenerated, '')) order by a.attnum)
          from pg_attribute a
          left join pg_attrdef ad on ad.adrelid = a.attrelid and ad.adnum = a.attnum
          where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped),
        'constraints', (
          select coalesce(jsonb_agg(jsonb_build_object('name', k.conname, 'type', k.contype, 'def', pg_get_constraintdef(k.oid)) order by k.contype, k.conname), '[]')
          from pg_constraint k where k.conrelid = c.oid),
        'indexes', (
          select coalesce(jsonb_agg(pg_get_indexdef(i.indexrelid) order by 1), '[]')
          from pg_index i
          where i.indrelid = c.oid
            and not exists (select 1 from pg_constraint k where k.conindid = i.indexrelid and k.conrelid = c.oid)),
        'triggers', (
          select coalesce(jsonb_agg(pg_get_triggerdef(t.oid) order by t.tgname), '[]')
          from pg_trigger t where t.tgrelid = c.oid and not t.tgisinternal),
        'policies', (
          select coalesce(jsonb_agg(jsonb_build_object(
            'name', p.polname,
            'cmd', p.polcmd,
            'permissive', p.polpermissive,
            'roles', (select coalesce(jsonb_agg(case when r = 0 then 'public' else r::regrole::text end), '[]') from unnest(p.polroles) r),
            'using', pg_get_expr(p.polqual, p.polrelid),
            'check', pg_get_expr(p.polwithcheck, p.polrelid)) order by p.polname), '[]')
          from pg_policy p where p.polrelid = c.oid),
        'grants', (
          select coalesce(jsonb_agg(g.grantee || ':' || g.privilege_type order by g.grantee, g.privilege_type), '[]')
          from information_schema.role_table_grants g
          where g.table_schema = 'public' and g.table_name = c.relname
            and g.grantee in ('anon', 'authenticated', 'service_role'))
      )), '{}')
      from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')),
    'views', (
      select coalesce(jsonb_object_agg(c.relname, jsonb_build_object(
        'def', pg_get_viewdef(c.oid),
        'options', c.reloptions,
        'grants', (
          select coalesce(jsonb_agg(g.grantee || ':' || g.privilege_type order by g.grantee, g.privilege_type), '[]')
          from information_schema.role_table_grants g
          where g.table_schema = 'public' and g.table_name = c.relname
            and g.grantee in ('anon', 'authenticated', 'service_role')))), '{}')
      from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'v'),
    'functions', (
      select coalesce(jsonb_object_agg(p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')', jsonb_build_object(
        'def', pg_get_functiondef(p.oid),
        'execute', (
          select coalesce(jsonb_agg(r.rolname order by r.rolname), '[]')
          from pg_roles r
          where r.rolname in ('anon', 'authenticated', 'service_role', 'public')
            and has_function_privilege(r.oid, p.oid, 'execute')))), '{}')
      from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind in ('f', 'p')
        -- an extension's own functions come back with the extension
        and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')),
    'publication', (
      select coalesce(jsonb_agg(pt.tablename order by pt.tablename), '[]')
      from pg_publication_tables pt where pt.pubname = 'supabase_realtime' and pt.schemaname = 'public'),
    'storage_buckets', (
      select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'public', b.public) order by b.id), '[]')
      from storage.buckets b),
    'storage_policies', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'name', p.polname, 'cmd', p.polcmd, 'permissive', p.polpermissive,
        'roles', (select coalesce(jsonb_agg(case when r = 0 then 'public' else r::regrole::text end), '[]') from unnest(p.polroles) r),
        'using', pg_get_expr(p.polqual, p.polrelid),
        'check', pg_get_expr(p.polwithcheck, p.polrelid)) order by p.polname), '[]')
      from pg_policy p where p.polrelid = 'storage.objects'::regclass)
  ) into out;
  return out;
end;
$$;

revoke all on function public.schema_export() from public, anon;
grant execute on function public.schema_export() to authenticated;
