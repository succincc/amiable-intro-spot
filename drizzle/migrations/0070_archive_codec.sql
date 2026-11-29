-- ============================================================================
-- Archive files that last longer in the free file store, and the store
-- measured (docs/STORAGE.md, "Making the file store last").
--
-- Structure and functions only: applying this changes no row, writes no
-- file and removes none.
--
-- 1. A second way to compress a file: brotli (archive.mjs, codec 'br'),
--    named <user>/<period>[.slim][.pN].jsonl.br. Measured on made-up files
--    shaped like the real ones (archivebench.mjs), brotli with a 16 MB
--    window keeps a person's month in markedly fewer bytes than gzip: the
--    month's tailored resumes are near copies of each other and postings of
--    one employer share their paragraphs, which gzip's 32 KB window cannot
--    see. Files already written stay as they are (gzip); each ledger row
--    says which (codec).
-- 2. archive_plan says, for a file left half done, its path, hash, size and
--    codec, so archive.mjs reads the stored file back and checks it against
--    the ledger before it goes on removing rows against it.
-- 3. Copies of nothing: a file stored with no ledger row (a run stopped
--    between storing and recording it, or the rows changed in between), and
--    a file recorded but never acted on for a week (its rows changed since,
--    so it can never be acted on), are the owner's to let go. Neither has had
--    a row removed or slimmed against it (that needs a ledger row in state
--    removing or removed), so the database still holds everything in them.
--    archive_orphans lists them (counts and sizes; the names go only to the
--    owner's runner, which deletes through the store, never printed).
-- 4. storage_usage(): what the free plan counts, measured: the database's
--    size, each bucket's objects and bytes, the largest object, the
--    archive by state and codec, uploaded files that are the same file
--    stored twice in one person's folder. Counts and sizes only.
-- ============================================================================

set lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- 1. The codec.
-- ---------------------------------------------------------------------------
alter table public.archive_ledger add column if not exists codec text not null default 'gzip';
alter table public.archive_ledger drop constraint if exists archive_ledger_codec_check;
alter table public.archive_ledger add constraint archive_ledger_codec_check check (codec in ('gzip', 'br'));
comment on column public.archive_ledger.codec is 'how the file is compressed: gzip (.jsonl.gz) or brotli (.jsonl.br); sha256 is of the text inside either way';

create or replace function public.archive_object_path(p_user uuid, p_kind text, p_period text, p_part integer, p_codec text)
returns text
language sql
immutable
as $$
  select p_user::text || '/' || p_period
    || case when p_kind = 'slim' then '.slim' else '' end
    || case when p_part > 1 then '.p' || p_part::text else '' end
    || case when p_codec = 'br' then '.jsonl.br' else '.jsonl.gz' end
$$;
revoke all on function public.archive_object_path(uuid, text, text, integer, text) from public, anon;
grant execute on function public.archive_object_path(uuid, text, text, integer, text) to authenticated;

alter table public.archive_ledger drop constraint if exists archive_ledger_path;
alter table public.archive_ledger add constraint archive_ledger_path check (path = public.archive_object_path(user_id, kind, period, part, codec));

-- (c) of 20261129100000, with the codec: the path must be this person's for
-- the part due, in the codec named. A recorded part not yet acted on may be
-- replaced in either codec (the file it named becomes a copy of nothing,
-- let go by archive_orphans).
drop function if exists public.archive_record2(uuid, text, text, jsonb, jsonb, bigint, bigint, text, text);
create or replace function public.archive_record2(
  p_user uuid, p_kind text, p_period text, p_cut jsonb, p_digest jsonb, p_bytes bigint, p_raw_bytes bigint,
  p_sha256 text, p_path text, p_codec text default 'gzip')
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  d jsonb;
  stored bigint;
  v_part integer;
  lid bigint;
begin
  if not public.is_app_owner() then
    raise exception 'owner only';
  end if;
  if p_kind not in ('rows', 'slim') or p_period !~ '^[0-9]{4}(-(0[1-9]|1[0-2]))?$' then
    raise exception 'not an archive period';
  end if;
  if coalesce(p_codec, '') not in ('gzip', 'br') then
    raise exception 'not an archive codec';
  end if;
  perform public.archive_cut_check(p_cut);
  v_part := public.archive_next_part(p_user, p_kind, p_period);
  if p_path is distinct from public.archive_object_path(p_user, p_kind, p_period, v_part, p_codec) then
    raise exception 'not this person''s archive path';
  end if;
  select coalesce((o.metadata ->> 'size')::bigint, -1) into stored
    from storage.objects o where o.bucket_id = 'archive' and o.name = p_path;
  if not found then
    raise exception 'the archive file is not stored';
  end if;
  if stored <> p_bytes then
    raise exception 'the stored file is not the size written';
  end if;
  d := public.archive_digest2(p_user, p_period, p_kind, p_cut);
  if d is distinct from p_digest then
    raise exception 'the file does not hold exactly these rows';
  end if;
  if (select sum((v ->> 'rows')::bigint) from jsonb_each(d) as e(k, v)) = 0 then
    raise exception 'nothing to archive';
  end if;
  insert into public.archive_ledger as l (user_id, period, kind, part, format, codec, cutoffs, row_counts, ids_digest, bytes, raw_bytes, sha256, path)
  values (p_user, p_period, p_kind, v_part, 2, p_codec, p_cut, (select jsonb_object_agg(k, v -> 'rows') from jsonb_each(d) as e(k, v)), d,
          p_bytes, p_raw_bytes, p_sha256, p_path)
  on conflict (user_id, kind, period, part) do update
    set row_counts = excluded.row_counts, ids_digest = excluded.ids_digest, bytes = excluded.bytes, format = 2,
        codec = excluded.codec, path = excluded.path,
        cutoffs = excluded.cutoffs, raw_bytes = excluded.raw_bytes, sha256 = excluded.sha256, created_at = now()
    where l.state = 'recorded'
  returning l.id into lid;
  if lid is null then
    raise exception 'already archived and removed';
  end if;
  return lid;
end;
$$;
revoke all on function public.archive_record2(uuid, text, text, jsonb, jsonb, bigint, bigint, text, text, text) from public, anon;
grant execute on function public.archive_record2(uuid, text, text, jsonb, jsonb, bigint, bigint, text, text, text) to authenticated;

-- The policy, saying which codecs the ledger takes.
create or replace function public.archive_policy()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  s record;
  p jsonb;
begin
  if not public.is_app_owner() then
    raise exception 'owner only';
  end if;
  select * into s from public.archive_sizes();
  p := public.archive_policy_for(s.db_bytes);
  return p || jsonb_build_object(
    'db_bytes', s.db_bytes,
    'store_bytes', s.store_bytes,
    'store_limit_bytes', 1024 * 1048576::bigint,
    'may_write', s.store_bytes < (1024 * 1048576::bigint * 9) / 10,
    'codecs', jsonb_build_array('gzip', 'br'),
    'cut', jsonb_build_object(
      'slim_before', now() - make_interval(days => (p ->> 'slim_days')::int),
      'evidence_before', now() - make_interval(days => (p ->> 'evidence_days')::int),
      'low_before', now() - make_interval(days => (p ->> 'low_days')::int),
      'queue_before', coalesce(now() - make_interval(days => (p ->> 'queue_days')::int), '-infinity'::timestamptz)));
end;
$$;
revoke all on function public.archive_policy() from public, anon;
grant execute on function public.archive_policy() to authenticated;

-- ---------------------------------------------------------------------------
-- 2. The plan, with what a half-done file must be checked against.
-- ---------------------------------------------------------------------------
create or replace function public.archive_plan(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  pol jsonb;
  cut jsonb;
  out jsonb := '[]'::jsonb;
  k text;
  rec record;
begin
  if not public.is_app_owner() then
    raise exception 'owner only';
  end if;
  pol := public.archive_policy();
  cut := pol -> 'cut';
  foreach k in array array['slim', 'rows'] loop
    for rec in
      with s as (select * from public.archive_set2(p_user, 'all', k, cut)),
      g as (
        select to_char(s.at at time zone 'UTC', 'YYYY-MM') as period, s.tbl, count(*) as n,
               coalesce(sum(case
                 when s.tbl = 'jobs' and k = 'slim' then coalesce(pg_column_size(j.description), 0) + coalesce(pg_column_size(j.tailored_resume), 0)
                                                       + coalesce(pg_column_size(j.score_reason), 0) + coalesce(pg_column_size(j.ats_gaps), 0)
                 when s.tbl = 'jobs' then pg_column_size(j.*)
                 when s.tbl = 'emails' and k = 'slim' then coalesce(pg_column_size(e.body), 0) + coalesce(pg_column_size(e.reply_draft), 0)
                 when s.tbl = 'emails' then pg_column_size(e.*)
                 else 0 end), 0) as b
        from s
        left join public.jobs j on s.tbl = 'jobs' and j.id = s.uid
        left join public.emails e on s.tbl = 'emails' and e.id = s.uid
        group by 1, 2
      )
      select g.period, jsonb_object_agg(g.tbl, g.n) as rows, sum(g.b)::bigint as bytes
      from g group by g.period order by g.period
    loop
      out := out || jsonb_build_object(
        'kind', k, 'period', rec.period, 'rows', rec.rows, 'bytes', rec.bytes,
        'part', public.archive_next_part(p_user, k, rec.period),
        'path', public.archive_object_path(p_user, k, rec.period, public.archive_next_part(p_user, k, rec.period)));
    end loop;
  end loop;
  return jsonb_build_object(
    'policy', pol,
    'todo', out,
    'resume', (select coalesce(jsonb_agg(jsonb_build_object('kind', l.kind, 'period', l.period, 'part', l.part, 'format', l.format,
                                                             'path', l.path, 'sha256', l.sha256, 'bytes', l.bytes, 'codec', l.codec) order by l.id), '[]'::jsonb)
               from public.archive_ledger l where l.user_id = p_user and l.state = 'removing'),
    'archived', (select jsonb_build_object('files', count(*), 'bytes', coalesce(sum(bytes), 0), 'raw_bytes', coalesce(sum(raw_bytes), 0),
                   'done', count(*) filter (where state = 'removed'))
                 from public.archive_ledger where user_id = p_user),
    'stubs', (select count(*) from public.archive_stubs where user_id = p_user),
    'fingerprints', (select count(*) from public.posting_seen where user_id = p_user and why = 'archived'));
end;
$$;
revoke all on function public.archive_plan(uuid) from public, anon;
grant execute on function public.archive_plan(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Copies of nothing.
-- ---------------------------------------------------------------------------
-- The names archive files have; nothing else in the bucket is ever let go.
create or replace function public.archive_name_pattern()
returns text
language sql
immutable
as $$
  select '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9]{4}(-(0[1-9]|1[0-2]))?(\.slim)?(\.p[0-9]{1,4})?\.jsonl\.(gz|br)$'::text
$$;
revoke all on function public.archive_name_pattern() from public, anon;
grant execute on function public.archive_name_pattern() to authenticated;

-- Report (p_dry): how many files, and bytes, are stored with no ledger row
-- (a day old or more), and how many ledger rows were recorded a week ago or
-- more and never acted on. Not dry: those ledger rows are let go (their
-- files then have no ledger row) and the names of the files with no ledger
-- row are returned, for the runner to delete through the store. A file any
-- ledger row in state removing or removed names is never among them: it
-- is the only copy of what was removed against it.
create or replace function public.archive_orphans(p_dry boolean default true, p_max integer default 500)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  lim integer := greatest(1, least(coalesce(p_max, 500), 1000));
  stale bigint;
  forgot integer := 0;
  n bigint;
  b bigint;
  names jsonb := '[]'::jsonb;
begin
  if not public.is_app_owner() then
    raise exception 'owner only';
  end if;
  select count(*) into stale from public.archive_ledger l
   where l.state = 'recorded' and l.created_at < now() - interval '7 days';
  if not coalesce(p_dry, true) and stale > 0 then
    delete from public.archive_ledger l
     where l.state = 'recorded' and l.created_at < now() - interval '7 days'
       and not exists (select 1 from public.archive_pending p where p.ledger_id = l.id)
       and not exists (select 1 from public.archive_stubs s where s.ledger_id = l.id)
       and not exists (select 1 from public.jobs j where j.archive_ref = l.id)
       and not exists (select 1 from public.emails e where e.archive_ref = l.id);
    get diagnostics forgot = row_count;
  end if;
  select count(*), coalesce(sum((o.metadata ->> 'size')::bigint), 0) into n, b
    from storage.objects o
   where o.bucket_id = 'archive' and o.created_at < now() - interval '1 day'
     and o.name ~ public.archive_name_pattern()
     and not exists (select 1 from public.archive_ledger l where l.path = o.name);
  if not coalesce(p_dry, true) then
    select coalesce(jsonb_agg(x.name), '[]'::jsonb) into names from (
      select o.name from storage.objects o
       where o.bucket_id = 'archive' and o.created_at < now() - interval '1 day'
          and o.name ~ public.archive_name_pattern()
          and not exists (select 1 from public.archive_ledger l where l.path = o.name)
       order by o.name limit lim) x;
  end if;
  return jsonb_build_object('files', n, 'bytes', b, 'stale_records', stale, 'records_let_go', forgot, 'names', names);
end;
$$;
revoke all on function public.archive_orphans(boolean, integer) from public, anon;
grant execute on function public.archive_orphans(boolean, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. What the free plan counts, measured.
-- ---------------------------------------------------------------------------
create or replace function public.storage_usage()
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
    'database_bytes', pg_database_size(current_database()),
    'buckets', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'bucket', x.bucket_id, 'objects', x.n, 'bytes', x.b, 'largest', x.mx, 'folders', x.folders) order by x.b desc), '[]'::jsonb)
      from (select o.bucket_id, count(*) as n, coalesce(sum((o.metadata ->> 'size')::bigint), 0) as b,
                    coalesce(max((o.metadata ->> 'size')::bigint), 0) as mx,
                    count(distinct split_part(o.name, '/', case when o.name like 'u/%' then 2 else 1 end)) as folders
            from storage.objects o group by o.bucket_id) x),
    -- The same file stored twice in one person's folder (same size and
    -- checksum as the store gives them): what keying uploads by their
    -- content would save. Never compared across people.
    'same_file_twice', (
      select jsonb_build_object('copies', coalesce(sum(c.n - 1), 0), 'bytes', coalesce(sum((c.n - 1) * c.size), 0))
      from (select split_part(o.name, '/', 2) as who, (o.metadata ->> 'size')::bigint as size, o.metadata ->> 'eTag' as etag, count(*) as n
              from storage.objects o
              where o.bucket_id = 'artifacts' and o.name like 'u/%' and o.metadata ->> 'eTag' is not null
             group by 1, 2, 3 having count(*) > 1) c),
    'archive', (
      select coalesce(jsonb_agg(jsonb_build_object('state', y.state, 'kind', y.kind, 'codec', y.codec, 'files', y.n, 'bytes', y.b, 'raw_bytes', y.rb) order by y.state, y.kind, y.codec), '[]'::jsonb)
      from (select l.state, l.kind, l.codec, count(*) as n, sum(l.bytes) as b, sum(l.raw_bytes) as rb
              from public.archive_ledger l group by 1, 2, 3) y),
    'people_with_archives', (select count(distinct user_id) from public.archive_ledger),
    'stubs', (select count(*) from public.archive_stubs),
    'fingerprints', (select count(*) from public.posting_seen where why = 'archived'));
end;
$$;
revoke all on function public.storage_usage() from public, anon;
grant execute on function public.storage_usage() to authenticated;

-- ---------------------------------------------------------------------------
-- 5. The files: the brotli names in the same private folders.
-- ---------------------------------------------------------------------------
drop policy if exists "app owner writes archive" on storage.objects;
create policy "app owner writes archive" on storage.objects for insert to authenticated
  with check (bucket_id = 'archive' and (select public.is_app_owner())
    and name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9]{4}(-(0[1-9]|1[0-2]))?(\.slim)?(\.p[0-9]{1,4})?\.jsonl\.(gz|br)$');

drop policy if exists "app owner replaces unremoved archive" on storage.objects;
create policy "app owner replaces unremoved archive" on storage.objects for update to authenticated
  using (bucket_id = 'archive' and (select public.is_app_owner()) and not public.archive_path_locked(name))
  with check (bucket_id = 'archive' and (select public.is_app_owner()) and not public.archive_path_locked(name)
    and name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9]{4}(-(0[1-9]|1[0-2]))?(\.slim)?(\.p[0-9]{1,4})?\.jsonl\.(gz|br)$');

notify pgrst, 'reload schema';