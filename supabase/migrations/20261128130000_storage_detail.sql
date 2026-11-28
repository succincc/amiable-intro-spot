-- ============================================================================
-- storage_detail(): what each table holds, by kind of space, and whether
-- each index is used. For storage.mjs; the owner only; reads statistics,
-- changes nothing.
--
--   heap / toast / indexes   physical bytes of the table, its out-of-line
--                            text, and its indexes
--   live / dead              rows in use, and rows removed or replaced whose
--                            space is reused once vacuumed (not returned to
--                            the file system)
--   last vacuum              when that space was last made reusable
--   index scans              how often each index was used since statistics
--                            were last reset; 0 on a large index is a
--                            candidate to drop (said, never done here)
-- ============================================================================

create or replace function public.storage_detail()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_app_owner() then
    raise exception 'owner only';
  end if;
  return jsonb_build_object(
    'tables', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'name', c.relname,
        'heap', pg_relation_size(c.oid),
        'toast', coalesce(pg_total_relation_size(nullif(c.reltoastrelid, 0)), 0),
        'indexes', pg_indexes_size(c.oid),
        'live', coalesce(s.n_live_tup, 0),
        'dead', coalesce(s.n_dead_tup, 0),
        'last_vacuum', greatest(s.last_vacuum, s.last_autovacuum)
      ) order by pg_total_relation_size(c.oid) desc), '[]'::jsonb)
      from pg_class c
      left join pg_stat_user_tables s on s.relid = c.oid
      where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'),
    'indexes', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'table', i.relname,
        'index', i.indexrelname,
        'bytes', pg_relation_size(i.indexrelid),
        'scans', i.idx_scan
      ) order by pg_relation_size(i.indexrelid) desc), '[]'::jsonb)
      from pg_stat_user_indexes i
      where i.schemaname = 'public'),
    'stats_since', (select stats_reset from pg_stat_database where datname = current_database())
  );
end;
$$;
revoke all on function public.storage_detail() from public, anon;
grant execute on function public.storage_detail() to authenticated;
