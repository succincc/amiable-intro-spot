-- ============================================================================
-- History past its use: slimmed, let go, or archived to the person's own
-- private file storage (docs/STORAGE.md, "Beyond the first year").
--
-- Structure and functions only: applying this migration changes no row and
-- writes no file. Every step is the owner's, report first (archive.mjs,
-- storage.yml mode "archive"):
--
--   archive_report(person)   what each step below would touch: counts and
--                            sizes, never contents
--   archive_slim(person)     sent applications over a year old, quiet for a
--                            year, keep their record (address, title,
--                            employer, place, dates, status, receipt,
--                            notes, the resume sent) and lose the rest of
--                            the posting's text: description, the score's
--                            reasoning, the keyword gaps
--   archive_mail(person)     alerts and unlinked "other" mail over 90 days
--                            old removed. Never mail tied to an application,
--                            receipts, rejections, interviews, offers,
--                            anything needing action, sent mail, a reply in
--                            progress, or mail an assessment was read from
--   archive_rows(...)        one page of a person's year, for the file
--   archive_record(...)      after the file is written and read back: its
--                            hash, size and the exact rows it holds, checked
--                            against the database and the stored object
--   archive_remove(...)      only after archive_record: each archived
--                            posting's fingerprint is kept in posting_seen
--                            (why 'archived', never expiring), then the rows
--                            the file holds, and only those, are removed,
--                            with the shared description of a posting that
--                            nobody holds any more
--
-- A person's year is due three years after it ends, or one year after it
-- ends when the owner asks for it early (the cap used in full). Never
-- sooner: the first year after an application is kept whole in the
-- database. A row still in play (new, in review, queued, applying, waiting
-- for the person, the agent's current posting) or with mail or a step in
-- the last year is not history and stays.
--
-- The only evidence of a submission (the application row, its receipt, its
-- events) leaves the database only once the archive holding it is in
-- archive_ledger with its SHA-256, its stored size matches, and every row
-- it holds is the row in the database, by key, table by table.
--
-- Files: bucket "archive", path <user_id>/<period>.jsonl.gz. Each person
-- reads only their own folder; the owner's runner writes, and can replace a
-- file only while nothing of it has been removed from the database.
-- ============================================================================

set lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- 1. The ledger: one row per person and archived year.
-- ---------------------------------------------------------------------------
create table if not exists public.archive_ledger (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  period text not null check (period ~ '^[0-9]{4}$'),
  row_counts jsonb not null,
  ids_digest jsonb not null,
  bytes bigint not null check (bytes > 0),
  raw_bytes bigint not null check (raw_bytes > 0),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  path text not null,
  state text not null default 'recorded' check (state in ('recorded', 'removing', 'removed')),
  created_at timestamptz not null default now(),
  removed_at timestamptz,
  constraint archive_ledger_one_per_period unique (user_id, period),
  constraint archive_ledger_path check (path = user_id::text || '/' || period || '.jsonl.gz')
);

alter table public.archive_ledger enable row level security;
drop policy if exists own_rows on public.archive_ledger;
-- Read as one's own; written only by the functions below.
create policy own_rows on public.archive_ledger for select to authenticated
  using (user_id = (select public.app_uid()) and (select public.is_active_member()));
revoke all on public.archive_ledger from anon, authenticated;
grant select on public.archive_ledger to authenticated;
grant all on public.archive_ledger to service_role;

-- The rows an archive holds, while they are being removed in batches.
-- Internal: no policy, no grant to anybody who signs in.
create table if not exists public.archive_pending (
  ledger_id bigint not null references public.archive_ledger (id) on delete cascade,
  tbl text not null check (tbl in ('jobs', 'emails', 'job_events', 'assessments', 'outreach', 'runs')),
  row_id text not null,
  primary key (ledger_id, tbl, row_id)
);
alter table public.archive_pending enable row level security;
revoke all on public.archive_pending from anon, authenticated;
grant all on public.archive_pending to service_role;

-- ---------------------------------------------------------------------------
-- 2. Archived postings are remembered for good.
-- ---------------------------------------------------------------------------
do $$
declare c text;
begin
  for c in select conname from pg_constraint
           where conrelid = 'public.posting_seen'::regclass and contype = 'c'
             and pg_get_constraintdef(oid) like '%why%' loop
    execute format('alter table public.posting_seen drop constraint %I', c);
  end loop;
end $$;
alter table public.posting_seen add constraint posting_seen_why_check
  check (why in ('far', 'scored', 'archived'));

-- An archived posting's memory is not let go by a search changing, by the
-- 45-day expiry, or by a person's own delete; and an upsert does not turn it
-- back into a memory that expires. Only a session that says so
-- (app.archive_forget, used by nothing here) may remove one.
create or replace function public.posting_seen_keep_archived()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    if old.why = 'archived' and coalesce(current_setting('app.archive_forget', true), '') <> 'on' then
      return null;
    end if;
    return old;
  end if;
  if old.why = 'archived' then
    new.why := 'archived';
  end if;
  return new;
end;
$$;
revoke all on function public.posting_seen_keep_archived() from public, anon, authenticated;

drop trigger if exists trg_posting_seen_keep_archived on public.posting_seen;
create trigger trg_posting_seen_keep_archived before update or delete on public.posting_seen
  for each row execute function public.posting_seen_keep_archived();

-- A posting set aside is held back for 45 days, as before; an archived one
-- for good, whatever status a reader saves it with, unless it comes in as an
-- application record (a board's own record of something sent).
create or replace function public.jobs_skip_seen()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.applied_at is null
     and exists (
       select 1 from public.posting_seen s
       where s.user_id = new.user_id
         and s.url_hash = public.url_fingerprint(new.url)
         and ((s.why = 'archived' and coalesce(new.status, 'new') not in ('applied', 'interview', 'offer', 'rejected'))
              or (s.seen_on >= current_date - 45 and coalesce(new.status, 'new') in ('new', 'queued'))))
  then
    return null;
  end if;
  return new;
end;
$$;
revoke all on function public.jobs_skip_seen() from public, anon, authenticated;

-- compact_postings as in 20261128100000, except that archived memories are
-- neither counted nor expired as 45-day ones.
create or replace function public.compact_postings(step text, max_rows integer default 2000)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  lim integer := greatest(1, least(coalesce(max_rows, 2000), 10000));
  r jsonb;
  far_n integer := 0;
  scored_n integer := 0;
  applied_n integer := 0;
  mail_n integer := 0;
  expired_n integer := 0;
begin
  if not public.is_app_owner() then
    raise exception 'owner only';
  end if;
  if step = 'report' then
    -- One reading of the postings that could be eligible at all. Sizes are
    -- the stored (compressed) sizes of the posting's text columns.
    with k as (
      select public.compact_kind_of(j.status, j.skip_reason, j.found_at, j.applied_at, j.confirmed_at,
               j.attempts, j.help_reason, j.call_at, j.call_state, octet_length(j.description), j.id) as kind,
             coalesce(pg_column_size(j.description), 0) as d,
             coalesce(pg_column_size(j.description), 0) + coalesce(pg_column_size(j.tailored_resume), 0)
               + coalesce(pg_column_size(j.score_reason), 0) as t
      from public.jobs j
      where j.status in ('skipped', 'applied', 'rejected')
    )
    select jsonb_build_object(
      'far', count(*) filter (where kind = 'far'),
      'scored', count(*) filter (where kind = 'scored'),
      'applied', count(*) filter (where kind = 'applied'),
      'far_bytes', coalesce(sum(t) filter (where kind in ('far', 'scored')), 0),
      'applied_bytes', coalesce(sum(d) filter (where kind = 'applied'), 0))
      into r from k;
    return r || jsonb_build_object(
      'mail', (select count(*) from public.emails e where e.category = 'other' and e.job_id is null and e.body is not null and e.received_at < now() - interval '30 days'),
      'mail_bytes', (select coalesce(sum(pg_column_size(e.body)), 0) from public.emails e where e.category = 'other' and e.job_id is null and e.body is not null and e.received_at < now() - interval '30 days'),
      'remembered', (select count(*) from public.posting_seen where why <> 'archived'),
      'expired', (select count(*) from public.posting_seen where seen_on < current_date - 45 and why <> 'archived'));
  elsif step = 'apply' then
    with pick as (
      select j.id, j.user_id, j.url, kind
      from public.jobs j,
        lateral (select public.compact_kind_of(j.status, j.skip_reason, j.found_at, j.applied_at, j.confirmed_at,
          j.attempts, j.help_reason, j.call_at, j.call_state, octet_length(j.description), j.id) as kind) x
      where j.status = 'skipped' and x.kind in ('far', 'scored')
      limit lim
    ), kept as (
      insert into public.posting_seen (user_id, url_hash, why)
      select user_id, public.url_fingerprint(url), kind from pick
      on conflict (user_id, url_hash) do update set seen_on = current_date, why = excluded.why
      returning user_id, url_hash
    ), gone as (
      -- Removed only once its memory is written.
      delete from public.jobs j using pick p, kept k
      where j.id = p.id and k.user_id = p.user_id and k.url_hash = public.url_fingerprint(p.url)
      returning p.kind
    )
    select count(*) filter (where kind = 'far'), count(*) filter (where kind = 'scored')
      into far_n, scored_n from gone;

    perform set_config('app.lean_trim', 'on', true);
    with pick as (
      select j.id from public.jobs j
      where j.status in ('applied', 'rejected')
        and public.compact_kind_of(j.status, j.skip_reason, j.found_at, j.applied_at, j.confirmed_at,
          j.attempts, j.help_reason, j.call_at, j.call_state, octet_length(j.description), j.id) = 'applied'
      limit lim
    )
    update public.jobs j set description = left(j.description, 600)
    from pick where j.id = pick.id;
    get diagnostics applied_n = row_count;
    perform set_config('app.lean_trim', '', true);

    with pick as (
      select e.id from public.emails e
      where e.category = 'other' and e.job_id is null and e.body is not null
        and e.received_at < now() - interval '30 days'
      limit lim
    )
    update public.emails e set body = null from pick where e.id = pick.id;
    get diagnostics mail_n = row_count;

    delete from public.posting_seen where seen_on < current_date - 45 and why <> 'archived';
    get diagnostics expired_n = row_count;

    return jsonb_build_object('far', far_n, 'scored', scored_n, 'applied', applied_n, 'mail', mail_n, 'expired', expired_n);
  else
    raise exception 'step is report or apply';
  end if;
end;
$$;
revoke all on function public.compact_postings(text, integer) from public, anon;
grant execute on function public.compact_postings(text, integer) to authenticated;

-- A sent application's own copy of the posting is taken when it is sent
-- (20261129030000), and only then: a slimmed record is not filled again
-- from the catalogue when a late answer changes its status.
create or replace function public.jobs_share_text()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  kept text;
begin
  if new.description is not null and length(new.description) > 0
     and (tg_op = 'INSERT' or new.description is distinct from old.description)
     and coalesce(current_setting('app.lean_trim', true), '') <> 'on' then
    insert into public.posting_texts as t (url_hash, description)
    values (public.url_fingerprint(new.url), new.description)
    on conflict (url_hash) do update
      set description = excluded.description, last_seen = now()
      where t.description is distinct from excluded.description;
  end if;
  if new.status in ('applied', 'interview', 'offer', 'rejected') then
    -- Sent: its own copy, the text as it was when it went.
    if new.description is null
       and (tg_op = 'INSERT' or old.status not in ('applied', 'interview', 'offer', 'rejected'))
       and coalesce(current_setting('app.lean_trim', true), '') <> 'on' then
      select t.description into kept from public.posting_texts t where t.url_hash = public.url_fingerprint(new.url);
      new.description := kept;
    end if;
  elsif new.description is not null then
    -- Not sent: the catalogue holds it.
    new.description := null;
  end if;
  return new;
end;
$$;
revoke all on function public.jobs_share_text() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. What a person's year is.
-- ---------------------------------------------------------------------------

-- 'due' three years after the year ends, 'early' one year after (only when
-- the owner asks), else 'not yet'.
create or replace function public.archive_period_state(p_period text)
returns text
language sql
stable
as $$
  select case
    when p_period !~ '^[0-9]{4}$' then 'not yet'
    when ((p_period::int + 1)::text || '-01-01 00:00:00+00')::timestamptz <= now() - interval '3 years' then 'due'
    when ((p_period::int + 1)::text || '-01-01 00:00:00+00')::timestamptz <= now() - interval '1 year' then 'early'
    else 'not yet'
  end
$$;
revoke all on function public.archive_period_state(text) from public, anon;
grant execute on function public.archive_period_state(text) to authenticated;

-- Every row of one person's year, by table and key. Postings: sent,
-- rejected, set aside or failed, dated (sent, else found) in the year, not
-- the agent's current posting, with no step and no mail in the last year.
-- With each: its mail, its events, its assessments, its outreach. Besides:
-- mail tied to no posting received in the year, and the year's runs.
-- Saved sign-ins, answers and everything about the person stay.
-- Not a definer and no SET clause, so it is planned into its callers; every
-- name is schema-qualified.
create or replace function public.archive_set(p_user uuid, p_period text)
returns table (tbl text, uid uuid, num bigint)
language sql
stable
as $$
  with r as (
    select (p_period || '-01-01 00:00:00+00')::timestamptz as lo,
           ((p_period::int + 1)::text || '-01-01 00:00:00+00')::timestamptz as hi
    where p_period ~ '^[0-9]{4}$'
  ), j as (
    select x.id from public.jobs x, r
    where x.user_id = p_user
      and coalesce(x.applied_at, x.found_at) >= r.lo
      and coalesce(x.applied_at, x.found_at) < r.hi
      and x.status in ('applied', 'interview', 'offer', 'rejected', 'skipped', 'failed')
      and not exists (select 1 from public.agent a where a.current_job = x.id)
      and not exists (select 1 from public.job_events ev where ev.job_id = x.id and ev.at >= now() - interval '1 year')
      and not exists (select 1 from public.emails e where e.job_id = x.id and e.received_at >= now() - interval '1 year')
  )
  select 'jobs', j.id, null::bigint from j
  union all
  select 'emails', e.id, null from public.emails e, r
  where e.user_id = p_user
    and (e.job_id in (select id from j)
         or (e.job_id is null and e.received_at >= r.lo and e.received_at < r.hi))
  union all
  select 'job_events', null, ev.id from public.job_events ev
  where ev.user_id = p_user and ev.job_id in (select id from j)
  union all
  select 'assessments', a.id, null from public.assessments a
  where a.user_id = p_user and a.job_id in (select id from j)
  union all
  select 'outreach', o.id, null from public.outreach o
  where o.user_id = p_user and o.job_id in (select id from j)
  union all
  select 'runs', ru.id, null from public.runs ru, r
  where ru.user_id = p_user and ru.started_at >= r.lo and ru.started_at < r.hi
$$;
revoke all on function public.archive_set(uuid, text) from public, anon, authenticated;

-- Each table's count and the MD5 of its keys in key order, joined by commas
-- (archive.mjs computes the same from the file).
create or replace function public.archive_digest(p_user uuid, p_period text)
returns jsonb
language sql
stable
as $$
  with t(tbl) as (values ('jobs'), ('emails'), ('job_events'), ('assessments'), ('outreach'), ('runs')),
  s as (
    select tbl, count(*) as n, md5(string_agg(coalesce(uid::text, num::text), ',' order by uid, num)) as h
    from public.archive_set(p_user, p_period) group by tbl
  )
  select jsonb_object_agg(t.tbl, jsonb_build_object('rows', coalesce(s.n, 0), 'md5', coalesce(s.h, md5(''))))
  from t left join s on s.tbl = t.tbl
$$;
revoke all on function public.archive_digest(uuid, text) from public, anon, authenticated;

-- Whether a stored file has had rows removed against it: then it is the
-- only copy and is never replaced or removed.
create or replace function public.archive_path_locked(p_path text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.archive_ledger l where l.path = p_path and l.state in ('removing', 'removed'))
$$;
revoke all on function public.archive_path_locked(text) from public, anon;
grant execute on function public.archive_path_locked(text) to authenticated;

-- The slim and mail rules, by row, shared by the report and the steps.
create or replace function public.archive_slim_due(j public.jobs)
returns boolean
language sql
stable
as $$
  select j.status in ('applied', 'interview', 'offer', 'rejected')
     and j.applied_at < now() - interval '1 year'
     and (j.description is not null or j.score_reason is not null or j.ats_gaps is not null)
     and not exists (select 1 from public.agent a where a.current_job = j.id)
     and not exists (select 1 from public.job_events ev where ev.job_id = j.id and ev.at >= now() - interval '1 year')
     and not exists (select 1 from public.emails e where e.job_id = j.id and e.received_at >= now() - interval '1 year')
$$;
revoke all on function public.archive_slim_due(public.jobs) from public, anon, authenticated;

create or replace function public.archive_mail_due(e public.emails)
returns boolean
language sql
stable
as $$
  select e.direction = 'in'
     and e.job_id is null
     and e.category = 'other'
     and coalesce(e.kind, 'other') = 'other'
     and e.received_at < now() - interval '90 days'
     and coalesce(e.reply_state, 'none') = 'none'
     and not exists (select 1 from public.assessments a where a.user_id = e.user_id and a.message_id = e.message_id)
$$;
revoke all on function public.archive_mail_due(public.emails) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. The owner's steps.
-- ---------------------------------------------------------------------------

-- (a) What each step would touch, for one person or (null) everybody.
-- Counts and sizes only. Periods listed are those at least a year past:
-- for one person with each table's rows; for everybody, how many people.
create or replace function public.archive_report(p_user uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  periods jsonb := '[]'::jsonb;
  c record;
  d jsonb;
  b bigint;
  l record;
begin
  if not public.is_app_owner() then
    raise exception 'owner only';
  end if;
  for c in
    select x.user_id, x.period from (
      select j.user_id, extract(year from coalesce(j.applied_at, j.found_at) at time zone 'UTC')::int::text as period
      from public.jobs j
      where (p_user is null or j.user_id = p_user)
        and coalesce(j.applied_at, j.found_at) < date_trunc('year', now() - interval '1 year')
      union
      select e.user_id, extract(year from e.received_at at time zone 'UTC')::int::text
      from public.emails e
      where (p_user is null or e.user_id = p_user)
        and e.received_at < date_trunc('year', now() - interval '1 year')
      union
      select l2.user_id, l2.period from public.archive_ledger l2
      where (p_user is null or l2.user_id = p_user)
    ) x
    where public.archive_period_state(x.period) <> 'not yet'
    order by x.period, x.user_id
  loop
    -- For everybody, each year and how many people have one: the rows are
    -- counted person by person (p_user), each within one request's time.
    if p_user is null then
      if periods @> jsonb_build_array(jsonb_build_object('period', c.period)) then
        periods := (select jsonb_agg(case when e ->> 'period' = c.period then jsonb_set(e, '{people}', to_jsonb((e ->> 'people')::int + 1)) else e end)
                    from jsonb_array_elements(periods) e);
      else
        periods := periods || jsonb_build_object('period', c.period, 'state', public.archive_period_state(c.period), 'people', 1);
      end if;
      continue;
    end if;
    d := public.archive_digest(c.user_id, c.period);
    select coalesce(sum(pg_column_size(j.*)), 0) into b
      from public.jobs j join public.archive_set(c.user_id, c.period) s on s.tbl = 'jobs' and s.uid = j.id;
    select coalesce(sum(pg_column_size(e.*)), 0) + b into b
      from public.emails e join public.archive_set(c.user_id, c.period) s on s.tbl = 'emails' and s.uid = e.id;
    select state, bytes into l from public.archive_ledger where user_id = c.user_id and period = c.period;
    periods := periods || jsonb_build_object(
      'period', c.period,
      'state', public.archive_period_state(c.period),
      'rows', (select jsonb_object_agg(k, v -> 'rows') from jsonb_each(d) as e(k, v)),
      'bytes', b,
      'ledger', l.state,
      'archive_bytes', l.bytes);
  end loop;
  return jsonb_build_object(
    'slim', (select jsonb_build_object('rows', count(*),
               'bytes', coalesce(sum(coalesce(pg_column_size(j.description), 0) + coalesce(pg_column_size(j.score_reason), 0) + coalesce(pg_column_size(j.ats_gaps), 0)), 0))
             from public.jobs j
             where (p_user is null or j.user_id = p_user)
               and j.status in ('applied', 'interview', 'offer', 'rejected')
               and j.applied_at < now() - interval '1 year'
               and public.archive_slim_due(j)),
    'mail', (select jsonb_build_object('rows', count(*), 'bytes', coalesce(sum(pg_column_size(e.*)), 0))
             from public.emails e
             where (p_user is null or e.user_id = p_user)
               and e.category = 'other' and e.job_id is null
               and e.received_at < now() - interval '90 days'
               and public.archive_mail_due(e)),
    'periods', periods,
    'archived', (select jsonb_build_object('files', count(*), 'bytes', coalesce(sum(bytes), 0),
                   'removed', count(*) filter (where state = 'removed'), 'people', count(distinct user_id))
                 from public.archive_ledger where p_user is null or user_id = p_user),
    'fingerprints', (select count(*) from public.posting_seen where why = 'archived' and (p_user is null or user_id = p_user)),
    -- The whole file store (resumes too): what the free plan's 1 GB holds now.
    'storage_bytes', (select coalesce(sum((o.metadata ->> 'size')::bigint), 0) from storage.objects o));
end;
$$;
revoke all on function public.archive_report(uuid) from public, anon;
grant execute on function public.archive_report(uuid) to authenticated;

-- (b) Sent applications over a year old keep their record. Not counted as
-- work on the posting (app.lean_trim keeps updated_at and the catalogue).
create or replace function public.archive_slim(p_user uuid default null, max_rows integer default 2000)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  lim integer := greatest(1, least(coalesce(max_rows, 2000), 10000));
  n integer;
begin
  if not public.is_app_owner() then
    raise exception 'owner only';
  end if;
  perform set_config('app.lean_trim', 'on', true);
  with pick as (
    select j.id from public.jobs j
    where (p_user is null or j.user_id = p_user)
      and j.status in ('applied', 'interview', 'offer', 'rejected')
      and j.applied_at < now() - interval '1 year'
      and public.archive_slim_due(j)
    limit lim
  )
  update public.jobs j set description = null, score_reason = null, ats_gaps = null
  from pick where j.id = pick.id;
  get diagnostics n = row_count;
  perform set_config('app.lean_trim', '', true);
  return n;
end;
$$;
revoke all on function public.archive_slim(uuid, integer) from public, anon;
grant execute on function public.archive_slim(uuid, integer) to authenticated;

-- (c) Alerts and unlinked "other" mail over 90 days old.
create or replace function public.archive_mail(p_user uuid default null, max_rows integer default 2000)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  lim integer := greatest(1, least(coalesce(max_rows, 2000), 10000));
  n integer;
begin
  if not public.is_app_owner() then
    raise exception 'owner only';
  end if;
  with pick as (
    select e.id from public.emails e
    where (p_user is null or e.user_id = p_user)
      and e.category = 'other' and e.job_id is null
      and e.received_at < now() - interval '90 days'
      and public.archive_mail_due(e)
    limit lim
  )
  delete from public.emails e using pick where e.id = pick.id;
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke all on function public.archive_mail(uuid, integer) from public, anon;
grant execute on function public.archive_mail(uuid, integer) to authenticated;

-- One page of one table of a person's year, in key order after p_after.
create or replace function public.archive_rows(p_user uuid, p_period text, p_table text, p_after text default null, p_limit integer default 500)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  lim integer := greatest(1, least(coalesce(p_limit, 500), 1000));
  after_u uuid;
  after_n bigint;
  out jsonb;
begin
  if not public.is_app_owner() then
    raise exception 'owner only';
  end if;
  if public.archive_period_state(p_period) = 'not yet' then
    raise exception 'period not yet past';
  end if;
  if p_table = 'job_events' then
    after_n := coalesce(p_after::bigint, -1);
    select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]'::jsonb) into out from (
      select ev.* from public.job_events ev
      join public.archive_set(p_user, p_period) s on s.tbl = 'job_events' and s.num = ev.id
      where ev.id > after_n order by ev.id limit lim) x;
    return out;
  end if;
  after_u := coalesce(p_after::uuid, '00000000-0000-0000-0000-000000000000'::uuid);
  if p_table = 'jobs' then
    select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]'::jsonb) into out from (
      select t.* from public.jobs t join public.archive_set(p_user, p_period) s on s.tbl = 'jobs' and s.uid = t.id
      where t.id > after_u order by t.id limit lim) x;
  elsif p_table = 'emails' then
    select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]'::jsonb) into out from (
      select t.* from public.emails t join public.archive_set(p_user, p_period) s on s.tbl = 'emails' and s.uid = t.id
      where t.id > after_u order by t.id limit lim) x;
  elsif p_table = 'assessments' then
    select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]'::jsonb) into out from (
      select t.* from public.assessments t join public.archive_set(p_user, p_period) s on s.tbl = 'assessments' and s.uid = t.id
      where t.id > after_u order by t.id limit lim) x;
  elsif p_table = 'outreach' then
    select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]'::jsonb) into out from (
      select t.* from public.outreach t join public.archive_set(p_user, p_period) s on s.tbl = 'outreach' and s.uid = t.id
      where t.id > after_u order by t.id limit lim) x;
  elsif p_table = 'runs' then
    select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]'::jsonb) into out from (
      select t.* from public.runs t join public.archive_set(p_user, p_period) s on s.tbl = 'runs' and s.uid = t.id
      where t.id > after_u order by t.id limit lim) x;
  else
    raise exception 'not an archived table';
  end if;
  return out;
