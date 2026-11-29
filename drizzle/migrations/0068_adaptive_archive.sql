-- ============================================================================
-- Adaptive archival: what stays in the database is decided by how full it
-- is, how old a record is and how much it matters (docs/STORAGE.md,
-- "Adaptive archival").
--
-- Structure and functions only: applying this migration changes no row and
-- writes no file. Every step is the owner's, through archive.mjs (MODE
-- adaptive, a report unless ARCHIVE_APPLY=1).
--
-- Three tiers:
--   hot       the row, whole, in the database
--   slim      the row stays; its big text (the posting as sent, the
--             catalogue's text of it, the resume sent, the score's
--             reasoning, the keyword gaps; a mail's body and the reply
--             written) is moved to a compressed file in the person's own
--             folder of the private store first, and the row says which
--             file (archive_ref)
--   archived  the row, with its mail, events, assessments and outreach,
--             moved to a compressed file; left behind for good: the
--             posting's fingerprint (posting_seen, why 'archived') and, for
--             an application, a stub (archive_stubs: address fingerprint,
--             role, employer, place, status, date, which file), so the same
--             vacancy is never applied to twice, under its address or another
--
-- How soon (archive_policy_for): the database's size against a 350 MB
-- target (the free plan's hard limit is 500 MB) sets a level, and the level
-- the ages. Applications (sent, interview, offer, rejected) are evidence;
-- postings never sent (set aside, failed, or left in the queue untried),
-- alerts and runs are of low importance.
--
--   level     database       slim after  evidence   low       untried in
--                                        archived   archived  the queue
--   calm      under 210 MB   365 days    1095 days  365 days  never
--   warm      210-297 MB     180 days     365 days  180 days  180 days
--   high      297-350 MB      90 days     180 days   90 days   90 days
--   over      350-425 MB      30 days      90 days   30 days   45 days
--   critical  425 MB and up    7 days      30 days   14 days   21 days
--
-- A posting never applied to that leaves the queue is remembered for 45
-- days (why 'scored'), as one set aside is, then may be found again; every
-- other archived posting is remembered for good.
--
-- A record is moved only once it and everything about it has been quiet
-- for that long (no step, no mail, no call), never while in play (new, in
-- review, queued, applying, waiting for the person, the agent's current
-- posting, a reply being written, an assessment still open). Saved
-- sign-ins, candidate answers, the profile and settings never move.
--
-- Nothing leaves a row before the file holding it is stored, read back
-- whole, its SHA-256 recorded, its stored size checked, and every row it
-- holds, by key and by version (xmin: any change since it was read counts),
-- found to be exactly the rows in the database; and the removal checks the
-- version of each row again as it goes, leaving any row changed since.
--
-- The shared description catalogue (posting_texts) lets go of a text only
-- when no row still in the database whole refers to it (posting_texts_gc);
-- every slimmed or archived application's file holds the text it was sent
-- against.
--
-- The functions of 20261129070000 that let go of text or mail without a
-- file first (archive_slim, archive_mail) are no longer anybody's to call;
-- its yearly archive keeps working and now also leaves stubs. Lean storage
-- (compact_postings) no longer cuts an application's text or lets go of
-- alert bodies (the slim tier does both, file first).
-- ============================================================================

set lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- 1. Where a slimmed row's text went.
-- ---------------------------------------------------------------------------
alter table public.jobs add column if not exists archive_ref bigint;
alter table public.emails add column if not exists archive_ref bigint;
comment on column public.jobs.archive_ref is 'archive_ledger id of the slim file holding this posting''s text, resume sent, score reasoning and gaps; null while whole';
comment on column public.emails.archive_ref is 'archive_ledger id of the slim file holding this mail''s body and reply; null while whole';

-- ---------------------------------------------------------------------------
-- 2. The ledger: kinds, parts and months.
-- ---------------------------------------------------------------------------

-- A calendar year (UTC) 'YYYY' or month 'YYYY-MM': its bounds.
create or replace function public.archive_period_bounds(p_period text)
returns table (lo timestamptz, hi timestamptz)
language sql
immutable
as $$
  -- Nothing is cast unless the period is one (a constant is folded early).
  select x.lo, case when length(p) = 4 then x.lo + interval '1 year' else x.lo + interval '1 month' end
  from (select p_period as p) y,
       lateral (select case when y.p ~ '^[0-9]{4}(-(0[1-9]|1[0-2]))?$'
                            then (rpad(y.p, 7, '-01') || '-01 00:00:00+00')::timestamptz end as lo) x
  where x.lo is not null
$$;
revoke all on function public.archive_period_bounds(text) from public, anon;
grant execute on function public.archive_period_bounds(text) to authenticated;

-- Where a file lives: <user>/<period>[.slim][.p<part>].jsonl.gz (a year's
-- first rows file keeps 20261129070000's name).
create or replace function public.archive_object_path(p_user uuid, p_kind text, p_period text, p_part integer)
returns text
language sql
immutable
as $$
  select p_user::text || '/' || p_period
    || case when p_kind = 'slim' then '.slim' else '' end
    || case when p_part > 1 then '.p' || p_part::text else '' end
    || '.jsonl.gz'
$$;
revoke all on function public.archive_object_path(uuid, text, text, integer) from public, anon;
grant execute on function public.archive_object_path(uuid, text, text, integer) to authenticated;

alter table public.archive_ledger add column if not exists kind text not null default 'rows';
alter table public.archive_ledger add column if not exists part integer not null default 1;
alter table public.archive_ledger add column if not exists format smallint not null default 1;
alter table public.archive_ledger add column if not exists cutoffs jsonb;
-- Rows the file holds that were changed after it was read, so left whole.
alter table public.archive_ledger add column if not exists kept integer not null default 0;
alter table public.archive_ledger drop constraint if exists archive_ledger_period_check;
alter table public.archive_ledger drop constraint if exists archive_ledger_path;
alter table public.archive_ledger drop constraint if exists archive_ledger_one_per_period;
alter table public.archive_ledger drop constraint if exists archive_ledger_kind_check;
alter table public.archive_ledger drop constraint if exists archive_ledger_part_check;
alter table public.archive_ledger drop constraint if exists archive_ledger_one_per_part;
alter table public.archive_ledger add constraint archive_ledger_period_check check (period ~ '^[0-9]{4}(-(0[1-9]|1[0-2]))?$');
alter table public.archive_ledger add constraint archive_ledger_kind_check check (kind in ('rows', 'slim'));
alter table public.archive_ledger add constraint archive_ledger_part_check check (part between 1 and 9999);
alter table public.archive_ledger add constraint archive_ledger_path check (path = public.archive_object_path(user_id, kind, period, part));
alter table public.archive_ledger add constraint archive_ledger_one_per_part unique (user_id, kind, period, part);

-- Each row's version as the file holds it, checked again as it is removed.
alter table public.archive_pending add column if not exists ver text;

-- ---------------------------------------------------------------------------
-- 3. What is left of an archived application, for good.
-- ---------------------------------------------------------------------------
create table if not exists public.archive_stubs (
  user_id uuid not null references auth.users (id) on delete cascade,
  company text not null default '',
  job_id uuid not null,
  url_hash bigint not null,
  title text,
  location text,
  status text not null,
  applied_at timestamptz,
  ledger_id bigint not null references public.archive_ledger (id),
  -- One index: the engine's last look before a submit asks by employer.
  primary key (user_id, company, job_id)
);
alter table public.archive_stubs enable row level security;
drop policy if exists own_rows on public.archive_stubs;
-- Read as one's own; written only by the functions below.
create policy own_rows on public.archive_stubs for select to authenticated
  using (user_id = (select public.app_uid()) and (select public.is_active_member()));
revoke all on public.archive_stubs from anon, authenticated;
grant select on public.archive_stubs to authenticated;
grant all on public.archive_stubs to service_role;

-- A fingerprint kept for good is never asked for by its age: the age index
-- holds only the memories that expire (the 45-day sweep asks for those).
drop index if exists public.idx_posting_seen_age;
create index idx_posting_seen_age on public.posting_seen (seen_on) where why <> 'archived';

-- ---------------------------------------------------------------------------
-- 4. The policy.
-- ---------------------------------------------------------------------------

-- The level and ages for a database of this size. Mirrored by
-- archive.mjs policyFor() (unit.mjs checks the two agree).
create or replace function public.archive_policy_for(p_db_bytes bigint)
returns jsonb
language sql
immutable
as $$
  select jsonb_build_object('level', l[1], 'slim_days', l[2]::int, 'evidence_days', l[3]::int, 'low_days', l[4]::int,
           'queue_days', nullif(l[5], '')::int,
           'target_bytes', 350 * 1048576::bigint, 'limit_bytes', 500 * 1048576::bigint)
  from (select case
      when b >= 425 * 1048576::bigint then array['critical', '7', '30', '14', '21']
      when b >= 350 * 1048576::bigint then array['over', '30', '90', '30', '45']
      when b >= 297 * 1048576::bigint then array['high', '90', '180', '90', '90']
      when b >= 210 * 1048576::bigint then array['warm', '180', '365', '180', '180']
      else array['calm', '365', '1095', '365', ''] end as l
    from (select greatest(coalesce(p_db_bytes, 0), 0) as b) x) y
$$;
revoke all on function public.archive_policy_for(bigint) from public, anon;
grant execute on function public.archive_policy_for(bigint) to authenticated;

-- The database's size as the free plan counts it, and the whole file store
-- (resumes too). A test sets app.archive_db_bytes to stand in for a full
-- database; nobody signed in can set it.
create or replace function public.archive_sizes()
returns table (db_bytes bigint, store_bytes bigint)
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(nullif(current_setting('app.archive_db_bytes', true), '')::bigint, pg_database_size(current_database())),
         (select coalesce(sum((o.metadata ->> 'size')::bigint), 0) from storage.objects o)::bigint
$$;
revoke all on function public.archive_sizes() from public, anon, authenticated;

-- The policy now: the level, its ages, the cutoffs they make, and whether
-- the store has room for another file (kept a tenth clear of 1 GB).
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
    'cut', jsonb_build_object(
      'slim_before', now() - make_interval(days => (p ->> 'slim_days')::int),
      'evidence_before', now() - make_interval(days => (p ->> 'evidence_days')::int),
      'low_before', now() - make_interval(days => (p ->> 'low_days')::int),
      -- Postings never applied to leave the queue only under pressure.
      'queue_before', coalesce(now() - make_interval(days => (p ->> 'queue_days')::int), '-infinity'::timestamptz)));
end;
$$;
revoke all on function public.archive_policy() from public, anon;
grant execute on function public.archive_policy() to authenticated;

-- Cutoffs no later than the policy allows now (an earlier one keeps more).
create or replace function public.archive_cut_check(p_cut jsonb)
returns void
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  p jsonb := public.archive_policy_for((select db_bytes from public.archive_sizes()));
begin
  if p_cut is null
     or (p_cut ->> 'slim_before') is null or (p_cut ->> 'evidence_before') is null or (p_cut ->> 'low_before') is null then
    raise exception 'cutoffs missing';
  end if;
  if (p_cut ->> 'slim_before')::timestamptz > now() - make_interval(days => (p ->> 'slim_days')::int)
     or (p_cut ->> 'evidence_before')::timestamptz > now() - make_interval(days => (p ->> 'evidence_days')::int)
     or (p_cut ->> 'low_before')::timestamptz > now() - make_interval(days => (p ->> 'low_days')::int)
     or coalesce((p_cut ->> 'queue_before')::timestamptz, '-infinity') > coalesce(now() - make_interval(days => (p ->> 'queue_days')::int), '-infinity') then
    raise exception 'cutoffs later than the policy allows';
  end if;
end;
$$;
revoke all on function public.archive_cut_check(jsonb) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 5. What a file of a person's period holds.
-- ---------------------------------------------------------------------------

-- Every row of one person's period that the tier takes under these cutoffs,
-- by table, key and version, with the date it is filed under. The period
-- 'all' (for the plan) is every period at once. Not a definer and no SET
-- clause, so it is planned into its callers; every name is qualified.
--
-- rows:  sent applications dated before evidence_before, and postings never
--        sent dated before low_before, each quiet since its cutoff (no step,
--        no mail, no call) and not the agent's current posting; with their
--        mail, events, assessments and outreach. Mail tied to no posting:
--        alerts and unlinked "other" mail before low_before, other mail
--        before evidence_before, never a reply being written or mail an
--        assessment was read from. Runs before low_before.
-- slim:  sent applications dated before slim_before, quiet since, not yet
--        slimmed; and mail received before slim_before with a body or a
--        reply, not being written, not of a posting in play or of an open
--        assessment, not yet slimmed.
create or replace function public.archive_set2(p_user uuid, p_period text, p_kind text, p_cut jsonb)
returns table (tbl text, uid uuid, num bigint, ver text, at timestamptz)
language sql
stable
as $$
  with r as (
    select b.lo, b.hi from public.archive_period_bounds(p_period) b
    union all
    select '-infinity'::timestamptz, 'infinity'::timestamptz where p_period = 'all'
  ), c as (
    select (p_cut ->> 'slim_before')::timestamptz as sb,
           (p_cut ->> 'evidence_before')::timestamptz as eb,
           (p_cut ->> 'low_before')::timestamptz as lb,
           coalesce((p_cut ->> 'queue_before')::timestamptz, '-infinity') as qb
  ), j as (
    select x.id, x.xmin::text as ver, coalesce(x.applied_at, x.found_at) as at
    from public.jobs x, r, c,
      lateral (select case when x.status in ('applied', 'interview', 'offer', 'rejected') then c.eb
                           when x.status in ('new', 'queued') then c.qb else c.lb end as cut) k
    where p_kind = 'rows'
      and x.user_id = p_user
      and coalesce(x.applied_at, x.found_at) >= r.lo and coalesce(x.applied_at, x.found_at) < r.hi
      and x.status in ('applied', 'interview', 'offer', 'rejected', 'skipped', 'failed', 'new', 'queued')
      and coalesce(x.applied_at, x.found_at) < k.cut
      -- A posting still waiting goes only if never tried: no attempt, no
      -- step but being queued, no mail, no sign-in made for it.
      and (x.status not in ('new', 'queued')
           or (x.applied_at is null and x.confirmed_at is null and coalesce(x.attempts, 0) = 0 and x.help_reason is null
               and not exists (select 1 from public.job_events ev where ev.job_id = x.id and ev.kind <> 'qualified')
               and not exists (select 1 from public.emails e where e.job_id = x.id)
               and not exists (select 1 from public.site_accounts sa where sa.job_id = x.id)
               and not exists (select 1 from public.outreach o where o.job_id = x.id)
               and not exists (select 1 from public.assessments a where a.job_id = x.id)))
      and (x.call_at is null or x.call_at < k.cut)
      and not exists (select 1 from public.agent a where a.current_job = x.id)
      and not exists (select 1 from public.job_events ev where ev.job_id = x.id and ev.at >= k.cut)
      and not exists (select 1 from public.emails e where e.job_id = x.id and coalesce(e.received_at, e.created_at) >= k.cut)
      and not exists (select 1 from public.emails e where e.job_id = x.id and e.reply_state in ('draft', 'approved'))
      and not exists (select 1 from public.assessments a where a.job_id = x.id and a.status in ('invited', 'reminded'))
  ), sj as (
    select x.id, x.xmin::text as ver, coalesce(x.applied_at, x.found_at) as at
    from public.jobs x, r, c
    where p_kind = 'slim'
      and x.user_id = p_user
      and x.archive_ref is null
      and x.status in ('applied', 'interview', 'offer', 'rejected')
      and coalesce(x.applied_at, x.found_at) >= r.lo and coalesce(x.applied_at, x.found_at) < r.hi
      and coalesce(x.applied_at, x.found_at) < c.sb
      and (x.call_at is null or x.call_at < c.sb)
      and not exists (select 1 from public.agent a where a.current_job = x.id)
      and not exists (select 1 from public.job_events ev where ev.job_id = x.id and ev.at >= c.sb)
      and not exists (select 1 from public.emails e where e.job_id = x.id and coalesce(e.received_at, e.created_at) >= c.sb)
  )
  select 'jobs', j.id, null::bigint, j.ver, j.at from j
  union all
  select 'emails', e.id, null, e.xmin::text, coalesce(j.at, coalesce(e.received_at, e.created_at))
  from public.emails e
  left join j on j.id = e.job_id, r, c
  where p_kind = 'rows' and e.user_id = p_user
    and (j.id is not null
         or (e.job_id is null
             and coalesce(e.received_at, e.created_at) >= r.lo and coalesce(e.received_at, e.created_at) < r.hi
             and coalesce(e.received_at, e.created_at) <
                 case when e.direction = 'in' and coalesce(e.category, 'other') = 'other' and coalesce(e.kind, 'other') = 'other' then c.lb else c.eb end
             and coalesce(e.reply_state, 'none') not in ('draft', 'approved')
             and not exists (select 1 from public.assessments a where a.user_id = e.user_id and a.message_id = e.message_id)))
  union all
  select 'job_events', null, ev.id, ev.xmin::text, j.at from public.job_events ev join j on j.id = ev.job_id
  where ev.user_id = p_user
  union all
  select 'assessments', a.id, null, a.xmin::text, j.at from public.assessments a join j on j.id = a.job_id
  where a.user_id = p_user
  union all
  select 'outreach', o.id, null, o.xmin::text, j.at from public.outreach o join j on j.id = o.job_id
  where o.user_id = p_user
  union all
  select 'runs', ru.id, null, ru.xmin::text, ru.started_at from public.runs ru, r, c
  where p_kind = 'rows' and ru.user_id = p_user
    and ru.started_at >= r.lo and ru.started_at < r.hi and ru.started_at < c.lb
    and coalesce(ru.status, '') <> 'running'
  union all
  select 'jobs', sj.id, null, sj.ver, sj.at from sj
  union all
  select 'emails', e.id, null, e.xmin::text, coalesce(e.received_at, e.created_at)
  from public.emails e, r, c
  where p_kind = 'slim' and e.user_id = p_user
    and e.archive_ref is null
    and coalesce(e.received_at, e.created_at) >= r.lo and coalesce(e.received_at, e.created_at) < r.hi
    and coalesce(e.received_at, e.created_at) < c.sb
    and coalesce(e.reply_state, 'none') not in ('draft', 'approved')
    and (e.body is not null or e.reply_draft is not null)
    and (e.job_id is null or exists (select 1 from public.jobs x where x.id = e.job_id
           and x.status in ('applied', 'interview', 'offer', 'rejected', 'skipped', 'failed')
           and not exists (select 1 from public.agent a where a.current_job = x.id)))
    and not exists (select 1 from public.assessments a where a.user_id = e.user_id and a.message_id = e.message_id and a.status in ('invited', 'reminded'))
$$;
revoke all on function public.archive_set2(uuid, text, text, jsonb) from public, anon, authenticated;

-- Each table's count and the MD5 of "key:version" in key order, joined by
-- commas (archive.mjs digest2 computes the same from the file).
create or replace function public.archive_digest2(p_user uuid, p_period text, p_kind text, p_cut jsonb)
returns jsonb
language sql
stable
as $$
  with t(tbl) as (values ('jobs'), ('emails'), ('job_events'), ('assessments'), ('outreach'), ('runs')),
  s as (
    select tbl, count(*) as n,
           md5(string_agg(coalesce(uid::text, num::text) || ':' || ver, ',' order by uid, num)) as h
    from public.archive_set2(p_user, p_period, p_kind, p_cut) group by tbl
  )
  select jsonb_object_agg(t.tbl, jsonb_build_object('rows', coalesce(s.n, 0), 'md5', coalesce(s.h, md5(''))))
  from t left join s on s.tbl = t.tbl
$$;
revoke all on function public.archive_digest2(uuid, text, text, jsonb) from public, anon, authenticated;

-- The part a new file of this person's period takes: the one recorded and
-- not yet acted on (it may be replaced), else the next.
create or replace function public.archive_next_part(p_user uuid, p_kind text, p_period text)
returns integer
language sql
stable
as $$
  select coalesce(
    (select l.part from public.archive_ledger l where l.user_id = p_user and l.kind = p_kind and l.period = p_period and l.state = 'recorded' order by l.part desc limit 1),
    (select max(l.part) + 1 from public.archive_ledger l where l.user_id = p_user and l.kind = p_kind and l.period = p_period),
    1)
$$;
revoke all on function public.archive_next_part(uuid, text, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 6. The owner's steps.
-- ---------------------------------------------------------------------------

-- (a) The plan for one person: the policy, and each period each tier would
-- take now, with its counts, its bytes in the database, the part and the
-- path its file would have; files left half done. Counts and sizes only.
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
    'resume', (select coalesce(jsonb_agg(jsonb_build_object('kind', l.kind, 'period', l.period, 'part', l.part, 'format', l.format) order by l.id), '[]'::jsonb)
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

-- (b) One page of one table of a person's period for the file, in key
-- order after p_after: [{"v": version, "r": row, "x": extra}] for rows,
-- [{"v": version, "id": key, "k": what it is, "f": the text moved}] for
-- slim. An application's file also holds the catalogue's text of it where
-- that is not its own copy.
create or replace function public.archive_rows2(p_user uuid, p_period text, p_kind text, p_cut jsonb, p_table text,
  p_after text default null, p_limit integer default 500)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  lim integer := greatest(1, least(coalesce(p_limit, 500), 1000));
  after_u uuid;
  out jsonb;
begin
  if not public.is_app_owner() then
    raise exception 'owner only';
  end if;
  if p_kind not in ('rows', 'slim') or p_period !~ '^[0-9]{4}(-(0[1-9]|1[0-2]))?$' then
    raise exception 'not an archive period';
  end if;
  perform public.archive_cut_check(p_cut);
  if p_table = 'job_events' then
    select coalesce(jsonb_agg(jsonb_build_object('v', x.ver, 'r', to_jsonb(x.ev)) order by (x.ev).id), '[]'::jsonb) into out from (
      select ev, s.ver from public.job_events ev
      join public.archive_set2(p_user, p_period, p_kind, p_cut) s on s.tbl = 'job_events' and s.num = ev.id
      where ev.id > coalesce(p_after::bigint, -1) order by ev.id limit lim) x;
    return out;
  end if;
  after_u := coalesce(p_after::uuid, '00000000-0000-0000-0000-000000000000'::uuid);
  if p_table = 'jobs' and p_kind = 'slim' then
    select coalesce(jsonb_agg(jsonb_build_object(
             'v', x.ver, 'id', x.id,
             'k', jsonb_build_object('url', x.url, 'title', x.title, 'company', x.company, 'status', x.status, 'applied_at', x.applied_at),
             'f', jsonb_strip_nulls(jsonb_build_object(
                    'description', x.description,
                    'catalogue_text', case when x.cat is distinct from x.description then x.cat end,
                    'tailored_resume', x.tailored_resume,
                    'score_reason', x.score_reason,
                    'ats_gaps', to_jsonb(x.ats_gaps))))
           order by x.id), '[]'::jsonb) into out from (
      select t.id, t.url, t.title, t.company, t.status, t.applied_at, t.description, t.tailored_resume, t.score_reason, t.ats_gaps, s.ver,
             (select pt.description from public.posting_texts pt where pt.url_hash = public.url_fingerprint(t.url)) as cat
      from public.jobs t join public.archive_set2(p_user, p_period, p_kind, p_cut) s on s.tbl = 'jobs' and s.uid = t.id
      where t.id > after_u order by t.id limit lim) x;
  elsif p_table = 'emails' and p_kind = 'slim' then
    select coalesce(jsonb_agg(jsonb_build_object(
             'v', x.ver, 'id', x.id,
             'k', jsonb_build_object('message_id', x.message_id, 'subject', x.subject, 'received_at', x.received_at, 'job_id', x.job_id),
             'f', jsonb_strip_nulls(jsonb_build_object('body', x.body, 'reply_draft', x.reply_draft)))
           order by x.id), '[]'::jsonb) into out from (
      select t.id, t.message_id, t.subject, t.received_at, t.job_id, t.body, t.reply_draft, s.ver
      from public.emails t join public.archive_set2(p_user, p_period, p_kind, p_cut) s on s.tbl = 'emails' and s.uid = t.id
      where t.id > after_u order by t.id limit lim) x;
  elsif p_kind = 'slim' then
    out := '[]'::jsonb;
  elsif p_table = 'jobs' then
    select coalesce(jsonb_agg(jsonb_build_object('v', x.ver, 'r', to_jsonb(x.t))
             || case when (x.t).status in ('applied', 'interview', 'offer', 'rejected') and x.cat is not null and x.cat is distinct from (x.t).description
                     then jsonb_build_object('x', jsonb_build_object('catalogue_text', x.cat)) else '{}'::jsonb end
           order by (x.t).id), '[]'::jsonb) into out from (
      select t, s.ver, (select pt.description from public.posting_texts pt where pt.url_hash = public.url_fingerprint(t.url)) as cat
      from public.jobs t join public.archive_set2(p_user, p_period, p_kind, p_cut) s on s.tbl = 'jobs' and s.uid = t.id
      where t.id > after_u order by t.id limit lim) x;
  elsif p_table = 'emails' then
    select coalesce(jsonb_agg(jsonb_build_object('v', x.ver, 'r', to_jsonb(x.t)) order by (x.t).id), '[]'::jsonb) into out from (
      select t, s.ver from public.emails t join public.archive_set2(p_user, p_period, p_kind, p_cut) s on s.tbl = 'emails' and s.uid = t.id
      where t.id > after_u order by t.id limit lim) x;
  elsif p_table = 'assessments' then
    select coalesce(jsonb_agg(jsonb_build_object('v', x.ver, 'r', to_jsonb(x.t)) order by (x.t).id), '[]'::jsonb) into out from (
      select t, s.ver from public.assessments t join public.archive_set2(p_user, p_period, p_kind, p_cut) s on s.tbl = 'assessments' and s.uid = t.id
      where t.id > after_u order by t.id limit lim) x;
  elsif p_table = 'outreach' then
    select coalesce(jsonb_agg(jsonb_build_object('v', x.ver, 'r', to_jsonb(x.t)) order by (x.t).id), '[]'::jsonb) into out from (
      select t, s.ver from public.outreach t join public.archive_set2(p_user, p_period, p_kind, p_cut) s on s.tbl = 'outreach' and s.uid = t.id
      where t.id > after_u order by t.id limit lim) x;
  elsif p_table = 'runs' then
    select coalesce(jsonb_agg(jsonb_build_object('v', x.ver, 'r', to_jsonb(x.t)) order by (x.t).id), '[]'::jsonb) into out from (
      select t, s.ver from public.runs t join public.archive_set2(p_user, p_period, p_kind, p_cut) s on s.tbl = 'runs' and s.uid = t.id
      where t.id > after_u order by t.id limit lim) x;
  else
    raise exception 'not an archived table';
  end if;
  return out;
end;
$$;
revoke all on function public.archive_rows2(uuid, text, text, jsonb, text, text, integer) from public, anon;
grant execute on function public.archive_rows2(uuid, text, text, jsonb, text, text, integer) to authenticated;

-- (c) The file is written and read back: record it. Refused unless the
-- cutoffs are within the policy now, the path is this person's for the
-- part due, the object is stored with this size, and the file's keys and
-- versions are exactly the rows of that period in the database now.
create or replace function public.archive_record2(
  p_user uuid, p_kind text, p_period text, p_cut jsonb, p_digest jsonb, p_bytes bigint, p_raw_bytes bigint,
  p_sha256 text, p_path text)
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
  perform public.archive_cut_check(p_cut);
  v_part := public.archive_next_part(p_user, p_kind, p_period);
  if p_path is distinct from public.archive_object_path(p_user, p_kind, p_period, v_part) then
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
  insert into public.archive_ledger as l (user_id, period, kind, part, format, cutoffs, row_counts, ids_digest, bytes, raw_bytes, sha256, path)
  values (p_user, p_period, p_kind, v_part, 2, p_cut, (select jsonb_object_agg(k, v -> 'rows') from jsonb_each(d) as e(k, v)), d,
          p_bytes, p_raw_bytes, p_sha256, p_path)
  on conflict (user_id, kind, period, part) do update
    set row_counts = excluded.row_counts, ids_digest = excluded.ids_digest, bytes = excluded.bytes, format = 2,
        cutoffs = excluded.cutoffs, raw_bytes = excluded.raw_bytes, sha256 = excluded.sha256, created_at = now()
    where l.state = 'recorded'
  returning l.id into lid;
  if lid is null then
    raise exception 'already archived and removed';
  end if;
  return lid;
end;
$$;
revoke all on function public.archive_record2(uuid, text, text, jsonb, jsonb, bigint, bigint, text, text) from public, anon;
grant execute on function public.archive_record2(uuid, text, text, jsonb, jsonb, bigint, bigint, text, text) to authenticated;

-- (d) Act on a recorded file, at most max_rows of each table a call, until
-- nothing is left. The first call checks once more that the file is stored
-- at its size and that the database holds exactly what it holds, fixes the
-- list (with each row's version), and for an archive of rows keeps every
-- posting's fingerprint and every application's stub. Each batch acts only
-- on rows still at the version the file holds; a row changed since stays
-- whole and is counted. Slim: the moved text is let go and the row says
-- which file has it. Rows: removed, postings last, each only once its
-- fingerprint (and stub) is there; then the catalogue's text of a posting
-- no row still whole refers to.
create or replace function public.archive_apply(p_user uuid, p_kind text, p_period text, p_part integer, max_rows integer default 2000)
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
  n_st integer := 0;
  n_tx integer := 0;
  n_kept integer := 0;
  n integer;
  gone_h bigint[];
  left_n bigint;
begin
  if not public.is_app_owner() then
    raise exception 'owner only';
  end if;
  select * into l from public.archive_ledger
   where user_id = p_user and kind = p_kind and period = p_period and part = p_part for update;
  if not found then
    raise exception 'no archive recorded for this period';
  end if;
  if l.state = 'removed' then
    return jsonb_build_object('state', 'removed', 'left', 0);
  end if;
  if l.format <> 2 then
    raise exception 'changed since it was archived: archive it again';
  end if;
  if l.state = 'recorded' then
    if not exists (select 1 from storage.objects o where o.bucket_id = 'archive' and o.name = l.path
                   and coalesce((o.metadata ->> 'size')::bigint, -1) = l.bytes) then
      raise exception 'the archive file is not stored';
    end if;
    if public.archive_digest2(p_user, p_period, p_kind, l.cutoffs) is distinct from l.ids_digest then
      raise exception 'changed since it was archived: archive it again';
    end if;
    insert into public.archive_pending (ledger_id, tbl, row_id, ver)
    select l.id, s.tbl, coalesce(s.uid::text, s.num::text), s.ver from public.archive_set2(p_user, p_period, p_kind, l.cutoffs) s;
    if p_kind = 'rows' then
      -- For good, except a posting never applied to that expired in the
      -- queue: held back 45 days, as one set aside, then free to be found
      -- again. The trigger keeps an 'archived' one as it is.
      insert into public.posting_seen (user_id, url_hash, why)
      select p_user, public.url_fingerprint(j.url),
             case when bool_and(j.status in ('new', 'queued')) then 'scored' else 'archived' end
      from public.jobs j join public.archive_pending p on p.ledger_id = l.id and p.tbl = 'jobs' and j.id = p.row_id::uuid
      group by public.url_fingerprint(j.url)
      on conflict (user_id, url_hash) do update set why = excluded.why, seen_on = current_date;
      get diagnostics n_fp = row_count;
      insert into public.archive_stubs (user_id, company, job_id, url_hash, title, location, status, applied_at, ledger_id)
      select p_user, left(coalesce(j.company, ''), 200), j.id, public.url_fingerprint(j.url), left(j.title, 300), left(j.location, 200),
             j.status, j.applied_at, l.id
      from public.jobs j join public.archive_pending p on p.ledger_id = l.id and p.tbl = 'jobs' and j.id = p.row_id::uuid
      where j.status in ('applied', 'interview', 'offer', 'rejected')
      on conflict (user_id, company, job_id) do update
        set status = excluded.status, applied_at = excluded.applied_at, ledger_id = excluded.ledger_id;
      get diagnostics n_st = row_count;
    end if;
    update public.archive_ledger set state = 'removing' where id = l.id;
  end if;

  if p_kind = 'slim' then
    perform set_config('app.lean_trim', 'on', true);
    with p as (
      delete from public.archive_pending x
      where x.ctid in (select ctid from public.archive_pending where ledger_id = l.id and tbl = 'jobs' limit lim)
      returning x.row_id, x.ver
    ), u as (
      update public.jobs t set description = null, tailored_resume = null, score_reason = null, ats_gaps = null, archive_ref = l.id
      from p where t.id = p.row_id::uuid and t.user_id = p_user and t.xmin::text = p.ver
      returning 1)
    select (select count(*) from p), (select count(*) from u) into n, n_jo;
    n_kept := n_kept + n - n_jo;
    with p as (
      delete from public.archive_pending x
      where x.ctid in (select ctid from public.archive_pending where ledger_id = l.id and tbl = 'emails' limit lim)
      returning x.row_id, x.ver
    ), u as (
      update public.emails t set body = null, reply_draft = null, archive_ref = l.id
      from p where t.id = p.row_id::uuid and t.user_id = p_user and t.xmin::text = p.ver
      returning 1)
    select (select count(*) from p), (select count(*) from u) into n, n_em;
    n_kept := n_kept + n - n_em;
    perform set_config('app.lean_trim', '', true);
  else
    with p as (
      delete from public.archive_pending x
      where x.ctid in (select ctid from public.archive_pending where ledger_id = l.id and tbl = 'job_events' limit lim)
      returning x.row_id, x.ver
    ), u as (
      delete from public.job_events t using p where t.id = p.row_id::bigint and t.user_id = p_user and t.xmin::text = p.ver
      returning 1)
    select (select count(*) from p), (select count(*) from u) into n, n_ev;
    n_kept := n_kept + n - n_ev;

    with p as (
      delete from public.archive_pending x
      where x.ctid in (select ctid from public.archive_pending where ledger_id = l.id and tbl = 'emails' limit lim)
      returning x.row_id, x.ver
    ), u as (
      delete from public.emails t using p where t.id = p.row_id::uuid and t.user_id = p_user and t.xmin::text = p.ver
      returning 1)
    select (select count(*) from p), (select count(*) from u) into n, n_em;
    n_kept := n_kept + n - n_em;

    with p as (
      delete from public.archive_pending x
      where x.ctid in (select ctid from public.archive_pending where ledger_id = l.id and tbl = 'assessments' limit lim)
      returning x.row_id, x.ver
    ), u as (
      delete from public.assessments t using p where t.id = p.row_id::uuid and t.user_id = p_user and t.xmin::text = p.ver
      returning 1)
    select (select count(*) from p), (select count(*) from u) into n, n_as;
    n_kept := n_kept + n - n_as;

    with p as (
      delete from public.archive_pending x
      where x.ctid in (select ctid from public.archive_pending where ledger_id = l.id and tbl = 'outreach' limit lim)
      returning x.row_id, x.ver
    ), u as (
      delete from public.outreach t using p where t.id = p.row_id::uuid and t.user_id = p_user and t.xmin::text = p.ver
      returning 1)
    select (select count(*) from p), (select count(*) from u) into n, n_ou;
    n_kept := n_kept + n - n_ou;

    with p as (
      delete from public.archive_pending x
      where x.ctid in (select ctid from public.archive_pending where ledger_id = l.id and tbl = 'runs' limit lim)
      returning x.row_id, x.ver
    ), u as (
      delete from public.runs t using p where t.id = p.row_id::uuid and t.user_id = p_user and t.xmin::text = p.ver
      returning 1)
    select (select count(*) from p), (select count(*) from u) into n, n_ru;
    n_kept := n_kept + n - n_ru;

    -- Postings last, once what points at them has gone, each only with its
    -- fingerprint and, if it was sent, its stub there. A posting whose
    -- mail or events changed since (and so stayed) stays with them.
    if not exists (select 1 from public.archive_pending where ledger_id = l.id and tbl <> 'jobs') then
      with p as (
        delete from public.archive_pending x
        where x.ctid in (select ctid from public.archive_pending where ledger_id = l.id and tbl = 'jobs' limit lim)
        returning x.row_id, x.ver
      ), gone as (
        delete from public.jobs t using p
        where t.id = p.row_id::uuid and t.user_id = p_user and t.xmin::text = p.ver
          and exists (select 1 from public.posting_seen s
                      where s.user_id = p_user and s.url_hash = public.url_fingerprint(t.url)
                        and (s.why = 'archived' or (t.status in ('new', 'queued') and s.why = 'scored')))
          and (t.status not in ('applied', 'interview', 'offer', 'rejected')
               or exists (select 1 from public.archive_stubs st where st.user_id = p_user and st.job_id = t.id))
          and not exists (select 1 from public.emails e where e.job_id = t.id)
          and not exists (select 1 from public.job_events ev where ev.job_id = t.id)
        returning public.url_fingerprint(t.url) as h
      )
      select (select count(*) from p), (select count(*) from gone), (select array_agg(distinct h) from gone) into n, n_jo, gone_h;
      n_kept := n_kept + n - n_jo;
      if n_jo > 0 then
        delete from public.posting_texts t
        where t.url_hash = any (gone_h)
          and not exists (select 1 from public.jobs j where public.url_fingerprint(j.url) = t.url_hash and j.archive_ref is null);
        get diagnostics n_tx = row_count;
      end if;
    end if;
  end if;

  select count(*) into left_n from public.archive_pending where ledger_id = l.id;
  update public.archive_ledger set kept = kept + n_kept,
         state = case when left_n = 0 then 'removed' else state end,
         removed_at = case when left_n = 0 then now() else removed_at end
   where id = l.id;
  return jsonb_build_object(
    'state', case when left_n = 0 then 'removed' else 'removing' end,
    'fingerprints', n_fp, 'stubs', n_st, 'jobs', n_jo, 'emails', n_em, 'job_events', n_ev,
    'assessments', n_as, 'outreach', n_ou, 'runs', n_ru, 'texts', n_tx, 'kept', n_kept, 'left', left_n);
end;
$$;
revoke all on function public.archive_apply(uuid, text, text, integer, integer) from public, anon;
grant execute on function public.archive_apply(uuid, text, text, integer, integer) to authenticated;

-- (e) The catalogue's texts that no row still whole refers to: every
-- posting holding one was removed (lean storage, retention, archival) or
-- slimmed (its file holds the text). A report unless p_dry is false. The
-- catalogue is locked against new writes for the moment it takes, so a
-- posting being saved now is seen (its text kept) or waits; a text a day
-- old or less is never taken.
create or replace function public.posting_texts_gc(p_max integer default 5000, p_dry boolean default true)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  lim integer := greatest(1, least(coalesce(p_max, 5000), 50000));
  cand bigint;
  b bigint;
  n integer := 0;
begin
  if not public.is_app_owner() then
    raise exception 'owner only';
  end if;
  select count(*), coalesce(sum(pg_column_size(t.description)), 0) into cand, b
  from public.posting_texts t
  where t.first_seen < now() - interval '1 day'
    and not exists (select 1 from public.jobs j where j.archive_ref is null and public.url_fingerprint(j.url) = t.url_hash);
  if coalesce(p_dry, true) or cand = 0 then
    return jsonb_build_object('candidates', cand, 'bytes', b, 'removed', 0);
  end if;
  perform set_config('lock_timeout', '3s', true);
  lock table public.posting_texts in share row exclusive mode;
  -- A new statement, so a new snapshot: every save that held the catalogue
  -- has committed and is seen here.
  delete from public.posting_texts t
  where t.url_hash in (
    select t2.url_hash from public.posting_texts t2
    where t2.first_seen < now() - interval '1 day'
      and not exists (select 1 from public.jobs j where j.archive_ref is null and public.url_fingerprint(j.url) = t2.url_hash)
    limit lim);
  get diagnostics n = row_count;
  return jsonb_build_object('candidates', cand, 'bytes', b, 'removed', n);
end;
$$;
revoke all on function public.posting_texts_gc(integer, boolean) from public, anon;
grant execute on function public.posting_texts_gc(integer, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- 7. 20261129070000, kept working on the new ledger, and made safe.
-- ---------------------------------------------------------------------------

-- Its record: a year's first rows file.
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
  insert into public.archive_ledger as l (user_id, period, kind, part, format, row_counts, ids_digest, bytes, raw_bytes, sha256, path)
  values (p_user, p_period, 'rows', 1, 1, (select jsonb_object_agg(k, v -> 'rows') from jsonb_each(d) as e(k, v)), d, p_bytes, p_raw_bytes, p_sha256, p_path)
  on conflict (user_id, kind, period, part) do update
    set row_counts = excluded.row_counts, ids_digest = excluded.ids_digest, bytes = excluded.bytes,
        raw_bytes = excluded.raw_bytes, sha256 = excluded.sha256, created_at = now()
    where l.state = 'recorded' and l.format = 1
  returning l.id into lid;
  if lid is null then
    raise exception 'already archived and removed';
  end if;
  return lid;
end;
$$;
revoke all on function public.archive_record(uuid, text, jsonb, bigint, bigint, text, text, boolean) from public, anon;
grant execute on function public.archive_record(uuid, text, jsonb, bigint, bigint, text, text, boolean) to authenticated;

-- Its removal: as before, and each archived application leaves its stub,
-- and the catalogue keeps a text any row still whole refers to.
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
  select * into l from public.archive_ledger
   where user_id = p_user and period = p_period and kind = 'rows' and part = 1 and format = 1 for update;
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
    insert into public.archive_stubs (user_id, company, job_id, url_hash, title, location, status, applied_at, ledger_id)
    select p_user, left(coalesce(j.company, ''), 200), j.id, public.url_fingerprint(j.url), left(j.title, 300), left(j.location, 200),
           j.status, j.applied_at, l.id
    from public.jobs j join public.archive_pending p on p.ledger_id = l.id and p.tbl = 'jobs' and j.id = p.row_id::uuid
    where j.status in ('applied', 'interview', 'offer', 'rejected')
    on conflict (user_id, company, job_id) do nothing;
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
        and (t.status not in ('applied', 'interview', 'offer', 'rejected')
             or exists (select 1 from public.archive_stubs st where st.user_id = p_user and st.job_id = t.id))
      returning public.url_fingerprint(t.url) as h
    )
    select count(*), array_agg(distinct h) into n_jo, gone_h from gone;
    if n_jo > 0 then
      delete from public.posting_texts t
      where t.url_hash = any (gone_h)
        and not exists (select 1 from public.jobs j where public.url_fingerprint(j.url) = t.url_hash and j.archive_ref is null);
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

-- Letting go of an application's text, or of mail, with no file holding
-- it: nobody signed in may any more (the slim tier above does it with the
-- file first).
revoke execute on function public.archive_slim(uuid, integer) from authenticated;
revoke execute on function public.archive_mail(uuid, integer) from authenticated;

-- Lean storage (compact_postings, as in 20261129070000) keeps setting aside
-- far and scored-out postings, each remembered; but it no longer cuts an
-- application's text as sent to 600 characters or lets go of old alert
-- bodies with no file holding them: the slim tier moves both, file first.
-- Reported as 0.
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
      'applied', 0,
      'far_bytes', coalesce(sum(t) filter (where kind in ('far', 'scored')), 0),
      'applied_bytes', 0)
      into r from k;
    return r || jsonb_build_object(
      'mail', 0,
      'mail_bytes', 0,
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

    -- An application's text as sent, and mail, now leave only with a file
    -- holding them first (archive_apply, slim): nothing cut here.
    applied_n := 0;
    mail_n := 0;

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

-- ---------------------------------------------------------------------------
-- 8. The files: the new names in the same private folders.
-- ---------------------------------------------------------------------------
drop policy if exists "app owner writes archive" on storage.objects;
create policy "app owner writes archive" on storage.objects for insert to authenticated
  with check (bucket_id = 'archive' and (select public.is_app_owner())
    and name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9]{4}(-(0[1-9]|1[0-2]))?(\.slim)?(\.p[0-9]{1,4})?\.jsonl\.gz$');

drop policy if exists "app owner replaces unremoved archive" on storage.objects;
create policy "app owner replaces unremoved archive" on storage.objects for update to authenticated
  using (bucket_id = 'archive' and (select public.is_app_owner()) and not public.archive_path_locked(name))
  with check (bucket_id = 'archive' and (select public.is_app_owner()) and not public.archive_path_locked(name)
    and name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9]{4}(-(0[1-9]|1[0-2]))?(\.slim)?(\.p[0-9]{1,4})?\.jsonl\.gz$');

notify pgrst, 'reload schema';
