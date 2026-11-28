-- ============================================================================
-- Storage, measured; and postings that can never be applied to, kept lean.
--
-- storage_report()      owner only, changes nothing: the database's size, each
--                       table's size and rows, the jobs table's bytes per row,
--                       and what each retention step below would touch.
-- retention_apply(step) owner only; does at most max_rows rows a call:
--   'thin'    a posting nobody applied to, older than 45 days by when it was
--             posted and when it was found, keeps its row (address, title,
--             employer, place, status, score: what stops it being saved,
--             scored or applied to twice) and loses its description and any
--             resume written for it, which are most of its bytes.
--   'delete'  the same, older than 180 days, and pointed at by nothing.
--
-- Never touched, in either step: anything applied to, confirmed, tried at
-- least once, waiting for the person (needs_help and every help_reason),
-- queued or in hand, called about, or pointed at by an email, an outreach
-- note or a saved sign-in (the tables that point at a posting today). Applying
-- takes only postings from the last 14 days, and every reader that looks
-- back (placing, the review, the supply report, the duplicate guards) looks
-- 30 or 60 days back, so 45 and 180 days leave every one of them as it was.
-- ============================================================================

create or replace function public.retention_eligible(j public.jobs, step text)
returns boolean
language sql
stable
set search_path = public
as $$
  select j.status in ('new', 'skipped')
     and j.applied_at is null
     and j.confirmed_at is null
     and coalesce(j.attempts, 0) = 0
     and j.help_reason is null
     and j.call_at is null
     and j.call_state is null
     and j.found_at < now() - case when step = 'delete' then interval '180 days' else interval '45 days' end
     and coalesce(j.posted_at, j.found_at) < now() - case when step = 'delete' then interval '180 days' else interval '45 days' end
$$;

create or replace function public.retention_unreferenced(job uuid)
returns boolean
language sql
stable
set search_path = public
as $$
  select not exists (select 1 from public.emails where job_id = job)
     and not exists (select 1 from public.outreach where job_id = job)
     and not exists (select 1 from public.site_accounts where job_id = job)
$$;

revoke all on function public.retention_eligible(public.jobs, text) from public, anon, authenticated;
revoke all on function public.retention_unreferenced(uuid) from public, anon, authenticated;

create or replace function public.storage_report()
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
    'database_bytes', pg_database_size(current_database()),
    'tables', (
      select jsonb_object_agg(c.relname, jsonb_build_object(
        'total', pg_total_relation_size(c.oid),
        'indexes', pg_indexes_size(c.oid),
        'rows', coalesce(s.n_live_tup, 0),
        'dead', coalesce(s.n_dead_tup, 0)))
      from pg_class c
      left join pg_stat_user_tables s on s.relid = c.oid
      where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'),
    'jobs', (
      select jsonb_build_object(
        'rows', count(*),
        'people', count(distinct j.user_id),
        'avg_row_bytes', coalesce(round(avg(pg_column_size(j.*))), 0),
        'avg_description_bytes', coalesce(round(avg(coalesce(pg_column_size(j.description), 0))), 0),
        'avg_resume_bytes', coalesce(round(avg(coalesce(pg_column_size(j.tailored_resume), 0))), 0),
        'found_last_1_day', count(*) filter (where j.found_at >= now() - interval '1 day'),
        'found_last_7_days', count(*) filter (where j.found_at >= now() - interval '7 days'),
        'found_last_30_days', count(*) filter (where j.found_at >= now() - interval '30 days'),
        'oldest_found_days', coalesce(extract(day from now() - min(j.found_at))::int, 0),
        'by_status', (select jsonb_object_agg(status, n) from (select status, count(*) n from public.jobs group by status) x))
      from public.jobs j),
    'retention', jsonb_build_object(
      'thin', (
        select jsonb_build_object(
          'rows', count(*),
          'bytes', coalesce(sum(coalesce(pg_column_size(j.description), 0) + coalesce(pg_column_size(j.tailored_resume), 0)), 0))
        from public.jobs j
        where public.retention_eligible(j, 'thin')
          and (j.description is not null or j.tailored_resume is not null)),
      'delete', (
        select jsonb_build_object('rows', count(*), 'bytes', coalesce(sum(pg_column_size(j.*)), 0))
        from public.jobs j
        where public.retention_eligible(j, 'delete') and public.retention_unreferenced(j.id)))
  ) into out;
  return out;
end;
$$;

create or replace function public.retention_apply(step text, max_rows integer default 2000)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  n integer := 0;
  lim integer := least(greatest(coalesce(max_rows, 2000), 1), 5000);
begin
  if not public.is_app_owner() then
    raise exception 'owner only';
  end if;
  if step = 'thin' then
    with pick as (
      select j.id from public.jobs j
      where public.retention_eligible(j, 'thin')
        and (j.description is not null or j.tailored_resume is not null)
      limit lim
    )
    update public.jobs set description = null, tailored_resume = null
    where id in (select id from pick);
    get diagnostics n = row_count;
  elsif step = 'delete' then
    with pick as (
      select j.id from public.jobs j
      where public.retention_eligible(j, 'delete') and public.retention_unreferenced(j.id)
      limit lim
    )
    delete from public.jobs where id in (select id from pick);
    get diagnostics n = row_count;
  else
    raise exception 'step is thin or delete';
  end if;
  return jsonb_build_object('step', step, 'rows', n);
end;
$$;

revoke all on function public.storage_report() from public, anon;
revoke all on function public.retention_apply(text, integer) from public, anon;
grant execute on function public.storage_report() to authenticated;
grant execute on function public.retention_apply(text, integer) to authenticated;