end;
$$;
revoke all on function public.archive_rows(uuid, text, text, text, integer) from public, anon;
grant execute on function public.archive_rows(uuid, text, text, text, integer) to authenticated;

-- The file is written and read back: record it. Refused unless the period
-- may be archived (early only when asked), the stored object is there at the
-- person's own path with this size, and the keys the file holds are exactly
-- the rows of that year in the database now. A record nothing has been
-- removed against may be replaced by a newer file of the same year.
create or replace function public.archive_record(
  p_user uuid, p_period text, p_digest jsonb, p_bytes bigint, p_raw_bytes bigint,
  p_sha256 text, p_path text, p_early boolean default false)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  st text := public.archive_period_state(p_period);
  d jsonb;
  stored bigint;
  lid bigint;
begin
  if not public.is_app_owner() then
    raise exception 'owner only';
  end if;
  if st = 'not yet' or (st = 'early' and not coalesce(p_early, false)) then
    raise exception 'period not due';
  end if;
  if p_path is distinct from p_user::text || '/' || p_period || '.jsonl.gz' then
    raise exception 'not this person''s archive path';
  end if;
  select coalesce((o.metadata ->> 'size')::bigint, p_bytes) into stored
    from storage.objects o where o.bucket_id = 'archive' and o.name = p_path;
  if not found then
    raise exception 'the archive file is not stored';
  end if;
  if stored <> p_bytes then
    raise exception 'the stored file is not the size written';
  end if;
  d := public.archive_digest(p_user, p_period);
  if d is distinct from p_digest then
    raise exception 'the file does not hold exactly this year''s rows';
  end if;
  if (select sum((v ->> 'rows')::bigint) from jsonb_each(d) as e(k, v)) = 0 then
    raise exception 'nothing to archive';
  end if;
  insert into public.archive_ledger as l (user_id, period, row_counts, ids_digest, bytes, raw_bytes, sha256, path)
  values (p_user, p_period, (select jsonb_object_agg(k, v -> 'rows') from jsonb_each(d) as e(k, v)), d, p_bytes, p_raw_bytes, p_sha256, p_path)
  on conflict (user_id, period) do update
    set row_counts = excluded.row_counts, ids_digest = excluded.ids_digest, bytes = excluded.bytes,
        raw_bytes = excluded.raw_bytes, sha256 = excluded.sha256, created_at = now()
    where l.state = 'recorded'
  returning l.id into lid;
  if lid is null then
    raise exception 'already archived and removed';
  end if;
  return lid;
