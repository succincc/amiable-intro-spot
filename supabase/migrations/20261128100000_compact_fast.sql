-- ============================================================================
-- Lean storage, made to fit the free database's time limit, and remembered
-- postings forgotten whenever what they were judged on changes.
--
-- 1. compact_postings('report') read every posting five times and rebuilt
--    each whole row (description included) to judge it: about 10 s on the
--    live database for 10,333 postings, past the 8 s a request may take, so
--    it answered 500 (storage.yml, 28 Nov 20:42 UTC). Now each posting is
--    judged once, from its own columns, without opening its text; whether
--    anything refers to it is asked only of the postings that would go.
-- 2. Removing a posting sets job_id to null in emails, site_accounts and
--    assessments; none had an index on job_id, so each removal read those
--    tables whole. Indexed (partial: only rows that name a posting).
-- 3. Cutting an old application's posting text touched updated_at, which the
--    scorecard reads as "worked on this week". The cut no longer touches it.
-- 4. A remembered posting is forgotten when what set it aside changes:
--    besides the search itself, the score lines (auto_apply_score,
--    review_score), the home address, and the qualifications a score is
--    made from. Only the memories that change could undo are cleared.
--
-- Structure only: no posting, email or answer changes on applying it.
-- ============================================================================

set lock_timeout = '5s';

create index if not exists idx_emails_job on public.emails (job_id) where job_id is not null;
create index if not exists idx_site_accounts_job on public.site_accounts (job_id) where job_id is not null;
create index if not exists idx_assessments_job on public.assessments (job_id) where job_id is not null;

-- The judgement, from columns only. text_bytes is octet_length(description),
-- which reads the stored size without opening the text. The far pattern is
-- the same as in 20261128080000. CASE runs in order, so the reference check (the same
-- three tables as retention_unreferenced) only runs for a posting that would otherwise go.
create or replace function public.compact_kind_of(
  status text, skip_reason text, found_at timestamptz, applied_at timestamptz,
  confirmed_at timestamptz, attempts integer, help_reason text,
  call_at timestamptz, call_state text, text_bytes integer, job uuid)
returns text
language sql
stable
-- No SET clause: a function with one is never inlined, and this one runs for
-- every posting. Every name in it is schema-qualified; it is not a definer.
as $$
  select case
    when status = 'skipped'
         and applied_at is null and confirmed_at is null
         and coalesce(attempts, 0) = 0 and help_reason is null
         and call_at is null and call_state is null
    then case
      when coalesce(skip_reason, '') ~* '^(\d+ mi away \(limit|beyond the \d+ mi radius|[a-z]{2} is far beyond|outside the us\y|outside the united states|outside [a-z]{2}:|remote, (but only for )?residents of other states|excluded title:)'
        then case when not exists (select 1 from public.emails e where e.job_id = job)
               and not exists (select 1 from public.outreach o where o.job_id = job)
               and not exists (select 1 from public.site_accounts sa where sa.job_id = job) then 'far' end
      when coalesce(skip_reason, '') ~* '^score below' and found_at < now() - interval '21 days'
        then case when not exists (select 1 from public.emails e where e.job_id = job)
               and not exists (select 1 from public.outreach o where o.job_id = job)
               and not exists (select 1 from public.site_accounts sa where sa.job_id = job) then 'scored' end
    end
    when status in ('applied', 'rejected')
         and applied_at < now() - interval '30 days'
         and coalesce(text_bytes, 0) > 600
    then 'applied'
  end
$$;
revoke all on function public.compact_kind_of(text, text, timestamptz, timestamptz, timestamptz, integer, text, timestamptz, text, integer, uuid) from public, anon, authenticated;

-- Kept under its old name for anything that asks with a whole row.
create or replace function public.compact_kind(j public.jobs)
returns text
language sql
stable
set search_path = public
as $$
  select public.compact_kind_of(j.status, j.skip_reason, j.found_at, j.applied_at, j.confirmed_at,
    j.attempts, j.help_reason, j.call_at, j.call_state, octet_length(j.description), j.id)
$$;
revoke all on function public.compact_kind(public.jobs) from public, anon, authenticated;

-- The cut of an application's text is not work on it: updated_at stays.
drop trigger if exists trg_touch_jobs on public.jobs;
create trigger trg_touch_jobs before update on public.jobs
  for each row
  when (coalesce(current_setting('app.lean_trim', true), '') <> 'on')
  execute function public.touch_updated();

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
      'remembered', (select count(*) from public.posting_seen),
      'expired', (select count(*) from public.posting_seen where seen_on < current_date - 45));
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

-- What set a posting aside changed: forget it, so the next reading judges it
-- again. Where and what one searches for undoes every memory; the score
-- lines undo only the score-based ones.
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
     or new.include_unknown_location is distinct from old.include_unknown_location
  then
    delete from public.posting_seen where user_id = new.user_id;
  elsif new.auto_apply_score is distinct from old.auto_apply_score
     or new.review_score is distinct from old.review_score
  then
    delete from public.posting_seen where user_id = new.user_id and why = 'scored';
  end if;
  return new;
end;
$$;
revoke all on function public.search_changed_forget_seen() from public, anon, authenticated;

-- The person moved, or what a score is made from changed.
create or replace function public.profile_changed_forget_seen()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.home_lat is distinct from old.home_lat
     or new.home_lon is distinct from old.home_lon
     or new.home_city is distinct from old.home_city
     or new.home_state is distinct from old.home_state
     or new.city is distinct from old.city
     or new.state is distinct from old.state
     or new.country is distinct from old.country
     or new.postal_code is distinct from old.postal_code
     or new.willing_to_relocate is distinct from old.willing_to_relocate
  then
    delete from public.posting_seen where user_id = new.user_id;
  elsif new.resume_text is distinct from old.resume_text
     or new.target_role is distinct from old.target_role
     or new.years_experience is distinct from old.years_experience
     or new.education_level is distinct from old.education_level
     or new.work_authorized is distinct from old.work_authorized
     or new.needs_sponsorship is distinct from old.needs_sponsorship
     or new.citizenship is distinct from old.citizenship
     or new.salary_min is distinct from old.salary_min
     or new.salary_expectation is distinct from old.salary_expectation
  then
    delete from public.posting_seen where user_id = new.user_id and why = 'scored';
  end if;
  return new;
end;
$$;
revoke all on function public.profile_changed_forget_seen() from public, anon, authenticated;

drop trigger if exists trg_profile_changed_forget_seen on public.profile;
create trigger trg_profile_changed_forget_seen after update on public.profile
  for each row execute function public.profile_changed_forget_seen();
