-- ============================================================================
-- asr/life2 (3 Dec 2026): equal functionality, not equal authority; and the
-- owner administers accounts without reading a member's private content.
--
-- The owner's decision: every member has the same personal job-seeking
-- functions as the owner. Approving, revoking, removing and resetting a
-- person, infrastructure, global settings and privileged operations stay the
-- owner's. A person's applications, answers, mail, credentials and resumes are
-- theirs alone, also from the owner's ordinary account.
--
-- What the database already holds (read again for this migration, every
-- policy and every SECURITY DEFINER function that names the owner):
--   - every person table's row level security is "my own rows, and I am
--     active" (own_rows and its kin, by app_uid()): the owner's own session,
--     with no x-act-as header, sees the owner's rows and nobody else's;
--   - members: the owner reads the list and decides (approve, revoke, remove);
--   - admin_overview: one line an account, names, addresses and COUNTS; no
--     posting, answer, message, credential or resume text;
--   - admin_reset_workspace, archive_apply/remove/record, compaction,
--     retention, storage and schema reports: operations and sizes;
--   - the views are security_invoker.
--
-- What this migration closes (each was a read of a member's private content
-- by the owner's ordinary session, with no header at all):
--   1. archive_rows and archive_rows2 handed back whole rows (postings, mail,
--      assessments, notes, runs) of ANY person named in p_user to any session
--      of the owner. They now require the caller to be ACTING FOR that person
--      (app_uid() = p_user): the owner for the owner's own rows; for a
--      member's, only a request that carries x-act-as naming them, which is
--      what the engine's archive job sends (archive.mjs) and the panel never
--      does. Bodies copied exactly from 20261129070000 and 20261129100000
--      (search path as 20261207100000 pinned it), with that one condition added and nothing else (still the
--      owner's only: the engine login is not accepted here until the cut-over widens the whole archive path).
--   2. Storage, bucket "artifacts" (each person's uploaded resume file): the
--      policy "app owner manages artifacts" let the owner's login read, WRITE,
--      REPLACE and DELETE every person's files. The engine only ever reads a
--      person's resume file there. Replaced by a read-only policy for the
--      owner's login and a listed engine; everybody, the owner included,
--      still manages their own folder ("members manage own artifacts").
--
-- THE REMAINING GAP, on purpose and documented (docs/ENGINE-CREDENTIALS.md):
-- until the engine has its own login, the engine signs in with the owner's and
-- names the person it works for in x-act-as; and it reads a person's resume
-- file and writes the archive with the owner's token. A request made with the
-- owner's token and that header is therefore the engine's path, and the
-- database cannot tell who sent it. The panel never sends the header on a
-- signed-in session (tested: src/lib/owner-boundary.test.ts). The gap closes
-- when the owner provisions the engine login and the cut-over is applied
-- (docs/drafts/engine_cutover.draft.sql): the owner's login then loses the
-- header. The uploaded-file read policy below already accepts the engine; the archive functions (archive_policy,
-- archive_plan, archive_apply, archive_rows, archive_rows2 and the archive bucket) do not yet, and move together
-- at the cut-over.
--
-- Additive and idempotent: two functions replaced (one condition each), one
-- storage policy replaced by a narrower one. No table, column or row changes;
-- nothing granted to anon; no dynamic SQL. Apply AFTER the engine code that
-- sends the header from the archive job is on main (archive.mjs); the hourly
-- rounds do not use these functions.
-- ============================================================================

set lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- 1. A person's rows are read out only by a caller acting for that person.
create or replace function public.archive_rows(p_user uuid, p_period text, p_table text, p_after text default null, p_limit integer default 500)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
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
  -- 20261212110000: a person's rows are read out only by a caller acting for that person.
  if p_user is null or p_user is distinct from public.app_uid() then
    raise exception 'not acting for this person' using errcode = '42501';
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

create or replace function public.archive_rows2(p_user uuid, p_period text, p_kind text, p_cut jsonb, p_table text,
  p_after text default null, p_limit integer default 500)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  lim integer := greatest(1, least(coalesce(p_limit, 500), 1000));
  after_u uuid;
  out jsonb;
begin
  if not public.is_app_owner() then
    raise exception 'owner only';
  end if;
  -- 20261212110000: a person's rows are read out only by a caller acting for that person.
  if p_user is null or p_user is distinct from public.app_uid() then
    raise exception 'not acting for this person' using errcode = '42501';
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

-- ---------------------------------------------------------------------------
-- 2. The owner's login reads a person's uploaded files (the engine attaches a
-- person's own resume file); it does not write, replace or delete them.
drop policy if exists "app owner manages artifacts" on storage.objects;
drop policy if exists "app owner reads artifacts" on storage.objects;
create policy "app owner reads artifacts" on storage.objects
  for select to authenticated
  using (bucket_id = 'artifacts' and ((select public.is_app_owner()) or (select public.is_engine())));

comment on function public.archive_rows(uuid, text, text, text, integer) is
  'A person''s archived rows, a page at a time, for the archive job: only for a caller acting for that person (the owner for their own rows; x-act-as naming a member, the engine''s path).';
comment on function public.archive_rows2(uuid, text, text, jsonb, text, text, integer) is
  'As archive_rows, for the adaptive archive: only for a caller acting for that person.';
