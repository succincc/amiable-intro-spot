-- ============================================================================
-- Lean storage (docs/STORAGE.md stages 2 and 4), approved by the owner on
-- 28 Nov 2026 with safeguards. Structure and functions only: applying this
-- migration changes no row. Rows change only when the owner calls
-- compact_postings('apply'), after compact_postings('report').
--
-- posting_seen      one person's memory of a posting that was set aside for
--                   good: a 64-bit hash of its exact address, why, and when.
--                   About 60 bytes where the posting's row was about 3 KB.
-- jobs_skip_seen    a reader saving a posting this person has already set
--                   aside (within 45 days) is quietly not saved: every reader
--                   inserts through the same table, so none of them changes.
--                   Only new postings are held back: anything inserted as
--                   applied (a board's own record of an application) always
--                   goes in.
-- search changed    when a person changes what they search for (titles,
--                   exclusions, radius, places, remote), their memory is
--                   cleared, so a posting that has become relevant comes back.
-- compact_postings  owner only. 'report' counts; 'apply' does at most
--                   max_rows of each kind a call:
--   far      set aside for distance, country, another state's residency or
--            an excluded title: remembered in posting_seen, then removed.
--   scored   set aside by the score more than 21 days ago: remembered (so
--            the model is not asked again), then removed.
--   applied  sent more than 30 days ago, no interview or offer: the
--            employer's posting text cut to 600 characters. The row, its
--            notes, dates, status and the resume sent all stay.
--   mail     messages filed "other", tied to no application, older than 30
--            days: the body let go; the subject and snippet stay.
--   expired  memories older than 45 days removed.
-- Never touched: anything new, queued, in review, waiting for the person,
-- tried at least once, confirmed, called about, or pointed at by an email,
-- an outreach note or a saved sign-in; answers; sign-ins; confirmations,
-- rejections, interviews, offers and anything needing action in the mail.
-- A hash collision (one in about 10^13 at this size) could hide one posting
-- from one person for at most 45 days.
-- ============================================================================

set lock_timeout = '5s';

create or replace function public.url_fingerprint(u text)
returns bigint
language sql
immutable
parallel safe
set search_path = public
as $$ select hashtextextended(coalesce(u, ''), 0) $$;

create table if not exists public.posting_seen (
  user_id uuid not null default public.app_uid(),
  url_hash bigint not null,
  why text not null check (why in ('far', 'scored')),
  seen_on date not null default current_date,
  primary key (user_id, url_hash)
);

create index if not exists idx_posting_seen_age on public.posting_seen (seen_on);

alter table public.posting_seen enable row level security;
drop policy if exists own_rows on public.posting_seen;
create policy own_rows on public.posting_seen for all to authenticated
  using (user_id = (select public.app_uid()) and (select public.is_active_member()))
  with check (user_id = (select public.app_uid()) and (select public.is_active_member()));
revoke all on public.posting_seen from anon;
-- Said here rather than left to the platform's defaults; the policy above
-- decides which rows each person reaches.
grant select, insert, update, delete on public.posting_seen to authenticated;
grant all on public.posting_seen to service_role;

-- A posting already set aside for this person is not saved again.
create or replace function public.jobs_skip_seen()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.applied_at is null
     and coalesce(new.status, 'new') in ('new', 'queued')
     and exists (
       select 1 from public.posting_seen s
       where s.user_id = new.user_id
         and s.url_hash = public.url_fingerprint(new.url)
         and s.seen_on >= current_date - 45)
  then
    return null;
  end if;
  return new;
end;
$$;
revoke all on function public.jobs_skip_seen() from public, anon, authenticated;

drop trigger if exists trg_jobs_skip_seen on public.jobs;
create trigger trg_jobs_skip_seen before insert on public.jobs
  for each row execute function public.jobs_skip_seen();

-- What a person searches for changed: what was set aside for them may not be any more.
create or replace function public.search_changed_forget_seen()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.titles is distinct from old.titles
     or new.exclude_titles is distinct from old.exclude_titles
     or new.radius_miles is distinct from old.radius_miles
     or new.locations is distinct from old.locations
     or new.remote_ok is distinct from old.remote_ok
     or new.include_remote is distinct from old.include_remote
     or new.same_state_only is distinct from old.same_state_only
     or new.same_country_only is distinct from old.same_country_only
  then
    delete from public.posting_seen where user_id = new.user_id;
  end if;
  return new;
end;
$$;
revoke all on function public.search_changed_forget_seen() from public, anon, authenticated;

drop trigger if exists trg_search_changed_forget_seen on public.search_config;
create trigger trg_search_changed_forget_seen after update on public.search_config
  for each row execute function public.search_changed_forget_seen();

-- Which kind of lean step a posting is eligible for, if any.
create or replace function public.compact_kind(j public.jobs)
returns text
language sql
stable
set search_path = public
as $$
  select case
    when j.status = 'skipped'
         and j.applied_at is null and j.confirmed_at is null
         and coalesce(j.attempts, 0) = 0 and j.help_reason is null
         and j.call_at is null and j.call_state is null
         and public.retention_unreferenced(j.id)
    then case
      when coalesce(j.skip_reason, '') ~* '^(\d+ mi away \(limit|beyond the \d+ mi radius|[a-z]{2} is far beyond|outside the us\y|outside the united states|outside [a-z]{2}:|remote, (but only for )?residents of other states|excluded title:)'
        then 'far'
      when coalesce(j.skip_reason, '') ~* '^score below' and j.found_at < now() - interval '21 days'
        then 'scored'
    end
    when j.status in ('applied', 'rejected')
         and j.applied_at < now() - interval '30 days'
         and length(coalesce(j.description, '')) > 600
    then 'applied'
  end
$$;
revoke all on function public.compact_kind(public.jobs) from public, anon, authenticated;

create or replace function public.compact_postings(step text, max_rows integer default 2000)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  lim integer := greatest(1, least(coalesce(max_rows, 2000), 10000));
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
    return jsonb_build_object(
      'far', (select count(*) from public.jobs j where public.compact_kind(j) = 'far'),
      'scored', (select count(*) from public.jobs j where public.compact_kind(j) = 'scored'),
      'applied', (select count(*) from public.jobs j where public.compact_kind(j) = 'applied'),
      'far_bytes', (select coalesce(sum(pg_column_size(j.*)), 0) from public.jobs j where public.compact_kind(j) in ('far', 'scored')),
      'applied_bytes', (select coalesce(sum(pg_column_size(j.description)), 0) from public.jobs j where public.compact_kind(j) = 'applied'),
      'mail', (select count(*) from public.emails e where e.category = 'other' and e.job_id is null and e.body is not null and e.received_at < now() - interval '30 days'),
      'mail_bytes', (select coalesce(sum(pg_column_size(e.body)), 0) from public.emails e where e.category = 'other' and e.job_id is null and e.body is not null and e.received_at < now() - interval '30 days'),
      'remembered', (select count(*) from public.posting_seen),
      'expired', (select count(*) from public.posting_seen where seen_on < current_date - 45));
  elsif step = 'apply' then
    with pick as (
      select j.id, j.user_id, j.url, public.compact_kind(j) as kind
      from public.jobs j
      where public.compact_kind(j) in ('far', 'scored')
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

    with pick as (
      select j.id from public.jobs j where public.compact_kind(j) = 'applied' limit lim
    )
    update public.jobs j set description = left(j.description, 600)
    from pick where j.id = pick.id;
    get diagnostics applied_n = row_count;

    with pick as (
      select e.id from public.emails e
      where e.category = 'other' and e.job_id is null and e.body is not null
        and e.received_at < now() - interval '30 days'
      limit lim
    )
    update public.emails e set body = null from pick where e.id = pick.id;
    get diagnostics mail_n = row_count;

    delete from public.posting_seen where seen_on < current_date - 45;
    get diagnostics expired_n = row_count;

    return jsonb_build_object('far', far_n, 'scored', scored_n, 'applied', applied_n, 'mail', mail_n, 'expired', expired_n);
  else
    raise exception 'step is report or apply';
  end if;
end;
$$;
revoke all on function public.compact_postings(text, integer) from public, anon;
grant execute on function public.compact_postings(text, integer) to authenticated;
