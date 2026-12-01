-- ============================================================================
-- Database efficiency (fc/dbeff), owner-approved 1 Dec 2026 subject to
-- measured benefit and security testing. Additive and idempotent; the engine
-- feature-detects both functions and works as before without them.
--
-- 1. public.text_stamps(statuses, remote, after): a short stamp of each of
--    the caller's postings' text, so a reader can tell the text has not
--    changed without reading it (descache.mjs). posting_texts.last_seen moves only when the
--    catalogue's text changes (jobs_share_text: "do update ... where
--    description is distinct"); a posting's own copy (kept once sent) is
--    stamped by its digest. One query a page, SECURITY DEFINER scoped to
--    the caller's own postings (app_uid, is_active_member), as
--    full_description is. A computed column was measured first and dropped:
--    under posting_texts' policy it took 16.8 s for 1,000 rows on the
--    benchmark, and as a definer called once a row 115 ms.
--
-- 2. public.set_fit_ranks(jsonb): the fit order (fitwrite.mjs) in one
--    statement instead of one PATCH a posting (1,621 single-row updates in 36
--    minutes on 1 Dec). SECURITY INVOKER as well: it runs under the jobs
--    policy (own_rows: user_id = app_uid() and an active member), the same
--    scope as the PATCH it replaces, and says so again in its own WHERE. It
--    writes fit_rank only, only on a posting still queued and never pressed,
--    only a changed value inside the column's bound, at most 5,000 a call.
--    It needs no elevated rights, so it is given none: a member can never
--    reach another person's postings through it.
-- ============================================================================

set lock_timeout = '5s';

create or replace function public.text_stamps(p_statuses text[], p_remote boolean default null, p_after uuid default null)
returns table (id uuid, stamp text)
language sql
stable
security definer
set search_path = ''
as $$
  -- The caller's own postings only (app_uid: the person acted for), and
  -- only for an active member; at most 1,000 a call, in id order after
  -- p_after (keyset pages).
  select j.id,
         coalesce(md5(j.description), '') || ':' ||
         coalesce(t.url_hash::text || '@' || (extract(epoch from t.last_seen) * 1000000)::bigint::text, '')
    from public.jobs j
    left join public.posting_texts t on t.url_hash = public.url_fingerprint(j.url)
   where j.user_id = (select public.app_uid())
     and (select public.is_active_member())
     and j.status = any (p_statuses)
     and (p_remote is null or j.remote is not distinct from p_remote)
     and (p_after is null or j.id > p_after)
   order by j.id
   limit 1000
$$;
revoke all on function public.text_stamps(text[], boolean, uuid) from public, anon;
grant execute on function public.text_stamps(text[], boolean, uuid) to authenticated, service_role;

create or replace function public.set_fit_ranks(p_ranks jsonb)
returns integer
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  n integer;
begin
  if p_ranks is null or jsonb_typeof(p_ranks) <> 'array' then
    raise exception 'set_fit_ranks: an array of {id, fit_rank} is expected' using errcode = '22023';
  end if;
  if jsonb_array_length(p_ranks) > 5000 then
    raise exception 'set_fit_ranks: at most 5000 a call' using errcode = '54000';
  end if;
  if not coalesce((select public.is_active_member()), false) then
    return 0;
  end if;
  with x as (
    select distinct on (r.id) r.id, r.fit_rank
      from jsonb_to_recordset(p_ranks) as r(id uuid, fit_rank double precision)
     where r.id is not null and r.fit_rank is not null and r.fit_rank between -5 and 5
     order by r.id
  ), u as (
    update public.jobs j
       set fit_rank = x.fit_rank
      from x
     where j.id = x.id
       and j.user_id = (select public.app_uid())
       and j.status = 'queued'
       and j.submitted_at is null
       and j.fit_rank is distinct from x.fit_rank
    returning 1
  )
  select count(*)::integer into n from u;
  return n;
end;
$$;
revoke all on function public.set_fit_ranks(jsonb) from public, anon;
grant execute on function public.set_fit_ranks(jsonb) to authenticated, service_role;

notify pgrst, 'reload schema';