end;
$$;
revoke all on function public.archive_record(uuid, text, jsonb, bigint, bigint, text, text, boolean) from public, anon;
grant execute on function public.archive_record(uuid, text, jsonb, bigint, bigint, text, text, boolean) to authenticated;

-- (d) Remove a recorded year's rows, at most max_rows of each table a call,
-- until none is left. The first call checks once more that the database
-- holds exactly what the file holds and that the file is still stored,
-- writes every archived posting's fingerprint, and fixes the list of rows to
-- remove; only rows on that list are ever removed, and a posting only once
-- its fingerprint is there.
create or replace function public.archive_remove(p_user uuid, p_period text, max_rows integer default 2000)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  lim integer := greatest(1, least(coalesce(max_rows, 2000), 10000));
  l public.archive_ledger;
  n_ev integer := 0;
  n_em integer := 0;
  n_as integer := 0;
  n_ou integer := 0;
  n_ru integer := 0;
  n_jo integer := 0;
  n_fp integer := 0;
  n_tx integer := 0;
  gone_h bigint[];
  left_n bigint;
begin
  if not public.is_app_owner() then
    raise exception 'owner only';
  end if;
  select * into l from public.archive_ledger where user_id = p_user and period = p_period for update;
  if not found then
    raise exception 'no archive recorded for this period';
  end if;
  if l.state = 'removed' then
    return jsonb_build_object('state', 'removed', 'left', 0);
  end if;
  if l.state = 'recorded' then
    if not exists (select 1 from storage.objects o where o.bucket_id = 'archive' and o.name = l.path) then
      raise exception 'the archive file is not stored';
    end if;
    if public.archive_digest(p_user, p_period) is distinct from l.ids_digest then
      raise exception 'changed since it was archived: archive it again';
    end if;
    insert into public.archive_pending (ledger_id, tbl, row_id)
    select l.id, s.tbl, coalesce(s.uid::text, s.num::text) from public.archive_set(p_user, p_period) s;
    insert into public.posting_seen (user_id, url_hash, why)
    select distinct p_user, public.url_fingerprint(j.url), 'archived'
    from public.jobs j join public.archive_pending p on p.ledger_id = l.id and p.tbl = 'jobs' and j.id = p.row_id::uuid
    on conflict (user_id, url_hash) do update set why = 'archived', seen_on = current_date;
    get diagnostics n_fp = row_count;
    update public.archive_ledger set state = 'removing' where id = l.id;
  end if;

  with p as (
    delete from public.archive_pending x
    where x.ctid in (select ctid from public.archive_pending where ledger_id = l.id and tbl = 'job_events' limit lim)
    returning x.row_id)
  delete from public.job_events t using p where t.id = p.row_id::bigint and t.user_id = p_user;
  get diagnostics n_ev = row_count;

  with p as (
    delete from public.archive_pending x
    where x.ctid in (select ctid from public.archive_pending where ledger_id = l.id and tbl = 'emails' limit lim)
    returning x.row_id)
  delete from public.emails t using p where t.id = p.row_id::uuid and t.user_id = p_user;
  get diagnostics n_em = row_count;

  with p as (
    delete from public.archive_pending x
    where x.ctid in (select ctid from public.archive_pending where ledger_id = l.id and tbl = 'assessments' limit lim)
    returning x.row_id)
  delete from public.assessments t using p where t.id = p.row_id::uuid and t.user_id = p_user;
  get diagnostics n_as = row_count;

  with p as (
    delete from public.archive_pending x
    where x.ctid in (select ctid from public.archive_pending where ledger_id = l.id and tbl = 'outreach' limit lim)
    returning x.row_id)
  delete from public.outreach t using p where t.id = p.row_id::uuid and t.user_id = p_user;
  get diagnostics n_ou = row_count;

  with p as (
    delete from public.archive_pending x
    where x.ctid in (select ctid from public.archive_pending where ledger_id = l.id and tbl = 'runs' limit lim)
    returning x.row_id)
  delete from public.runs t using p where t.id = p.row_id::uuid and t.user_id = p_user;
  get diagnostics n_ru = row_count;

  -- Postings last, once what points at them has gone, and each only with
  -- its fingerprint kept.
  if not exists (select 1 from public.archive_pending where ledger_id = l.id and tbl <> 'jobs') then
    with p as (
      delete from public.archive_pending x
      where x.ctid in (select ctid from public.archive_pending where ledger_id = l.id and tbl = 'jobs' limit lim)
      returning x.row_id
    ), gone as (
      delete from public.jobs t using p
      where t.id = p.row_id::uuid and t.user_id = p_user
        and exists (select 1 from public.posting_seen s
                    where s.user_id = p_user and s.url_hash = public.url_fingerprint(t.url) and s.why = 'archived')
      returning public.url_fingerprint(t.url) as h
    )
    select count(*), array_agg(distinct h) into n_jo, gone_h from gone;
    -- The shared description of a posting nobody holds any more goes too
    -- (anybody else's posting at the same address keeps it).
    if n_jo > 0 then
      delete from public.posting_texts t
      where t.url_hash = any (gone_h)
        and not exists (select 1 from public.jobs j where public.url_fingerprint(j.url) = t.url_hash);
      get diagnostics n_tx = row_count;
    end if;
  end if;

  select count(*) into left_n from public.archive_pending where ledger_id = l.id;
  if left_n = 0 then
    update public.archive_ledger set state = 'removed', removed_at = now() where id = l.id;
  end if;
  return jsonb_build_object(
    'state', case when left_n = 0 then 'removed' else 'removing' end,
    'fingerprints', n_fp, 'jobs', n_jo, 'emails', n_em, 'job_events', n_ev,
    'assessments', n_as, 'outreach', n_ou, 'runs', n_ru, 'texts', n_tx, 'left', left_n);
end;
$$;
revoke all on function public.archive_remove(uuid, text, integer) from public, anon;
grant execute on function public.archive_remove(uuid, text, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. The files: a private bucket, each person's own folder.
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public)
values ('archive', 'archive', false)
on conflict (id) do nothing;

drop policy if exists "members read own archive" on storage.objects;
create policy "members read own archive" on storage.objects for select to authenticated
  using (bucket_id = 'archive' and (storage.foldername(name))[1] = auth.uid()::text and (select public.is_active_member()));

drop policy if exists "app owner reads archive" on storage.objects;
create policy "app owner reads archive" on storage.objects for select to authenticated
  using (bucket_id = 'archive' and (select public.is_app_owner()));

drop policy if exists "app owner writes archive" on storage.objects;
create policy "app owner writes archive" on storage.objects for insert to authenticated
  with check (bucket_id = 'archive' and (select public.is_app_owner())
    and name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9]{4}\.jsonl\.gz$');

drop policy if exists "app owner replaces unremoved archive" on storage.objects;
create policy "app owner replaces unremoved archive" on storage.objects for update to authenticated
  using (bucket_id = 'archive' and (select public.is_app_owner()) and not public.archive_path_locked(name))
  with check (bucket_id = 'archive' and (select public.is_app_owner()) and not public.archive_path_locked(name)
    and name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9]{4}\.jsonl\.gz$');

drop policy if exists "app owner removes unremoved archive" on storage.objects;
create policy "app owner removes unremoved archive" on storage.objects for delete to authenticated
  using (bucket_id = 'archive' and (select public.is_app_owner()) and not public.archive_path_locked(name));

notify pgrst, 'reload schema';
