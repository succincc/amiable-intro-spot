-- ============================================================================
-- Shared description packs: a public posting's text kept once for everybody
-- who archived an application to it, while each person's own retrieval
-- still gets back every row whole (docs/STORAGE.md, "Shared description
-- packs").
--
-- Structure and functions only: applying this changes no row, writes no
-- file and removes none. archive.mjs uses packs only once this is applied
-- (it asks for archive_pack_secret; before, it writes as before).
--
-- 1. A pack is a file in the private 'archive' bucket at
--    packs/<sha256 of its text>.jsonl.br: content-addressed, so a pack's
--    name is its checksum and anybody reading it can check it whole. It
--    holds job descriptions only (public posting text), each encrypted on
--    its own: AES-256-GCM under a key derived from the text itself and a
--    secret the database keeps for the owner (archive_pack_secret). The
--    same text always gives the same entry, so two people's copies are one
--    entry. The key is written only in the files of the people whose own
--    rows held that text: every approved member may read a pack, and each
--    can open exactly the entries their own files name. Which postings
--    other people applied to is not readable from a pack (entries are
--    opaque, named by a keyed hash nobody but the owner's runner can make).
--    Resumes, mail, answers, notes and everything else private never go in
--    a pack: they stay in the person's own files.
-- 2. archive_packs and archive_pack_entries: which packs are recorded, and
--    which entry is in which pack (so a text archived again, by anybody,
--    later, is named, not stored again). The owner's only.
-- 3. A person's file names the packs it needs (archive_ledger.packs); the
--    file is recorded only once each pack is recorded and stored at its
--    recorded size; nothing is acted on against the file unless each is
--    still stored (a trigger on the ledger, before the first removal). A
--    pack is never replaced or removed while recorded (archive_path_locked),
--    and its record is let go only when no ledger row names it
--    (archive_pack_orphans): a pack a file rows were removed against holds
--    is kept for good, as the file is.
-- ============================================================================

set lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- 1. The secret entries are named and keyed with. Made here, from the
--    server's strong random source (gen_random_uuid), kept in a table no
--    one but the definer functions below can read.
-- ---------------------------------------------------------------------------
create table if not exists public.archive_pack_secret (
  id smallint primary key default 1 check (id = 1),
  secret text not null,
  created_at timestamptz not null default now()
);
alter table public.archive_pack_secret enable row level security;
revoke all on public.archive_pack_secret from public, anon, authenticated;
insert into public.archive_pack_secret (id, secret)
select 1, encode(sha256(convert_to(gen_random_uuid()::text || gen_random_uuid()::text || gen_random_uuid()::text || clock_timestamp()::text, 'UTF8')), 'base64')
on conflict (id) do nothing;

create or replace function public.archive_pack_secret()
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_app_owner() then
    raise exception 'owner only';
  end if;
  return (select secret from public.archive_pack_secret where id = 1);
end;
$$;
revoke all on function public.archive_pack_secret() from public, anon;
grant execute on function public.archive_pack_secret() to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Packs and their entries.
-- ---------------------------------------------------------------------------
create table if not exists public.archive_packs (
  id bigint generated always as identity primary key,
  sha256 text not null unique check (sha256 ~ '^[0-9a-f]{64}$'),
  path text not null unique,
  bytes bigint not null check (bytes > 0),
  raw_bytes bigint not null check (raw_bytes > 0),
  entries integer not null check (entries > 0),
  created_at timestamptz not null default now(),
  constraint archive_packs_path check (path = 'packs/' || sha256 || '.jsonl.br')
);
alter table public.archive_packs enable row level security;
revoke all on public.archive_packs from public, anon, authenticated;
comment on table public.archive_packs is 'shared description packs in the archive bucket (packs/<sha256>.jsonl.br); sha256 is of the text inside';

-- An entry's id: the first 16 bytes of HMAC-SHA256(secret, "id" || text).
create table if not exists public.archive_pack_entries (
  entry uuid primary key,
  pack_id bigint not null references public.archive_packs (id) on delete cascade
);
create index if not exists idx_archive_pack_entries_pack on public.archive_pack_entries (pack_id);
alter table public.archive_pack_entries enable row level security;
revoke all on public.archive_pack_entries from public, anon, authenticated;

alter table public.archive_ledger add column if not exists packs text[];
comment on column public.archive_ledger.packs is 'sha256 of each shared description pack the file names entries of (packs/<sha256>.jsonl.br); null when none';

-- Which of these entries are in a recorded pack already: {entry: pack sha256}.
create or replace function public.archive_pack_lookup(p_entries uuid[])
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
  if coalesce(array_length(p_entries, 1), 0) > 5000 then
    raise exception 'too many entries at once';
  end if;
  return (select coalesce(jsonb_object_agg(e.entry::text, p.sha256), '{}'::jsonb)
            from public.archive_pack_entries e join public.archive_packs p on p.id = e.pack_id
           where e.entry = any (p_entries));
end;
$$;
revoke all on function public.archive_pack_lookup(uuid[]) from public, anon;
grant execute on function public.archive_pack_lookup(uuid[]) to authenticated;

-- How many other people hold each of these posting addresses too (a posting
-- row, or an archived posting's fingerprint): {url: people}, only those
-- held by somebody else. A text held by few stays in its files, where it
-- compresses best (archive.mjs decides how many is enough: measured, an
-- entry of its own pays for itself from about three holders). Asked by
-- person and address, so each lookup is one probe of an index. Counts
-- only; who is never said.
create or replace function public.archive_pack_shared(p_user uuid, p_urls text[])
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
  if coalesce(array_length(p_urls, 1), 0) > 5000 then
    raise exception 'too many addresses at once';
  end if;
  return (
    with u as (select distinct x as url, public.url_fingerprint(x) as h from unnest(p_urls) x),
    people as (
      select m.user_id from public.members m where m.user_id <> p_user
      union select o.user_id from public.app_owner o where o.user_id <> p_user)
    select coalesce(jsonb_object_agg(c.url, c.n), '{}'::jsonb) from (
      select u.url, (select count(*) from people pe
                      where exists (select 1 from public.jobs j where j.user_id = pe.user_id and public.url_fingerprint(j.url) = u.h)
                         or exists (select 1 from public.posting_seen s where s.user_id = pe.user_id and s.url_hash = u.h and s.why = 'archived')) as n
      from u) c
     where c.n > 0);
end;
$$;
revoke all on function public.archive_pack_shared(uuid, text[]) from public, anon;
grant execute on function public.archive_pack_shared(uuid, text[]) to authenticated;

-- A pack is written and read back: record it, and its entries. Refused
-- unless the object is stored at its path at this size. Recording the same
-- pack again is a no-op (its name is its content); an entry already in
-- another pack stays there.
create or replace function public.archive_pack_record(p_sha256 text, p_bytes bigint, p_raw_bytes bigint, p_entries uuid[])
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_path text := 'packs/' || coalesce(p_sha256, '') || '.jsonl.br';
  stored bigint;
  pid bigint;
  n integer := 0;
begin
  if not public.is_app_owner() then
    raise exception 'owner only';
  end if;
  if p_sha256 is null or p_sha256 !~ '^[0-9a-f]{64}$' or coalesce(array_length(p_entries, 1), 0) = 0 then
    raise exception 'not an archive pack';
  end if;
  if array_length(p_entries, 1) > 5000 then
    raise exception 'too many entries at once';
  end if;
  select coalesce((o.metadata ->> 'size')::bigint, -1) into stored
    from storage.objects o where o.bucket_id = 'archive' and o.name = v_path;
  if not found then
    raise exception 'the archive pack is not stored';
  end if;
  if stored <> p_bytes then
    raise exception 'the stored pack is not the size written';
  end if;
  select id into pid from public.archive_packs where sha256 = p_sha256 for update;
  if pid is null then
    insert into public.archive_packs (sha256, path, bytes, raw_bytes, entries)
    values (p_sha256, v_path, p_bytes, p_raw_bytes, (select count(distinct x) from unnest(p_entries) x))
    returning id into pid;
  elsif (select bytes from public.archive_packs where id = pid) <> p_bytes then
    raise exception 'the stored pack is not the size written';
  end if;
  insert into public.archive_pack_entries (entry, pack_id)
  select distinct x, pid from unnest(p_entries) x
  on conflict (entry) do nothing;
  get diagnostics n = row_count;
  return jsonb_build_object('id', pid, 'path', v_path, 'new_entries', n);
end;
$$;
revoke all on function public.archive_pack_record(text, bigint, bigint, uuid[]) from public, anon;
grant execute on function public.archive_pack_record(text, bigint, bigint, uuid[]) to authenticated;

-- Each pack named is recorded and stored at its recorded size (the reasons
-- it is not, raised).
create or replace function public.archive_packs_check(p_packs text[])
returns void
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  x text;
begin
  foreach x in array coalesce(p_packs, '{}'::text[]) loop
    if not exists (select 1 from public.archive_packs p where p.sha256 = x) then
      raise exception 'a pack the file needs is not recorded';
    end if;
    if not exists (select 1 from public.archive_packs p join storage.objects o on o.bucket_id = 'archive' and o.name = p.path
                    where p.sha256 = x and coalesce((o.metadata ->> 'size')::bigint, -1) = p.bytes) then
      raise exception 'a pack the file needs is not stored';
    end if;
  end loop;
end;
$$;
revoke all on function public.archive_packs_check(text[]) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. A person's file names its packs.
-- ---------------------------------------------------------------------------
-- archive_record2 of 20261129120000 with the packs the file needs: each must
-- be recorded and stored at its size, and is locked against its record
-- being let go for as long as this ledger row names it.
drop function if exists public.archive_record2(uuid, text, text, jsonb, jsonb, bigint, bigint, text, text, text);
create or replace function public.archive_record2(
  p_user uuid, p_kind text, p_period text, p_cut jsonb, p_digest jsonb, p_bytes bigint, p_raw_bytes bigint,
  p_sha256 text, p_path text, p_codec text default 'gzip', p_packs text[] default null)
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
  v_packs text[];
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
  v_packs := (select array_agg(distinct x order by x) from unnest(coalesce(p_packs, '{}'::text[])) x);
  if exists (select 1 from unnest(coalesce(v_packs, '{}'::text[])) x where x !~ '^[0-9a-f]{64}$') then
    raise exception 'not an archive pack';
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
  -- The packs held while the file is recorded, so none is let go meanwhile.
  perform 1 from public.archive_packs p where p.sha256 = any (coalesce(v_packs, '{}'::text[])) for share;
  perform public.archive_packs_check(v_packs);
  d := public.archive_digest2(p_user, p_period, p_kind, p_cut);
  if d is distinct from p_digest then
    raise exception 'the file does not hold exactly these rows';
  end if;
  if (select sum((v ->> 'rows')::bigint) from jsonb_each(d) as e(k, v)) = 0 then
    raise exception 'nothing to archive';
  end if;
  insert into public.archive_ledger as l (user_id, period, kind, part, format, codec, cutoffs, row_counts, ids_digest, bytes, raw_bytes, sha256, path, packs)
  values (p_user, p_period, p_kind, v_part, 2, p_codec, p_cut, (select jsonb_object_agg(k, v -> 'rows') from jsonb_each(d) as e(k, v)), d,
          p_bytes, p_raw_bytes, p_sha256, p_path, v_packs)
  on conflict (user_id, kind, period, part) do update
    set row_counts = excluded.row_counts, ids_digest = excluded.ids_digest, bytes = excluded.bytes, format = 2,
        codec = excluded.codec, path = excluded.path, packs = excluded.packs,
        cutoffs = excluded.cutoffs, raw_bytes = excluded.raw_bytes, sha256 = excluded.sha256, created_at = now()
    where l.state = 'recorded'
  returning l.id into lid;
  if lid is null then
    raise exception 'already archived and removed';
  end if;
  return lid;
end;
$$;
revoke all on function public.archive_record2(uuid, text, text, jsonb, jsonb, bigint, bigint, text, text, text, text[]) from public, anon;
grant execute on function public.archive_record2(uuid, text, text, jsonb, jsonb, bigint, bigint, text, text, text, text[]) to authenticated;

-- Before the first row is acted on against a file (archive_apply moves it
-- from recorded to removing), every pack it names is still recorded and
-- stored at its size; otherwise nothing is acted on.
create or replace function public.archive_ledger_packs_stored()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if old.state = 'recorded' and new.state <> 'recorded' and coalesce(array_length(new.packs, 1), 0) > 0 then
    perform public.archive_packs_check(new.packs);
  end if;
  return new;
end;
$$;
revoke all on function public.archive_ledger_packs_stored() from public, anon, authenticated;
drop trigger if exists trg_archive_ledger_packs_stored on public.archive_ledger;
create trigger trg_archive_ledger_packs_stored before update of state on public.archive_ledger
  for each row execute function public.archive_ledger_packs_stored();

-- A recorded pack is never replaced or removed (its record goes first, and
-- only while no ledger row names it); a person's file as before.
create or replace function public.archive_path_locked(p_path text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.archive_ledger l where l.path = p_path and l.state in ('removing', 'removed'))
      or exists (select 1 from public.archive_packs p where p.path = p_path)
$$;
revoke all on function public.archive_path_locked(text) from public, anon;
grant execute on function public.archive_path_locked(text) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Packs of nothing: a pack stored with no record a day or more (a run
--    stopped between storing and recording it), and a pack recorded a week
--    or more that no ledger row names (the file that would have named it
--    was never recorded). Neither has had anything removed against it.
--    Report (p_dry); otherwise the records go (with their entries) and the
--    names are returned for the runner to delete through the store.
-- ---------------------------------------------------------------------------
create or replace function public.archive_pack_orphans(p_dry boolean default true, p_max integer default 200)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  lim integer := greatest(1, least(coalesce(p_max, 200), 1000));
  unref bigint;
  forgot integer := 0;
  n bigint;
  b bigint;
  names jsonb := '[]'::jsonb;
begin
  if not public.is_app_owner() then
    raise exception 'owner only';
  end if;
  select count(*) into unref from public.archive_packs p
   where p.created_at < now() - interval '7 days'
     and not exists (select 1 from public.archive_ledger l where p.sha256 = any (l.packs));
  if not coalesce(p_dry, true) and unref > 0 then
    with gone as (
      select p.id from public.archive_packs p
       where p.created_at < now() - interval '7 days'
         and not exists (select 1 from public.archive_ledger l where p.sha256 = any (l.packs))
       order by p.id limit lim
       for update skip locked)
    delete from public.archive_packs p using gone where p.id = gone.id;
    get diagnostics forgot = row_count;
  end if;
  select count(*), coalesce(sum((o.metadata ->> 'size')::bigint), 0) into n, b
    from storage.objects o
   where o.bucket_id = 'archive' and o.created_at < now() - interval '1 day'
     and o.name ~ '^packs/[0-9a-f]{64}\.jsonl\.br$'
     and not exists (select 1 from public.archive_packs p where p.path = o.name);
  if not coalesce(p_dry, true) then
    select coalesce(jsonb_agg(x.name), '[]'::jsonb) into names from (
      select o.name from storage.objects o
       where o.bucket_id = 'archive' and o.created_at < now() - interval '1 day'
         and o.name ~ '^packs/[0-9a-f]{64}\.jsonl\.br$'
         and not exists (select 1 from public.archive_packs p where p.path = o.name)
       order by o.name limit lim) x;
  end if;
  return jsonb_build_object('files', n, 'bytes', b, 'unreferenced', unref, 'records_let_go', forgot, 'names', names);
end;
$$;
revoke all on function public.archive_pack_orphans(boolean, integer) from public, anon;
grant execute on function public.archive_pack_orphans(boolean, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. What the free plan counts, with the packs (20261129120000's, and one
--    key more: packs, entries and bytes).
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
    'packs', (
      select jsonb_build_object('packs', count(*), 'entries', coalesce(sum(p.entries), 0), 'bytes', coalesce(sum(p.bytes), 0), 'raw_bytes', coalesce(sum(p.raw_bytes), 0),
                                'files_naming_packs', (select count(*) from public.archive_ledger l where coalesce(array_length(l.packs, 1), 0) > 0))
      from public.archive_packs p),
    'people_with_archives', (select count(distinct user_id) from public.archive_ledger),
    'stubs', (select count(*) from public.archive_stubs),
    'fingerprints', (select count(*) from public.posting_seen where why = 'archived'));
end;
$$;
revoke all on function public.storage_usage() from public, anon;
grant execute on function public.storage_usage() to authenticated;

-- ---------------------------------------------------------------------------
-- 6. The store: the owner writes packs under packs/; every approved member
--    may read them (each entry opens only with the key in the files of a
--    person whose rows held it); persons' folders as before.
-- ---------------------------------------------------------------------------
drop policy if exists "app owner writes archive" on storage.objects;
create policy "app owner writes archive" on storage.objects for insert to authenticated
  with check (bucket_id = 'archive' and (select public.is_app_owner())
    and (name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9]{4}(-(0[1-9]|1[0-2]))?(\.slim)?(\.p[0-9]{1,4})?\.jsonl\.(gz|br)$'
         or name ~ '^packs/[0-9a-f]{64}\.jsonl\.br$'));

drop policy if exists "app owner replaces unremoved archive" on storage.objects;
create policy "app owner replaces unremoved archive" on storage.objects for update to authenticated
  using (bucket_id = 'archive' and (select public.is_app_owner()) and not public.archive_path_locked(name))
  with check (bucket_id = 'archive' and (select public.is_app_owner()) and not public.archive_path_locked(name)
    and (name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9]{4}(-(0[1-9]|1[0-2]))?(\.slim)?(\.p[0-9]{1,4})?\.jsonl\.(gz|br)$'
         or name ~ '^packs/[0-9a-f]{64}\.jsonl\.br$'));

drop policy if exists "members read archive packs" on storage.objects;
create policy "members read archive packs" on storage.objects for select to authenticated
  using (bucket_id = 'archive' and name ~ '^packs/[0-9a-f]{64}\.jsonl\.br$' and (select public.is_active_member()));

notify pgrst, 'reload schema';
