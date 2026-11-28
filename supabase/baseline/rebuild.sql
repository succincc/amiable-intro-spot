-- Rebuilt from supabase/baseline/schema.json by rebuild.mjs. Structure only.
set check_function_bodies = off;

create schema if not exists extensions;
do $$ begin create extension if not exists pg_cron with schema extensions; exception when others then raise notice 'extension pg_cron is not available here'; end $$;
create schema if not exists extensions;
do $$ begin create extension if not exists pg_net with schema extensions; exception when others then raise notice 'extension pg_net is not available here'; end $$;
create schema if not exists extensions;
do $$ begin create extension if not exists pg_stat_statements with schema extensions; exception when others then raise notice 'extension pg_stat_statements is not available here'; end $$;
create schema if not exists extensions;
create extension if not exists pg_trgm with schema extensions;
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;
create schema if not exists extensions;
do $$ begin create extension if not exists supabase_vault with schema extensions; exception when others then raise notice 'extension supabase_vault is not available here'; end $$;
create schema if not exists extensions;
create extension if not exists "uuid-ossp" with schema extensions;
create table public.agent (
  id integer not null,
  online boolean,
  last_seen timestamp with time zone,
  state text,
  current_job uuid,
  applied_today integer,
  version text,
  user_id uuid not null
);
create table public.answers (
  id uuid not null,
  q_key text not null,
  question text not null,
  answer text not null,
  field_type text,
  confirmed boolean,
  times_used integer,
  last_used timestamp with time zone,
  created_at timestamp with time zone,
  reusable boolean,
  generated boolean,
  options jsonb not null,
  user_id uuid not null
);
create table public.app_owner (
  user_id uuid not null
);
create table public.assessments (
  id uuid not null,
  user_id uuid not null,
  job_id uuid,
  message_id text not null,
  provider text,
  kind text not null,
  ai_stance text not null,
  link text,
  due_text text,
  due_at timestamp with time zone,
  status text not null,
  practice jsonb not null,
  ready jsonb not null,
  invited_at timestamp with time zone not null,
  reminded_at timestamp with time zone,
  completed_at timestamp with time zone,
  updated_at timestamp with time zone not null,
  delegation text not null
);
create table public.call_keys (
  id integer not null,
  voice_key text,
  voice_id text,
  phone_sid text,
  phone_token text,
  phone_number text,
  updated_at timestamp with time zone not null,
  agent_id text,
  phone_id text,
  user_id uuid not null
);
create table public.companies (
  id uuid not null,
  name text not null,
  ats text not null,
  token text not null,
  enabled boolean,
  last_pulled timestamp with time zone,
  job_count integer,
  created_at timestamp with time zone,
  pod text,
  site text,
  careers_url text,
  last_error text,
  user_id uuid not null
);
create table public.company_candidates (
  id uuid not null,
  name text not null,
  careers_url text not null,
  status text not null,
  ats text,
  token text,
  pod text,
  site text,
  resolved_url text,
  note text,
  checked_at timestamp with time zone,
  created_at timestamp with time zone,
  user_id uuid not null
);
create table public.email_sync (
  id integer not null,
  last_seen_at timestamp with time zone,
  last_run_at timestamp with time zone,
  last_status text,
  last_error text,
  seen_count integer,
  gmail_history_id text,
  source text,
  user_id uuid not null
);
create table public.emails (
  id uuid not null,
  message_id text not null,
  from_addr text,
  subject text,
  snippet text,
  body text,
  received_at timestamp with time zone,
  category text,
  job_id uuid,
  is_read boolean,
  created_at timestamp with time zone,
  thread_id text,
  to_addr text,
  direction text,
  confidence text,
  classify_why text,
  reply_draft text,
  reply_state text,
  replied_at timestamp with time zone,
  reply_error text,
  notified_at timestamp with time zone,
  moment text,
  user_id uuid not null,
  kind text
);
create table public.experience (
  id uuid not null,
  company text not null,
  title text not null,
  location text,
  start_date text,
  end_date text,
  details text,
  created_at timestamp with time zone not null,
  updated_at timestamp with time zone not null,
  user_id uuid not null
);
create table public.geo_cache (
  place text not null,
  lat double precision,
  lon double precision,
  found boolean,
  created_at timestamp with time zone
);
create table public.google_tokens (
  id integer not null,
  email text,
  refresh_token text,
  access_token text,
  expires_at timestamp with time zone,
  scope text,
  connected_at timestamp with time zone,
  last_sync_at timestamp with time zone,
  last_error text,
  user_id uuid not null
);
create table public.heartbeat (
  name text not null,
  at timestamp with time zone not null
);
create table public.jobs (
  id uuid not null,
  url text not null,
  apply_url text,
  title text not null,
  company text,
  location text,
  remote boolean,
  salary_text text,
  salary_min integer,
  salary_max integer,
  description text,
  source text,
  ats text,
  score integer,
  score_reason text,
  scored_at timestamp with time zone,
  tailored_resume text,
  tailored_at timestamp with time zone,
  status text not null,
  skip_reason text,
  help_reason text,
  applied_at timestamp with time zone,
  confirmed_at timestamp with time zone,
  confirm_state text,
  attempts integer,
  last_error text,
  posted_at timestamp with time zone,
  found_at timestamp with time zone,
  updated_at timestamp with time zone,
  lat double precision,
  lon double precision,
  distance_miles integer,
  phone text,
  call_state text,
  call_note text,
  call_at timestamp with time zone,
  call_ref text,
  user_id uuid not null,
  apply_mode text,
  ats_match integer,
  ats_gaps text[],
  submit_confidence text generated always as (
CASE
    WHEN ((confirm_state = 'confirmed'::text) OR (status = ANY (ARRAY['interview'::text, 'offer'::text, 'rejected'::text]))) THEN 'confirmed'::text
    WHEN (status = 'applied'::text) THEN 'probable'::text
    WHEN (help_reason = 'unconfirmed'::text) THEN 'unverified'::text
    ELSE NULL::text
END) stored
);
create table public.members (
  user_id uuid not null,
  email text not null,
  full_name text not null,
  status text not null,
  created_at timestamp with time zone not null,
  decided_at timestamp with time zone
);
create table public.outreach (
  id uuid not null,
  job_id uuid,
  company text not null,
  to_addr text,
  found_on text,
  subject text,
  body text,
  state text not null,
  reason text,
  created_at timestamp with time zone not null,
  sent_at timestamp with time zone,
  user_id uuid not null
);
create table public.profile (
  id integer not null,
  full_name text,
  preferred_name text,
  email text,
  phone text,
  address text,
  city text,
  state text,
  country text,
  postal_code text,
  linkedin_url text,
  github_url text,
  portfolio_url text,
  work_authorized text,
  needs_sponsorship text,
  veteran_status text,
  disability_status text,
  gender text,
  race_ethnicity text,
  over_18 text,
  can_background_check text,
  target_role text,
  years_experience text,
  education_level text,
  salary_expectation integer,
  salary_min integer,
  earliest_start text,
  willing_to_relocate text,
  resume_text text,
  resume_file_path text,
  resume_file_name text,
  resume_word_count integer,
  resume_error text,
  updated_at timestamp with time zone,
  home_city text,
  home_lat double precision,
  home_lon double precision,
  auto_reply boolean,
  autopilot boolean,
  home_state text,
  create_accounts boolean,
  follow_up boolean,
  daily_summary boolean,
  availability text,
  hispanic_latino text,
  citizenship text,
  date_of_birth text,
  availability_slots jsonb not null,
  interview_holds jsonb not null,
  notify_moments boolean not null,
  health_state text,
  health_notified_at timestamp with time zone,
  calls_enabled boolean not null,
  calls_min_score integer not null,
  calls_targets_only boolean not null,
  user_id uuid not null,
  tailor_resumes boolean not null
);
create table public.runs (
  id uuid not null,
  kind text not null,
  status text,
  found integer,
  processed integer,
  errors integer,
  detail jsonb,
  message text,
  started_at timestamp with time zone,
  ended_at timestamp with time zone,
  user_id uuid not null
);
create table public.search_config (
  id integer not null,
  titles text[],
  locations text[],
  remote_ok boolean,
  salary_floor integer,
  exclude_titles text[],
  exclude_companies text[],
  no_go_patterns text[],
  auto_apply_score integer,
  review_score integer,
  daily_cap integer,
  sources text[],
  updated_at timestamp with time zone,
  radius_miles integer,
  include_remote boolean,
  include_unknown_location boolean,
  same_state_only boolean,
  same_country_only boolean not null,
  user_id uuid not null
);
create table public.site_accounts (
  id uuid not null,
  host text not null,
  email text not null,
  password text not null,
  status text not null,
  note text,
  job_id uuid,
  created_at timestamp with time zone,
  last_used_at timestamp with time zone,
  user_id uuid not null,
  session_state jsonb,
  session_updated_at timestamp with time zone
);
create table public.user_keys (
  user_id uuid not null,
  gemini_key text,
  updated_at timestamp with time zone not null,
  groq_key text
);

CREATE OR REPLACE FUNCTION public.admin_overview()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  owner uuid := (select user_id from app_owner limit 1);
begin
  if not public.is_app_owner() then
    raise exception 'owner only';
  end if;
  return coalesce((
    select jsonb_agg(row_to_json(x) order by x.is_owner desc, x.created_at desc)
    from (
      select
        p.user_id,
        p.is_owner,
        coalesce(nullif(p.full_name, ''), pr.full_name, '') as full_name,
        coalesce(nullif(p.email, ''), u.email, '') as email,
        p.status,
        p.created_at,
        p.decided_at,
        u.last_sign_in_at,
        (pr.user_id is not null) as has_workspace,
        coalesce(pr.autopilot, false) as autopilot,
        (pr.resume_text is not null and length(pr.resume_text) > 200) as has_resume,
        (select coalesce(array_length(sc.titles, 1), 0) from search_config sc where sc.user_id = p.user_id) as titles,
        exists (select 1 from google_tokens g where g.user_id = p.user_id and g.refresh_token is not null) as mail_connected,
        (select es.last_run_at from email_sync es where es.user_id = p.user_id) as mail_last_read,
        exists (select 1 from user_keys k where k.user_id = p.user_id and k.gemini_key is not null) as own_key,
        (select count(*) from companies c where c.user_id = p.user_id and c.enabled is not false) as employers,
        (select count(*) from jobs j where j.user_id = p.user_id) as jobs,
        (select count(*) from jobs j where j.user_id = p.user_id and j.status = 'queued') as queued,
        (select count(*) from jobs j where j.user_id = p.user_id and j.status = 'needs_help') as needs_help,
        (select count(*) from jobs j where j.user_id = p.user_id and j.applied_at is not null) as applied,
        (select count(*) from jobs j where j.user_id = p.user_id and j.applied_at >= now() - interval '24 hours') as applied_24h,
        (select count(*) from jobs j where j.user_id = p.user_id and j.status in ('interview', 'offer')) as interviews,
        (select max(j.applied_at) from jobs j where j.user_id = p.user_id) as last_applied_at,
        (select count(*) from answers a where a.user_id = p.user_id and a.confirmed is not true) as questions_waiting
      from (
        select m.user_id, false as is_owner, m.full_name, m.email, m.status, m.created_at, m.decided_at from members m where m.user_id <> owner
        union all
        select owner, true, '', '', 'approved', (select created_at from auth.users where id = owner), null
      ) p
      left join auth.users u on u.id = p.user_id
      left join profile pr on pr.user_id = p.user_id
    ) x
  ), '[]'::jsonb);
end $function$;

CREATE OR REPLACE FUNCTION public.admin_reset_workspace(p_user uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT public.is_app_owner() THEN
    RAISE EXCEPTION 'owner only';
  END IF;
  IF p_user IS NULL
     OR EXISTS (SELECT 1 FROM public.app_owner WHERE user_id = p_user)
     OR NOT EXISTS (SELECT 1 FROM public.members WHERE user_id = p_user) THEN
    RAISE EXCEPTION 'not a person on the list';
  END IF;

  DELETE FROM public.outreach WHERE user_id = p_user;
  DELETE FROM public.emails WHERE user_id = p_user;
  DELETE FROM public.site_accounts WHERE user_id = p_user;
  DELETE FROM public.answers WHERE user_id = p_user;
  DELETE FROM public.experience WHERE user_id = p_user;
  DELETE FROM public.runs WHERE user_id = p_user;
  DELETE FROM public.jobs WHERE user_id = p_user;
  DELETE FROM public.company_candidates WHERE user_id = p_user;
  DELETE FROM public.companies WHERE user_id = p_user;
  DELETE FROM public.agent WHERE user_id = p_user;
  DELETE FROM public.email_sync WHERE user_id = p_user;
  DELETE FROM public.google_tokens WHERE user_id = p_user;
  DELETE FROM public.call_keys WHERE user_id = p_user;
  DELETE FROM public.search_config WHERE user_id = p_user;
  DELETE FROM public.profile WHERE user_id = p_user;
  DELETE FROM public.user_keys WHERE user_id = p_user;

  PERFORM public.make_workspace(p_user);
  RETURN 'emptied';
END $function$;

CREATE OR REPLACE FUNCTION public.app_uid_or_owner()
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce(public.app_uid(), (select user_id from app_owner limit 1))
$function$;

CREATE OR REPLACE FUNCTION public.app_uid()
 RETURNS uuid
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  me uuid := auth.uid();
  named text;
begin
  if me is null then
    return null;
  end if;
  begin
    named := nullif(current_setting('request.headers', true), '')::json ->> 'x-act-as';
  exception when others then
    named := null;
  end;
  if named is not null
     and named ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     and exists (select 1 from app_owner where user_id = me) then
    return named::uuid;
  end if;
  return me;
end $function$;

CREATE OR REPLACE FUNCTION public.applications_today()
 RETURNS integer
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  select count(*)::int from jobs where user_id = public.app_uid() and applied_at >= date_trunc('day', now());
$function$;

CREATE OR REPLACE FUNCTION public.catalogue_sync(p_user uuid DEFAULT NULL::uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  owner uuid := (select user_id from app_owner limit 1);
  n integer;
begin
  insert into companies (user_id, name, ats, token, enabled, pod, site, careers_url)
  select w.user_id, c.name, c.ats, c.token, true, c.pod, c.site, c.careers_url
  from companies c
  join profile w on w.user_id <> owner and (p_user is null or w.user_id = p_user)
  where c.user_id = owner and c.enabled is not false
  on conflict do nothing;
  get diagnostics n = row_count;
  return n;
end $function$;

CREATE OR REPLACE FUNCTION public.claim_next_job()
 RETURNS TABLE(id uuid, url text, apply_url text, title text, company text, ats text, score integer, tailored_resume text, description text)
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare
  me uuid := public.app_uid();
  cap int;
  done int;
begin
  if me is null then
    return;
  end if;
  select daily_cap into cap from public.search_config where search_config.user_id = me;
  select count(*) into done from public.jobs where jobs.user_id = me and applied_at::date = current_date;
  if done >= cap then
    return;
  end if;
  return query
  with picked as (
    select j.id from public.jobs j
    where j.user_id = me and j.status = 'queued' and j.attempts < 3
    order by j.score desc nulls last, j.found_at asc
    limit 1
    for update skip locked
  )
  update public.jobs j
     set status = 'applying', attempts = j.attempts + 1, updated_at = now()
     from picked
   where j.id = picked.id
  returning j.id, j.url, j.apply_url, j.title, j.company, j.ats, j.score, j.tailored_resume, j.description;
end $function$;

CREATE OR REPLACE FUNCTION public.ensure_workspace()
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;
  if not public.is_active_member() then
    return 'not approved';
  end if;
  perform public.make_workspace(auth.uid());
  return 'ready';
end $function$;

CREATE OR REPLACE FUNCTION public.find_answer(q text)
 RETURNS TABLE(answer text, confirmed boolean, similarity real)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'extensions'
AS $function$
        select a.answer, a.confirmed, extensions.similarity(a.q_key, lower(trim(q))) as sim
        from public.answers a
        where a.user_id = public.app_uid()
          and (a.q_key = lower(trim(q)) or extensions.similarity(a.q_key, lower(trim(q))) > 0.75)
        order by (a.q_key = lower(trim(q))) desc, sim desc
        limit 1;
      $function$;

CREATE OR REPLACE FUNCTION public.is_active_member()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select exists (select 1 from app_owner where user_id = auth.uid())
       or exists (select 1 from members where user_id = auth.uid() and status = 'approved')
$function$;

CREATE OR REPLACE FUNCTION public.is_app_owner()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT EXISTS (SELECT 1 FROM public.app_owner WHERE user_id = auth.uid())
$function$;

CREATE OR REPLACE FUNCTION public.make_workspace(p_user uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  owner uuid := (select user_id from app_owner limit 1);
  nm text;
  em text;
begin
  select full_name, email into nm, em from members where user_id = p_user;
  insert into profile (id, user_id, full_name, email) values (1, p_user, nm, em) on conflict (user_id) do nothing;
  insert into search_config (id, user_id) values (1, p_user) on conflict (user_id) do nothing;
  insert into email_sync (id, user_id) values (1, p_user) on conflict (user_id) do nothing;
  insert into agent (id, user_id) values (1, p_user) on conflict (user_id) do nothing;
  -- Every time a person comes in, not only the first: whatever the shared
  -- list has gained since is theirs too.
  if p_user <> owner then
    perform public.catalogue_sync(p_user);
  end if;
end $function$;

CREATE OR REPLACE FUNCTION public.request_access(p_full_name text DEFAULT ''::text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  st text;
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;
  if public.is_app_owner() then
    return 'owner';
  end if;
  insert into members (user_id, email, full_name)
  values (
    auth.uid(),
    coalesce((select email from auth.users where id = auth.uid()), ''),
    left(coalesce(nullif(trim(p_full_name), ''), (select raw_user_meta_data ->> 'full_name' from auth.users where id = auth.uid()), ''), 120)
  )
  on conflict (user_id) do nothing;
  select status into st from members where user_id = auth.uid();
  return st;
end $function$;

CREATE OR REPLACE FUNCTION public.retention_apply(step text, max_rows integer DEFAULT 2000)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION public.retention_eligible(j jobs, step text)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  select j.status in ('new', 'skipped')
     and j.applied_at is null
     and j.confirmed_at is null
     and coalesce(j.attempts, 0) = 0
     and j.help_reason is null
     and j.call_at is null
     and j.call_state is null
     and j.found_at < now() - case when step = 'delete' then interval '180 days' else interval '45 days' end
     and coalesce(j.posted_at, j.found_at) < now() - case when step = 'delete' then interval '180 days' else interval '45 days' end
$function$;

CREATE OR REPLACE FUNCTION public.retention_unreferenced(job uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  select not exists (select 1 from public.emails where job_id = job)
     and not exists (select 1 from public.outreach where job_id = job)
     and not exists (select 1 from public.site_accounts where job_id = job)
$function$;

CREATE OR REPLACE FUNCTION public.route_scored_job()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare
  cfg record;
begin
  if new.score is null or new.score is not distinct from old.score then
    return new;
  end if;
  -- The thresholds of whoever the posting belongs to.
  select * into cfg from public.search_config where user_id = new.user_id;
  if not found then
    return new;
  end if;
  if new.score >= cfg.auto_apply_score then
    new.status := 'queued';
  elsif new.score >= cfg.review_score then
    new.status := 'review';
  else
    new.status := 'skipped';
    new.skip_reason := coalesce(new.skip_reason, 'score below review threshold');
  end if;
  new.updated_at := now();
  return new;
end $function$;

CREATE OR REPLACE FUNCTION public.schema_export()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  out jsonb;
begin
  if not public.is_app_owner() then
    raise exception 'owner only';
  end if;
  select jsonb_build_object(
    'extensions', (select coalesce(jsonb_agg(extname order by extname), '[]') from pg_extension),
    'enums', (
      select coalesce(jsonb_object_agg(t.typname, (select jsonb_agg(e.enumlabel order by e.enumsortorder) from pg_enum e where e.enumtypid = t.oid)), '{}')
      from pg_type t where t.typnamespace = 'public'::regnamespace and t.typtype = 'e'),
    'sequences', (
      select coalesce(jsonb_agg(c.relname order by c.relname), '[]')
      from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'S'
        and not exists (select 1 from pg_depend d where d.objid = c.oid and d.deptype in ('a', 'i'))),
    'tables', (
      select coalesce(jsonb_object_agg(c.relname, jsonb_build_object(
        'rls', c.relrowsecurity,
        'force_rls', c.relforcerowsecurity,
        'columns', (
          select jsonb_agg(jsonb_build_object(
            'name', a.attname,
            'type', format_type(a.atttypid, a.atttypmod),
            'not_null', a.attnotnull,
            'default', pg_get_expr(ad.adbin, ad.adrelid),
            'identity', nullif(a.attidentity, ''),
            'generated', nullif(a.attgenerated, '')) order by a.attnum)
          from pg_attribute a
          left join pg_attrdef ad on ad.adrelid = a.attrelid and ad.adnum = a.attnum
          where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped),
        'constraints', (
          select coalesce(jsonb_agg(jsonb_build_object('name', k.conname, 'type', k.contype, 'def', pg_get_constraintdef(k.oid)) order by k.contype, k.conname), '[]')
          from pg_constraint k where k.conrelid = c.oid),
        'indexes', (
          select coalesce(jsonb_agg(pg_get_indexdef(i.indexrelid) order by 1), '[]')
          from pg_index i
          where i.indrelid = c.oid
            and not exists (select 1 from pg_constraint k where k.conindid = i.indexrelid and k.conrelid = c.oid)),
        'triggers', (
          select coalesce(jsonb_agg(pg_get_triggerdef(t.oid) order by t.tgname), '[]')
          from pg_trigger t where t.tgrelid = c.oid and not t.tgisinternal),
        'policies', (
          select coalesce(jsonb_agg(jsonb_build_object(
            'name', p.polname,
            'cmd', p.polcmd,
            'permissive', p.polpermissive,
            'roles', (select coalesce(jsonb_agg(case when r = 0 then 'public' else r::regrole::text end), '[]') from unnest(p.polroles) r),
            'using', pg_get_expr(p.polqual, p.polrelid),
            'check', pg_get_expr(p.polwithcheck, p.polrelid)) order by p.polname), '[]')
          from pg_policy p where p.polrelid = c.oid),
        'grants', (
          select coalesce(jsonb_agg(g.grantee || ':' || g.privilege_type order by g.grantee, g.privilege_type), '[]')
          from information_schema.role_table_grants g
          where g.table_schema = 'public' and g.table_name = c.relname
            and g.grantee in ('anon', 'authenticated', 'service_role'))
      )), '{}')
      from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')),
    'views', (
      select coalesce(jsonb_object_agg(c.relname, jsonb_build_object(
        'def', pg_get_viewdef(c.oid),
        'options', c.reloptions,
        'grants', (
          select coalesce(jsonb_agg(g.grantee || ':' || g.privilege_type order by g.grantee, g.privilege_type), '[]')
          from information_schema.role_table_grants g
          where g.table_schema = 'public' and g.table_name = c.relname
            and g.grantee in ('anon', 'authenticated', 'service_role')))), '{}')
      from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'v'),
    'functions', (
      select coalesce(jsonb_object_agg(p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')', jsonb_build_object(
        'def', pg_get_functiondef(p.oid),
        'execute', (
          select coalesce(jsonb_agg(r.rolname order by r.rolname), '[]')
          from pg_roles r
          where r.rolname in ('anon', 'authenticated', 'service_role', 'public')
            and has_function_privilege(r.oid, p.oid, 'execute')))), '{}')
      from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind in ('f', 'p')
        -- an extension's own functions come back with the extension
        and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')),
    'publication', (
      select coalesce(jsonb_agg(pt.tablename order by pt.tablename), '[]')
      from pg_publication_tables pt where pt.pubname = 'supabase_realtime' and pt.schemaname = 'public'),
    'storage_buckets', (
      select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'public', b.public) order by b.id), '[]')
      from storage.buckets b),
    'storage_policies', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'name', p.polname, 'cmd', p.polcmd, 'permissive', p.polpermissive,
        'roles', (select coalesce(jsonb_agg(case when r = 0 then 'public' else r::regrole::text end), '[]') from unnest(p.polroles) r),
        'using', pg_get_expr(p.polqual, p.polrelid),
        'check', pg_get_expr(p.polwithcheck, p.polrelid)) order by p.polname), '[]')
      from pg_policy p where p.polrelid = 'storage.objects'::regclass)
  ) into out;
  return out;
end;
$function$;

CREATE OR REPLACE FUNCTION public.schema_report()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not public.is_app_owner() then
    raise exception 'owner only';
  end if;
  return jsonb_build_object(
    'tables', (select jsonb_object_agg(c.relname, jsonb_build_object(
        'rls', c.relrowsecurity,
        'rows', (select n_live_tup from pg_stat_user_tables s where s.relid = c.oid),
        'no_user', case when exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'user_id' and not a.attisdropped) then 0 else -1 end,
        'columns', (select jsonb_agg(a.attname || ' ' || format_type(a.atttypid, a.atttypmod) || case when a.attnotnull then ' not null' else '' end order by a.attnum)
                    from pg_attribute a where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped)))
      from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'),
    'indexes', (select jsonb_agg(pg_get_indexdef(i.indexrelid) || case when i.indisprimary then ' -- primary' else '' end)
      from pg_index i join pg_class c on c.oid = i.indrelid
      where c.relnamespace = 'public'::regnamespace and (i.indisunique or i.indisprimary)),
    'constraints', (select jsonb_agg(conrelid::regclass::text || ': ' || conname || ' ' || pg_get_constraintdef(oid))
      from pg_constraint where connamespace = 'public'::regnamespace and contype in ('c', 'f')),
    'policies', (select jsonb_agg(tablename || ': ' || policyname || ' ' || cmd || ' to ' || array_to_string(roles, ',') || ' using ' || coalesce(qual, '-') || ' check ' || coalesce(with_check, '-'))
      from pg_policies where schemaname in ('public', 'storage')),
    'views', (select jsonb_object_agg(c.relname, jsonb_build_object('options', c.reloptions, 'def', left(pg_get_viewdef(c.oid), 1500)))
      from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'v'),
    'functions', (select jsonb_object_agg(p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')',
        jsonb_build_object('definer', p.prosecdef, 'def', left(pg_get_functiondef(p.oid), 2500)))
      from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f'),
    'triggers', (select jsonb_agg(event_object_table || ': ' || trigger_name || ' ' || action_timing || ' ' || event_manipulation || ' -> ' || action_statement)
      from information_schema.triggers where trigger_schema = 'public'),
    'buckets', (select jsonb_agg(jsonb_build_object('id', id, 'public', public)) from storage.buckets),
    'realtime', (select jsonb_agg(tablename) from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public')
  );
end $function$;

CREATE OR REPLACE FUNCTION public.storage_report()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION public.sync_job_from_email()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
declare
  was_job uuid;
  was_cat text;
begin
  if tg_op = 'UPDATE' and old.job_id is not null and old.direction = 'in'
     and old.category in ('interview', 'offer')
     and (new.category is distinct from old.category or new.job_id is distinct from old.job_id) then
    was_job := old.job_id;
    was_cat := old.category;
    update jobs j
       set status = case
             when was_cat = 'offer' and exists (
               select 1 from emails e where e.job_id = was_job and e.direction = 'in' and e.category = 'interview' and e.id <> new.id
             ) then 'interview'
             when exists (
               select 1 from emails e where e.job_id = was_job and e.direction = 'in' and e.category = 'rejection' and e.id <> new.id
             ) then 'rejected'
             else 'applied'
           end
     where j.id = was_job and j.status = was_cat
       and not exists (
         select 1 from emails e where e.job_id = was_job and e.direction = 'in' and e.category = was_cat and e.id <> new.id
       );
  end if;

  if tg_op = 'UPDATE' and old.job_id is not null and new.job_id is distinct from old.job_id
     and old.direction = 'in' and (old.category = 'confirmation' or old.kind = 'acknowledgement') then
    update jobs j
       set confirm_state = 'pending', confirmed_at = null
     where j.id = old.job_id and j.confirm_state = 'confirmed'
       and not exists (
         select 1 from emails e where e.job_id = old.job_id and e.direction = 'in' and e.id <> new.id
            and (e.category = 'confirmation' or e.kind = 'acknowledgement')
       );
  end if;

  if new.job_id is null or new.direction <> 'in' then
    return new;
  end if;
  if new.category = 'offer' then
    update jobs set status = 'offer' where id = new.job_id and user_id = new.user_id;
  elsif new.category = 'interview' then
    update jobs set status = 'interview' where id = new.job_id and user_id = new.user_id and status <> 'offer';
  elsif new.category = 'rejection' then
    update jobs set status = 'rejected' where id = new.job_id and user_id = new.user_id and status not in ('offer', 'interview');
  elsif new.category = 'confirmation' or new.kind = 'acknowledgement' then
    update jobs
       set status = 'applied', help_reason = null,
           applied_at = coalesce(applied_at, new.received_at, now()), last_error = null
     where id = new.job_id and user_id = new.user_id and status = 'needs_help' and help_reason = 'unconfirmed';
    update jobs
       set confirm_state = 'confirmed', confirmed_at = coalesce(confirmed_at, new.received_at, now())
     where id = new.job_id and user_id = new.user_id;
  end if;
  return new;
end $function$;

CREATE OR REPLACE FUNCTION public.touch_profile()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
begin new.updated_at = now(); return new; end;
$function$;

CREATE OR REPLACE FUNCTION public.touch_updated_at()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
begin new.updated_at = now(); return new; end; $function$;

CREATE OR REPLACE FUNCTION public.touch_updated()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
begin new.updated_at := now(); return new; end $function$;

CREATE OR REPLACE FUNCTION public.workspaces_ready()
 RETURNS boolean
 LANGUAGE sql
 STABLE
AS $function$ select true $function$;

alter table public.agent alter column id set default 1;
alter table public.agent alter column online set default false;
alter table public.agent alter column state set default 'idle'::text;
alter table public.agent alter column applied_today set default 0;
alter table public.agent alter column user_id set default app_uid_or_owner();
alter table public.answers alter column id set default gen_random_uuid();
alter table public.answers alter column field_type set default 'text'::text;
alter table public.answers alter column confirmed set default false;
alter table public.answers alter column times_used set default 0;
alter table public.answers alter column created_at set default now();
alter table public.answers alter column reusable set default true;
alter table public.answers alter column generated set default false;
alter table public.answers alter column options set default '[]'::jsonb;
alter table public.answers alter column user_id set default app_uid_or_owner();
alter table public.assessments alter column id set default gen_random_uuid();
alter table public.assessments alter column user_id set default app_uid();
alter table public.assessments alter column kind set default 'unknown'::text;
alter table public.assessments alter column ai_stance set default 'not stated'::text;
alter table public.assessments alter column status set default 'invited'::text;
alter table public.assessments alter column practice set default '[]'::jsonb;
alter table public.assessments alter column ready set default '[]'::jsonb;
alter table public.assessments alter column invited_at set default now();
alter table public.assessments alter column updated_at set default now();
alter table public.assessments alter column delegation set default 'not stated'::text;
alter table public.call_keys alter column id set default 1;
alter table public.call_keys alter column updated_at set default now();
alter table public.call_keys alter column user_id set default app_uid_or_owner();
alter table public.companies alter column id set default gen_random_uuid();
alter table public.companies alter column enabled set default true;
alter table public.companies alter column job_count set default 0;
alter table public.companies alter column created_at set default now();
alter table public.companies alter column user_id set default app_uid_or_owner();
alter table public.company_candidates alter column id set default gen_random_uuid();
alter table public.company_candidates alter column status set default 'pending'::text;
alter table public.company_candidates alter column created_at set default now();
alter table public.company_candidates alter column user_id set default app_uid_or_owner();
alter table public.email_sync alter column id set default 1;
alter table public.email_sync alter column seen_count set default 0;
alter table public.email_sync alter column source set default 'bridge'::text;
alter table public.email_sync alter column user_id set default app_uid_or_owner();
alter table public.emails alter column id set default gen_random_uuid();
alter table public.emails alter column is_read set default false;
alter table public.emails alter column created_at set default now();
alter table public.emails alter column direction set default 'in'::text;
alter table public.emails alter column confidence set default 'high'::text;
alter table public.emails alter column reply_state set default 'none'::text;
alter table public.emails alter column user_id set default app_uid_or_owner();
alter table public.experience alter column id set default gen_random_uuid();
alter table public.experience alter column created_at set default now();
alter table public.experience alter column updated_at set default now();
alter table public.experience alter column user_id set default app_uid_or_owner();
alter table public.geo_cache alter column found set default false;
alter table public.geo_cache alter column created_at set default now();
alter table public.google_tokens alter column id set default 1;
alter table public.google_tokens alter column connected_at set default now();
alter table public.google_tokens alter column user_id set default app_uid_or_owner();
alter table public.heartbeat alter column at set default '1970-01-01 00:00:00+00'::timestamp with time zone;
alter table public.jobs alter column id set default gen_random_uuid();
alter table public.jobs alter column remote set default false;
alter table public.jobs alter column status set default 'new'::text;
alter table public.jobs alter column attempts set default 0;
alter table public.jobs alter column found_at set default now();
alter table public.jobs alter column updated_at set default now();
alter table public.jobs alter column user_id set default app_uid_or_owner();
alter table public.members alter column full_name set default ''::text;
alter table public.members alter column status set default 'pending'::text;
alter table public.members alter column created_at set default now();
alter table public.outreach alter column id set default gen_random_uuid();
alter table public.outreach alter column state set default 'dry'::text;
alter table public.outreach alter column created_at set default now();
alter table public.outreach alter column user_id set default app_uid_or_owner();
alter table public.profile alter column id set default 1;
alter table public.profile alter column country set default 'United States'::text;
alter table public.profile alter column work_authorized set default 'Yes'::text;
alter table public.profile alter column needs_sponsorship set default 'No'::text;
alter table public.profile alter column veteran_status set default 'I am not a protected veteran'::text;
alter table public.profile alter column disability_status set default 'I do not wish to answer'::text;
alter table public.profile alter column gender set default 'Decline to self-identify'::text;
alter table public.profile alter column race_ethnicity set default 'Decline to self-identify'::text;
alter table public.profile alter column over_18 set default 'Yes'::text;
alter table public.profile alter column can_background_check set default 'Yes'::text;
alter table public.profile alter column earliest_start set default 'Immediately'::text;
alter table public.profile alter column willing_to_relocate set default 'No'::text;
alter table public.profile alter column updated_at set default now();
alter table public.profile alter column auto_reply set default false;
alter table public.profile alter column autopilot set default false;
alter table public.profile alter column create_accounts set default false;
alter table public.profile alter column follow_up set default false;
alter table public.profile alter column daily_summary set default false;
alter table public.profile alter column availability_slots set default '[]'::jsonb;
alter table public.profile alter column interview_holds set default '[]'::jsonb;
alter table public.profile alter column notify_moments set default true;
alter table public.profile alter column calls_enabled set default false;
alter table public.profile alter column calls_min_score set default 7;
alter table public.profile alter column calls_targets_only set default false;
alter table public.profile alter column user_id set default app_uid_or_owner();
alter table public.profile alter column tailor_resumes set default true;
alter table public.runs alter column id set default gen_random_uuid();
alter table public.runs alter column status set default 'running'::text;
alter table public.runs alter column found set default 0;
alter table public.runs alter column processed set default 0;
alter table public.runs alter column errors set default 0;
alter table public.runs alter column detail set default '{}'::jsonb;
alter table public.runs alter column started_at set default now();
alter table public.runs alter column user_id set default app_uid_or_owner();
alter table public.search_config alter column id set default 1;
alter table public.search_config alter column titles set default '{}'::text[];
alter table public.search_config alter column locations set default '{Remote}'::text[];
alter table public.search_config alter column remote_ok set default true;
alter table public.search_config alter column salary_floor set default 0;
alter table public.search_config alter column exclude_titles set default '{intern,internship,director,"vice president",vp,chief,"senior director",principal}'::text[];
alter table public.search_config alter column exclude_companies set default '{}'::text[];
alter table public.search_config alter column no_go_patterns set default '{"commission only",commission-only,"100% commission","unlimited earning potential","door to door",door-to-door,"1099 only","multi-level marketing",pyramid,"be your own boss","purchase your own leads"}'::text[];
alter table public.search_config alter column auto_apply_score set default 5;
alter table public.search_config alter column review_score set default 3;
alter table public.search_config alter column daily_cap set default 50;
alter table public.search_config alter column sources set default ARRAY['greenhouse'::text, 'lever'::text, 'ashby'::text, 'workday'::text, 'smartrecruiters'::text, 'workable'::text, 'remotive'::text, 'remoteok'::text, 'usajobs'::text];
alter table public.search_config alter column updated_at set default now();
alter table public.search_config alter column radius_miles set default 40;
alter table public.search_config alter column include_remote set default true;
alter table public.search_config alter column include_unknown_location set default false;
alter table public.search_config alter column same_state_only set default false;
alter table public.search_config alter column same_country_only set default true;
alter table public.search_config alter column user_id set default app_uid_or_owner();
alter table public.site_accounts alter column id set default gen_random_uuid();
alter table public.site_accounts alter column status set default 'active'::text;
alter table public.site_accounts alter column created_at set default now();
alter table public.site_accounts alter column user_id set default app_uid_or_owner();
alter table public.user_keys alter column user_id set default app_uid_or_owner();
alter table public.user_keys alter column updated_at set default now();
alter table public.agent add constraint agent_id_check CHECK ((id = 1));
alter table public.agent add constraint agent_pkey PRIMARY KEY (user_id);
alter table public.answers add constraint answers_pkey PRIMARY KEY (id);
alter table public.app_owner add constraint app_owner_pkey PRIMARY KEY (user_id);
alter table public.assessments add constraint assessments_delegation_check CHECK ((delegation = ANY (ARRAY['permitted'::text, 'prohibited'::text, 'not stated'::text])));
alter table public.assessments add constraint assessments_status_check CHECK ((status = ANY (ARRAY['invited'::text, 'reminded'::text, 'completed'::text, 'expired'::text])));
alter table public.assessments add constraint assessments_pkey PRIMARY KEY (id);
alter table public.assessments add constraint assessments_user_id_message_id_key UNIQUE (user_id, message_id);
alter table public.call_keys add constraint call_keys_pkey PRIMARY KEY (user_id);
alter table public.companies add constraint companies_ats_check CHECK ((ats = ANY (ARRAY['greenhouse'::text, 'lever'::text, 'ashby'::text, 'workable'::text, 'smartrecruiters'::text, 'workday'::text])));
alter table public.companies add constraint companies_pkey PRIMARY KEY (id);
alter table public.company_candidates add constraint company_candidates_pkey PRIMARY KEY (id);
alter table public.email_sync add constraint email_sync_single_row CHECK ((id = 1));
alter table public.email_sync add constraint email_sync_pkey PRIMARY KEY (user_id);
alter table public.emails add constraint emails_direction_check CHECK ((direction = ANY (ARRAY['in'::text, 'out'::text])));
alter table public.emails add constraint emails_reply_state_check CHECK ((reply_state = ANY (ARRAY['none'::text, 'draft'::text, 'approved'::text, 'sent'::text, 'failed'::text])));
alter table public.emails add constraint emails_pkey PRIMARY KEY (id);
alter table public.experience add constraint experience_pkey PRIMARY KEY (id);
alter table public.geo_cache add constraint geo_cache_pkey PRIMARY KEY (place);
alter table public.google_tokens add constraint google_tokens_single_row CHECK ((id = 1));
alter table public.google_tokens add constraint google_tokens_pkey PRIMARY KEY (user_id);
alter table public.heartbeat add constraint heartbeat_pkey PRIMARY KEY (name);
alter table public.jobs add constraint jobs_pkey PRIMARY KEY (id);
alter table public.members add constraint members_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'approved'::text, 'denied'::text])));
alter table public.members add constraint members_pkey PRIMARY KEY (user_id);
alter table public.outreach add constraint outreach_state_check CHECK ((state = ANY (ARRAY['sent'::text, 'failed'::text, 'skipped'::text, 'dry'::text])));
alter table public.outreach add constraint outreach_pkey PRIMARY KEY (id);
alter table public.profile add constraint profile_id_check CHECK ((id = 1));
alter table public.profile add constraint profile_pkey PRIMARY KEY (user_id);
alter table public.runs add constraint runs_pkey PRIMARY KEY (id);
alter table public.search_config add constraint search_config_auto_apply_score_range CHECK (((auto_apply_score >= 1) AND (auto_apply_score <= 10)));
alter table public.search_config add constraint search_config_daily_cap_range CHECK (((daily_cap >= 1) AND (daily_cap <= 1000)));
alter table public.search_config add constraint search_config_id_check CHECK ((id = 1));
alter table public.search_config add constraint search_config_review_score_range CHECK (((review_score >= 1) AND (review_score <= 10)));
alter table public.search_config add constraint search_config_pkey PRIMARY KEY (user_id);
alter table public.site_accounts add constraint site_accounts_status_check CHECK ((status = ANY (ARRAY['pending_verification'::text, 'active'::text, 'failed'::text])));
alter table public.site_accounts add constraint site_accounts_pkey PRIMARY KEY (id);
alter table public.user_keys add constraint user_keys_pkey PRIMARY KEY (user_id);
alter table public.agent add constraint agent_current_job_fkey FOREIGN KEY (current_job) REFERENCES jobs(id) ON DELETE SET NULL;
alter table public.agent add constraint agent_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.answers add constraint answers_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.assessments add constraint assessments_job_id_fkey FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE SET NULL;
alter table public.call_keys add constraint call_keys_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.companies add constraint companies_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.company_candidates add constraint company_candidates_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.email_sync add constraint email_sync_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.emails add constraint emails_job_id_fkey FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE SET NULL;
alter table public.emails add constraint emails_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.experience add constraint experience_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.google_tokens add constraint google_tokens_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.jobs add constraint jobs_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.members add constraint members_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.outreach add constraint outreach_job_id_fkey FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE SET NULL;
alter table public.outreach add constraint outreach_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.profile add constraint profile_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.runs add constraint runs_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.search_config add constraint search_config_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.site_accounts add constraint site_accounts_job_id_fkey FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE SET NULL;
alter table public.site_accounts add constraint site_accounts_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.user_keys add constraint user_keys_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
CREATE INDEX idx_agent_user ON public.agent USING btree (user_id);
CREATE INDEX idx_answers_key ON public.answers USING gin (q_key extensions.gin_trgm_ops);
CREATE INDEX idx_answers_user ON public.answers USING btree (user_id);
CREATE UNIQUE INDEX answers_q_key_key_per_user ON public.answers USING btree (user_id, q_key);
CREATE INDEX idx_assessments_user ON public.assessments USING btree (user_id);
CREATE INDEX idx_assessments_open ON public.assessments USING btree (user_id, status, due_at);
CREATE INDEX idx_call_keys_user ON public.call_keys USING btree (user_id);
CREATE INDEX idx_companies_user ON public.companies USING btree (user_id);
CREATE UNIQUE INDEX companies_unique_target_per_user ON public.companies USING btree (user_id, ats, token, site) NULLS NOT DISTINCT;
CREATE INDEX idx_candidates_status ON public.company_candidates USING btree (status);
CREATE INDEX idx_company_candidates_user ON public.company_candidates USING btree (user_id);
CREATE UNIQUE INDEX company_candidates_careers_url_key_per_user ON public.company_candidates USING btree (user_id, careers_url);
CREATE INDEX idx_email_sync_user ON public.email_sync USING btree (user_id);
CREATE INDEX idx_emails_received ON public.emails USING btree (received_at DESC);
CREATE INDEX idx_emails_category ON public.emails USING btree (category);
CREATE INDEX idx_emails_kind ON public.emails USING btree (kind);
CREATE INDEX idx_emails_reply ON public.emails USING btree (reply_state);
CREATE INDEX idx_emails_user ON public.emails USING btree (user_id);
CREATE UNIQUE INDEX emails_message_id_key_per_user ON public.emails USING btree (user_id, message_id);
CREATE INDEX idx_experience_created ON public.experience USING btree (created_at DESC);
CREATE INDEX idx_experience_user ON public.experience USING btree (user_id);
CREATE INDEX idx_google_tokens_user ON public.google_tokens USING btree (user_id);
CREATE UNIQUE INDEX jobs_url_key_per_user ON public.jobs USING btree (user_id, url);
CREATE INDEX idx_jobs_status ON public.jobs USING btree (status);
CREATE INDEX idx_jobs_score ON public.jobs USING btree (score DESC NULLS LAST);
CREATE INDEX idx_jobs_applied ON public.jobs USING btree (applied_at DESC);
CREATE INDEX idx_jobs_found ON public.jobs USING btree (found_at DESC);
CREATE INDEX idx_jobs_company ON public.jobs USING gin (company extensions.gin_trgm_ops);
CREATE INDEX idx_jobs_submit_confidence ON public.jobs USING btree (submit_confidence);
CREATE INDEX idx_jobs_distance ON public.jobs USING btree (distance_miles);
CREATE INDEX idx_jobs_user ON public.jobs USING btree (user_id);
CREATE INDEX idx_outreach_user ON public.outreach USING btree (user_id);
CREATE INDEX idx_outreach_job ON public.outreach USING btree (job_id);
CREATE INDEX idx_outreach_company ON public.outreach USING btree (lower(company), created_at DESC);
CREATE INDEX idx_outreach_sent ON public.outreach USING btree (sent_at DESC) WHERE (state = 'sent'::text);
CREATE INDEX idx_profile_user ON public.profile USING btree (user_id);
CREATE INDEX idx_runs_user ON public.runs USING btree (user_id);
CREATE INDEX idx_runs_started ON public.runs USING btree (started_at DESC);
CREATE INDEX idx_search_config_user ON public.search_config USING btree (user_id);
CREATE INDEX idx_site_accounts_host ON public.site_accounts USING btree (host);
CREATE INDEX idx_site_accounts_user ON public.site_accounts USING btree (user_id);
CREATE UNIQUE INDEX site_accounts_host_key_per_user ON public.site_accounts USING btree (user_id, host);
create view public.v_apply_queue with (security_invoker=true) as SELECT id,
    url,
    apply_url,
    title,
    company,
    ats,
    score,
    tailored_resume,
    description
   FROM jobs j
  WHERE ((status = 'queued'::text) AND (attempts < 3))
  ORDER BY score DESC NULLS LAST, found_at;
create view public.v_candidate_stats with (security_invoker=true) as SELECT count(*) AS total,
    count(*) FILTER (WHERE (status = 'pending'::text)) AS pending,
    count(*) FILTER (WHERE (status = 'ok'::text)) AS resolved,
    count(*) FILTER (WHERE (status = 'failed'::text)) AS failed,
    count(*) FILTER (WHERE (status = 'skipped'::text)) AS skipped
   FROM company_candidates;
create view public.v_email_stats with (security_invoker=true) as SELECT count(*) FILTER (WHERE (direction = 'in'::text)) AS received,
    count(*) FILTER (WHERE ((direction = 'in'::text) AND (is_read = false))) AS unread,
    count(*) FILTER (WHERE (category = 'interview'::text)) AS interviews,
    count(*) FILTER (WHERE (category = 'offer'::text)) AS offers,
    count(*) FILTER (WHERE (category = 'rejection'::text)) AS rejections,
    count(*) FILTER (WHERE (category = 'action_needed'::text)) AS action_needed,
    count(*) FILTER (WHERE (category = 'confirmation'::text)) AS confirmations,
    count(*) FILTER (WHERE (category = 'other'::text)) AS other,
    count(*) FILTER (WHERE (reply_state = 'draft'::text)) AS drafts_waiting,
    count(*) FILTER (WHERE (reply_state = 'sent'::text)) AS replies_sent,
    count(*) FILTER (WHERE (reply_state = 'failed'::text)) AS replies_failed,
    ( SELECT count(*) AS count
           FROM jobs
          WHERE (jobs.status = ANY (ARRAY['applied'::text, 'interview'::text, 'offer'::text, 'rejected'::text]))) AS applications_sent,
    ( SELECT count(*) AS count
           FROM emails emails_1
          WHERE (emails_1.category = 'confirmation'::text)) AS applications_confirmed
   FROM emails;
create view public.v_inbox with (security_invoker=true) as SELECT e.id,
    e.message_id,
    e.thread_id,
    e.from_addr,
    e.subject,
    e.snippet,
    e.received_at,
    e.category,
    e.confidence,
    e.classify_why,
    e.is_read,
    e.reply_draft,
    e.reply_state,
    e.replied_at,
    e.reply_error,
    e.job_id,
    j.title AS job_title,
    j.company AS job_company,
    j.status AS job_status
   FROM (emails e
     LEFT JOIN jobs j ON ((j.id = e.job_id)))
  WHERE (e.direction = 'in'::text);
create view public.v_stats with (security_invoker=true) as SELECT count(*) AS total,
    count(*) FILTER (WHERE (status = 'new'::text)) AS new,
    count(*) FILTER (WHERE (status = 'review'::text)) AS review,
    count(*) FILTER (WHERE (status = 'queued'::text)) AS queued,
    count(*) FILTER (WHERE (status = 'applied'::text)) AS applied,
    count(*) FILTER (WHERE (status = 'needs_help'::text)) AS needs_help,
    count(*) FILTER (WHERE (status = 'interview'::text)) AS interviews,
    count(*) FILTER (WHERE (status = 'offer'::text)) AS offers,
    count(*) FILTER (WHERE (status = 'rejected'::text)) AS rejected,
    count(*) FILTER (WHERE ((applied_at)::date = CURRENT_DATE)) AS applied_today,
    count(*) FILTER (WHERE (confirm_state = 'confirmed'::text)) AS confirmed,
    count(*) FILTER (WHERE remote) AS remote_jobs,
    count(*) FILTER (WHERE ((distance_miles IS NOT NULL) AND (distance_miles <= 25))) AS within_25mi,
    count(*) FILTER (WHERE ((distance_miles IS NOT NULL) AND (distance_miles <= 40))) AS within_40mi
   FROM jobs;
CREATE TRIGGER trg_sync_job_from_email AFTER INSERT OR UPDATE OF category, kind, job_id ON public.emails FOR EACH ROW EXECUTE FUNCTION sync_job_from_email();
CREATE TRIGGER trg_route_scored BEFORE UPDATE OF score ON public.jobs FOR EACH ROW EXECUTE FUNCTION route_scored_job();
CREATE TRIGGER trg_touch_jobs BEFORE UPDATE ON public.jobs FOR EACH ROW EXECUTE FUNCTION touch_updated();
CREATE TRIGGER trg_touch_profile BEFORE UPDATE ON public.profile FOR EACH ROW EXECUTE FUNCTION touch_updated();
alter table public.agent enable row level security;
create policy own_rows on public.agent as permissive for all to authenticated using (((user_id = ( SELECT app_uid() AS app_uid)) AND ( SELECT is_active_member() AS is_active_member))) with check (((user_id = ( SELECT app_uid() AS app_uid)) AND ( SELECT is_active_member() AS is_active_member)));
alter table public.answers enable row level security;
create policy own_rows on public.answers as permissive for all to authenticated using (((user_id = ( SELECT app_uid() AS app_uid)) AND ( SELECT is_active_member() AS is_active_member))) with check (((user_id = ( SELECT app_uid() AS app_uid)) AND ( SELECT is_active_member() AS is_active_member)));
alter table public.app_owner enable row level security;
create policy owner_reads_self on public.app_owner as permissive for select to authenticated using ((user_id = auth.uid()));
alter table public.assessments enable row level security;
create policy own_rows on public.assessments as permissive for all to authenticated using (((user_id = ( SELECT app_uid() AS app_uid)) AND ( SELECT is_active_member() AS is_active_member))) with check (((user_id = ( SELECT app_uid() AS app_uid)) AND ( SELECT is_active_member() AS is_active_member)));
alter table public.call_keys enable row level security;
alter table public.companies enable row level security;
create policy own_rows on public.companies as permissive for all to authenticated using (((user_id = ( SELECT app_uid() AS app_uid)) AND ( SELECT is_active_member() AS is_active_member))) with check (((user_id = ( SELECT app_uid() AS app_uid)) AND ( SELECT is_active_member() AS is_active_member)));
alter table public.company_candidates enable row level security;
create policy catalogue_owner on public.company_candidates as permissive for all to authenticated using (( SELECT is_app_owner() AS is_app_owner)) with check (( SELECT is_app_owner() AS is_app_owner));
create policy catalogue_read on public.company_candidates as permissive for select to authenticated using (( SELECT is_active_member() AS is_active_member));
alter table public.email_sync enable row level security;
create policy own_rows on public.email_sync as permissive for all to authenticated using (((user_id = ( SELECT app_uid() AS app_uid)) AND ( SELECT is_active_member() AS is_active_member))) with check (((user_id = ( SELECT app_uid() AS app_uid)) AND ( SELECT is_active_member() AS is_active_member)));
alter table public.emails enable row level security;
create policy own_rows on public.emails as permissive for all to authenticated using (((user_id = ( SELECT app_uid() AS app_uid)) AND ( SELECT is_active_member() AS is_active_member))) with check (((user_id = ( SELECT app_uid() AS app_uid)) AND ( SELECT is_active_member() AS is_active_member)));
alter table public.experience enable row level security;
create policy own_rows on public.experience as permissive for all to authenticated using (((user_id = ( SELECT app_uid() AS app_uid)) AND ( SELECT is_active_member() AS is_active_member))) with check (((user_id = ( SELECT app_uid() AS app_uid)) AND ( SELECT is_active_member() AS is_active_member)));
alter table public.geo_cache enable row level security;
create policy shared_places on public.geo_cache as permissive for all to authenticated using (( SELECT is_active_member() AS is_active_member)) with check (( SELECT is_active_member() AS is_active_member));
alter table public.google_tokens enable row level security;
create policy own_rows on public.google_tokens as permissive for all to authenticated using (((user_id = ( SELECT app_uid() AS app_uid)) AND ( SELECT is_active_member() AS is_active_member))) with check (((user_id = ( SELECT app_uid() AS app_uid)) AND ( SELECT is_active_member() AS is_active_member)));
alter table public.heartbeat enable row level security;
alter table public.jobs enable row level security;
create policy own_rows on public.jobs as permissive for all to authenticated using (((user_id = ( SELECT app_uid() AS app_uid)) AND ( SELECT is_active_member() AS is_active_member))) with check (((user_id = ( SELECT app_uid() AS app_uid)) AND ( SELECT is_active_member() AS is_active_member)));
alter table public.members enable row level security;
create policy members_owner_delete on public.members as permissive for delete to authenticated using (is_app_owner());
create policy members_owner_update on public.members as permissive for update to authenticated using (is_app_owner()) with check (is_app_owner());
create policy members_read on public.members as permissive for select to authenticated using (((user_id = auth.uid()) OR is_app_owner()));
alter table public.outreach enable row level security;
create policy own_rows on public.outreach as permissive for all to authenticated using (((user_id = ( SELECT app_uid() AS app_uid)) AND ( SELECT is_active_member() AS is_active_member))) with check (((user_id = ( SELECT app_uid() AS app_uid)) AND ( SELECT is_active_member() AS is_active_member)));
alter table public.profile enable row level security;
create policy own_rows on public.profile as permissive for all to authenticated using (((user_id = ( SELECT app_uid() AS app_uid)) AND ( SELECT is_active_member() AS is_active_member))) with check (((user_id = ( SELECT app_uid() AS app_uid)) AND ( SELECT is_active_member() AS is_active_member)));
alter table public.runs enable row level security;
create policy own_rows on public.runs as permissive for all to authenticated using (((user_id = ( SELECT app_uid() AS app_uid)) AND ( SELECT is_active_member() AS is_active_member))) with check (((user_id = ( SELECT app_uid() AS app_uid)) AND ( SELECT is_active_member() AS is_active_member)));
alter table public.search_config enable row level security;
create policy own_rows on public.search_config as permissive for all to authenticated using (((user_id = ( SELECT app_uid() AS app_uid)) AND ( SELECT is_active_member() AS is_active_member))) with check (((user_id = ( SELECT app_uid() AS app_uid)) AND ( SELECT is_active_member() AS is_active_member)));
alter table public.site_accounts enable row level security;
create policy own_rows on public.site_accounts as permissive for all to authenticated using (((user_id = ( SELECT app_uid() AS app_uid)) AND ( SELECT is_active_member() AS is_active_member))) with check (((user_id = ( SELECT app_uid() AS app_uid)) AND ( SELECT is_active_member() AS is_active_member)));
alter table public.user_keys enable row level security;
create policy user_keys_own on public.user_keys as permissive for all to authenticated using (((user_id = ( SELECT app_uid() AS app_uid)) AND ( SELECT is_active_member() AS is_active_member))) with check (((user_id = ( SELECT app_uid() AS app_uid)) AND ( SELECT is_active_member() AS is_active_member)));
revoke all on public.agent from anon, authenticated, service_role;
grant delete on public.agent to anon;
grant insert on public.agent to anon;
grant references on public.agent to anon;
grant select on public.agent to anon;
grant trigger on public.agent to anon;
grant truncate on public.agent to anon;
grant update on public.agent to anon;
grant delete on public.agent to authenticated;
grant insert on public.agent to authenticated;
grant references on public.agent to authenticated;
grant select on public.agent to authenticated;
grant trigger on public.agent to authenticated;
grant truncate on public.agent to authenticated;
grant update on public.agent to authenticated;
grant delete on public.agent to service_role;
grant insert on public.agent to service_role;
grant references on public.agent to service_role;
grant select on public.agent to service_role;
grant trigger on public.agent to service_role;
grant truncate on public.agent to service_role;
grant update on public.agent to service_role;
revoke all on public.answers from anon, authenticated, service_role;
grant delete on public.answers to anon;
grant insert on public.answers to anon;
grant references on public.answers to anon;
grant select on public.answers to anon;
grant trigger on public.answers to anon;
grant truncate on public.answers to anon;
grant update on public.answers to anon;
grant delete on public.answers to authenticated;
grant insert on public.answers to authenticated;
grant references on public.answers to authenticated;
grant select on public.answers to authenticated;
grant trigger on public.answers to authenticated;
grant truncate on public.answers to authenticated;
grant update on public.answers to authenticated;
grant delete on public.answers to service_role;
grant insert on public.answers to service_role;
grant references on public.answers to service_role;
grant select on public.answers to service_role;
grant trigger on public.answers to service_role;
grant truncate on public.answers to service_role;
grant update on public.answers to service_role;
revoke all on public.app_owner from anon, authenticated, service_role;
grant delete on public.app_owner to anon;
grant insert on public.app_owner to anon;
grant references on public.app_owner to anon;
grant select on public.app_owner to anon;
grant trigger on public.app_owner to anon;
grant truncate on public.app_owner to anon;
grant update on public.app_owner to anon;
grant delete on public.app_owner to authenticated;
grant insert on public.app_owner to authenticated;
grant references on public.app_owner to authenticated;
grant select on public.app_owner to authenticated;
grant trigger on public.app_owner to authenticated;
grant truncate on public.app_owner to authenticated;
grant update on public.app_owner to authenticated;
grant delete on public.app_owner to service_role;
grant insert on public.app_owner to service_role;
grant references on public.app_owner to service_role;
grant select on public.app_owner to service_role;
grant trigger on public.app_owner to service_role;
grant truncate on public.app_owner to service_role;
grant update on public.app_owner to service_role;
revoke all on public.assessments from anon, authenticated, service_role;
grant delete on public.assessments to authenticated;
grant insert on public.assessments to authenticated;
grant references on public.assessments to authenticated;
grant select on public.assessments to authenticated;
grant trigger on public.assessments to authenticated;
grant truncate on public.assessments to authenticated;
grant update on public.assessments to authenticated;
grant delete on public.assessments to service_role;
grant insert on public.assessments to service_role;
grant references on public.assessments to service_role;
grant select on public.assessments to service_role;
grant trigger on public.assessments to service_role;
grant truncate on public.assessments to service_role;
grant update on public.assessments to service_role;
revoke all on public.call_keys from anon, authenticated, service_role;
grant delete on public.call_keys to service_role;
grant insert on public.call_keys to service_role;
grant references on public.call_keys to service_role;
grant select on public.call_keys to service_role;
grant trigger on public.call_keys to service_role;
grant truncate on public.call_keys to service_role;
grant update on public.call_keys to service_role;
revoke all on public.companies from anon, authenticated, service_role;
grant delete on public.companies to anon;
grant insert on public.companies to anon;
grant references on public.companies to anon;
grant select on public.companies to anon;
grant trigger on public.companies to anon;
grant truncate on public.companies to anon;
grant update on public.companies to anon;
grant delete on public.companies to authenticated;
grant insert on public.companies to authenticated;
grant references on public.companies to authenticated;
grant select on public.companies to authenticated;
grant trigger on public.companies to authenticated;
grant truncate on public.companies to authenticated;
grant update on public.companies to authenticated;
grant delete on public.companies to service_role;
grant insert on public.companies to service_role;
grant references on public.companies to service_role;
grant select on public.companies to service_role;
grant trigger on public.companies to service_role;
grant truncate on public.companies to service_role;
grant update on public.companies to service_role;
revoke all on public.company_candidates from anon, authenticated, service_role;
grant delete on public.company_candidates to anon;
grant insert on public.company_candidates to anon;
grant references on public.company_candidates to anon;
grant select on public.company_candidates to anon;
grant trigger on public.company_candidates to anon;
grant truncate on public.company_candidates to anon;
grant update on public.company_candidates to anon;
grant delete on public.company_candidates to authenticated;
grant insert on public.company_candidates to authenticated;
grant references on public.company_candidates to authenticated;
grant select on public.company_candidates to authenticated;
grant trigger on public.company_candidates to authenticated;
grant truncate on public.company_candidates to authenticated;
grant update on public.company_candidates to authenticated;
grant delete on public.company_candidates to service_role;
grant insert on public.company_candidates to service_role;
grant references on public.company_candidates to service_role;
grant select on public.company_candidates to service_role;
grant trigger on public.company_candidates to service_role;
grant truncate on public.company_candidates to service_role;
grant update on public.company_candidates to service_role;
revoke all on public.email_sync from anon, authenticated, service_role;
grant delete on public.email_sync to anon;
grant insert on public.email_sync to anon;
grant references on public.email_sync to anon;
grant select on public.email_sync to anon;
grant trigger on public.email_sync to anon;
grant truncate on public.email_sync to anon;
grant update on public.email_sync to anon;
grant delete on public.email_sync to authenticated;
grant insert on public.email_sync to authenticated;
grant references on public.email_sync to authenticated;
grant select on public.email_sync to authenticated;
grant trigger on public.email_sync to authenticated;
grant truncate on public.email_sync to authenticated;
grant update on public.email_sync to authenticated;
grant delete on public.email_sync to service_role;
grant insert on public.email_sync to service_role;
grant references on public.email_sync to service_role;
grant select on public.email_sync to service_role;
grant trigger on public.email_sync to service_role;
grant truncate on public.email_sync to service_role;
grant update on public.email_sync to service_role;
revoke all on public.emails from anon, authenticated, service_role;
grant delete on public.emails to anon;
grant insert on public.emails to anon;
grant references on public.emails to anon;
grant select on public.emails to anon;
grant trigger on public.emails to anon;
grant truncate on public.emails to anon;
grant update on public.emails to anon;
grant delete on public.emails to authenticated;
grant insert on public.emails to authenticated;
grant references on public.emails to authenticated;
grant select on public.emails to authenticated;
grant trigger on public.emails to authenticated;
grant truncate on public.emails to authenticated;
grant update on public.emails to authenticated;
grant delete on public.emails to service_role;
grant insert on public.emails to service_role;
grant references on public.emails to service_role;
grant select on public.emails to service_role;
grant trigger on public.emails to service_role;
grant truncate on public.emails to service_role;
grant update on public.emails to service_role;
revoke all on public.experience from anon, authenticated, service_role;
grant delete on public.experience to authenticated;
grant insert on public.experience to authenticated;
grant references on public.experience to authenticated;
grant select on public.experience to authenticated;
grant trigger on public.experience to authenticated;
grant truncate on public.experience to authenticated;
grant update on public.experience to authenticated;
grant delete on public.experience to service_role;
grant insert on public.experience to service_role;
grant references on public.experience to service_role;
grant select on public.experience to service_role;
grant trigger on public.experience to service_role;
grant truncate on public.experience to service_role;
grant update on public.experience to service_role;
revoke all on public.geo_cache from anon, authenticated, service_role;
grant delete on public.geo_cache to anon;
grant insert on public.geo_cache to anon;
grant references on public.geo_cache to anon;
grant select on public.geo_cache to anon;
grant trigger on public.geo_cache to anon;
grant truncate on public.geo_cache to anon;
grant update on public.geo_cache to anon;
grant delete on public.geo_cache to authenticated;
grant insert on public.geo_cache to authenticated;
grant references on public.geo_cache to authenticated;
grant select on public.geo_cache to authenticated;
grant trigger on public.geo_cache to authenticated;
grant truncate on public.geo_cache to authenticated;
grant update on public.geo_cache to authenticated;
grant delete on public.geo_cache to service_role;
grant insert on public.geo_cache to service_role;
grant references on public.geo_cache to service_role;
grant select on public.geo_cache to service_role;
grant trigger on public.geo_cache to service_role;
grant truncate on public.geo_cache to service_role;
grant update on public.geo_cache to service_role;
revoke all on public.google_tokens from anon, authenticated, service_role;
grant delete on public.google_tokens to authenticated;
grant insert on public.google_tokens to authenticated;
grant references on public.google_tokens to authenticated;
grant select on public.google_tokens to authenticated;
grant trigger on public.google_tokens to authenticated;
grant truncate on public.google_tokens to authenticated;
grant update on public.google_tokens to authenticated;
grant delete on public.google_tokens to service_role;
grant insert on public.google_tokens to service_role;
grant references on public.google_tokens to service_role;
grant select on public.google_tokens to service_role;
grant trigger on public.google_tokens to service_role;
grant truncate on public.google_tokens to service_role;
grant update on public.google_tokens to service_role;
revoke all on public.heartbeat from anon, authenticated, service_role;
grant delete on public.heartbeat to service_role;
grant insert on public.heartbeat to service_role;
grant references on public.heartbeat to service_role;
grant select on public.heartbeat to service_role;
grant trigger on public.heartbeat to service_role;
grant truncate on public.heartbeat to service_role;
grant update on public.heartbeat to service_role;
revoke all on public.jobs from anon, authenticated, service_role;
grant delete on public.jobs to anon;
grant insert on public.jobs to anon;
grant references on public.jobs to anon;
grant select on public.jobs to anon;
grant trigger on public.jobs to anon;
grant truncate on public.jobs to anon;
grant update on public.jobs to anon;
grant delete on public.jobs to authenticated;
grant insert on public.jobs to authenticated;
grant references on public.jobs to authenticated;
grant select on public.jobs to authenticated;
grant trigger on public.jobs to authenticated;
grant truncate on public.jobs to authenticated;
grant update on public.jobs to authenticated;
grant delete on public.jobs to service_role;
grant insert on public.jobs to service_role;
grant references on public.jobs to service_role;
grant select on public.jobs to service_role;
grant trigger on public.jobs to service_role;
grant truncate on public.jobs to service_role;
grant update on public.jobs to service_role;
revoke all on public.members from anon, authenticated, service_role;
grant delete on public.members to anon;
grant insert on public.members to anon;
grant references on public.members to anon;
grant select on public.members to anon;
grant trigger on public.members to anon;
grant truncate on public.members to anon;
grant update on public.members to anon;
grant delete on public.members to authenticated;
grant insert on public.members to authenticated;
grant references on public.members to authenticated;
grant select on public.members to authenticated;
grant trigger on public.members to authenticated;
grant truncate on public.members to authenticated;
grant update on public.members to authenticated;
grant delete on public.members to service_role;
grant insert on public.members to service_role;
grant references on public.members to service_role;
grant select on public.members to service_role;
grant trigger on public.members to service_role;
grant truncate on public.members to service_role;
grant update on public.members to service_role;
revoke all on public.outreach from anon, authenticated, service_role;
grant delete on public.outreach to authenticated;
grant insert on public.outreach to authenticated;
grant references on public.outreach to authenticated;
grant select on public.outreach to authenticated;
grant trigger on public.outreach to authenticated;
grant truncate on public.outreach to authenticated;
grant update on public.outreach to authenticated;
grant delete on public.outreach to service_role;
grant insert on public.outreach to service_role;
grant references on public.outreach to service_role;
grant select on public.outreach to service_role;
grant trigger on public.outreach to service_role;
grant truncate on public.outreach to service_role;
grant update on public.outreach to service_role;
revoke all on public.profile from anon, authenticated, service_role;
grant delete on public.profile to anon;
grant insert on public.profile to anon;
grant references on public.profile to anon;
grant select on public.profile to anon;
grant trigger on public.profile to anon;
grant truncate on public.profile to anon;
grant update on public.profile to anon;
grant delete on public.profile to authenticated;
grant insert on public.profile to authenticated;
grant references on public.profile to authenticated;
grant select on public.profile to authenticated;
grant trigger on public.profile to authenticated;
grant truncate on public.profile to authenticated;
grant update on public.profile to authenticated;
grant delete on public.profile to service_role;
grant insert on public.profile to service_role;
grant references on public.profile to service_role;
grant select on public.profile to service_role;
grant trigger on public.profile to service_role;
grant truncate on public.profile to service_role;
grant update on public.profile to service_role;
revoke all on public.runs from anon, authenticated, service_role;
grant delete on public.runs to anon;
grant insert on public.runs to anon;
grant references on public.runs to anon;
grant select on public.runs to anon;
grant trigger on public.runs to anon;
grant truncate on public.runs to anon;
grant update on public.runs to anon;
grant delete on public.runs to authenticated;
grant insert on public.runs to authenticated;
grant references on public.runs to authenticated;
grant select on public.runs to authenticated;
grant trigger on public.runs to authenticated;
grant truncate on public.runs to authenticated;
grant update on public.runs to authenticated;
grant delete on public.runs to service_role;
grant insert on public.runs to service_role;
grant references on public.runs to service_role;
grant select on public.runs to service_role;
grant trigger on public.runs to service_role;
grant truncate on public.runs to service_role;
grant update on public.runs to service_role;
revoke all on public.search_config from anon, authenticated, service_role;
grant delete on public.search_config to anon;
grant insert on public.search_config to anon;
grant references on public.search_config to anon;
grant select on public.search_config to anon;
grant trigger on public.search_config to anon;
grant truncate on public.search_config to anon;
grant update on public.search_config to anon;
grant delete on public.search_config to authenticated;
grant insert on public.search_config to authenticated;
grant references on public.search_config to authenticated;
grant select on public.search_config to authenticated;
grant trigger on public.search_config to authenticated;
grant truncate on public.search_config to authenticated;
grant update on public.search_config to authenticated;
grant delete on public.search_config to service_role;
grant insert on public.search_config to service_role;
grant references on public.search_config to service_role;
grant select on public.search_config to service_role;
grant trigger on public.search_config to service_role;
grant truncate on public.search_config to service_role;
grant update on public.search_config to service_role;
revoke all on public.site_accounts from anon, authenticated, service_role;
grant delete on public.site_accounts to authenticated;
grant insert on public.site_accounts to authenticated;
grant references on public.site_accounts to authenticated;
grant select on public.site_accounts to authenticated;
grant trigger on public.site_accounts to authenticated;
grant truncate on public.site_accounts to authenticated;
grant update on public.site_accounts to authenticated;
grant delete on public.site_accounts to service_role;
grant insert on public.site_accounts to service_role;
grant references on public.site_accounts to service_role;
grant select on public.site_accounts to service_role;
grant trigger on public.site_accounts to service_role;
grant truncate on public.site_accounts to service_role;
grant update on public.site_accounts to service_role;
revoke all on public.user_keys from anon, authenticated, service_role;
grant delete on public.user_keys to anon;
grant insert on public.user_keys to anon;
grant references on public.user_keys to anon;
grant select on public.user_keys to anon;
grant trigger on public.user_keys to anon;
grant truncate on public.user_keys to anon;
grant update on public.user_keys to anon;
grant delete on public.user_keys to authenticated;
grant insert on public.user_keys to authenticated;
grant references on public.user_keys to authenticated;
grant select on public.user_keys to authenticated;
grant trigger on public.user_keys to authenticated;
grant truncate on public.user_keys to authenticated;
grant update on public.user_keys to authenticated;
grant delete on public.user_keys to service_role;
grant insert on public.user_keys to service_role;
grant references on public.user_keys to service_role;
grant select on public.user_keys to service_role;
grant trigger on public.user_keys to service_role;
grant truncate on public.user_keys to service_role;
grant update on public.user_keys to service_role;
revoke all on public.v_inbox from anon, authenticated, service_role;
grant delete on public.v_inbox to anon;
grant insert on public.v_inbox to anon;
grant references on public.v_inbox to anon;
grant select on public.v_inbox to anon;
grant trigger on public.v_inbox to anon;
grant truncate on public.v_inbox to anon;
grant update on public.v_inbox to anon;
grant delete on public.v_inbox to authenticated;
grant insert on public.v_inbox to authenticated;
grant references on public.v_inbox to authenticated;
grant select on public.v_inbox to authenticated;
grant trigger on public.v_inbox to authenticated;
grant truncate on public.v_inbox to authenticated;
grant update on public.v_inbox to authenticated;
grant delete on public.v_inbox to service_role;
grant insert on public.v_inbox to service_role;
grant references on public.v_inbox to service_role;
grant select on public.v_inbox to service_role;
grant trigger on public.v_inbox to service_role;
grant truncate on public.v_inbox to service_role;
grant update on public.v_inbox to service_role;
revoke all on public.v_stats from anon, authenticated, service_role;
grant delete on public.v_stats to anon;
grant insert on public.v_stats to anon;
grant references on public.v_stats to anon;
grant select on public.v_stats to anon;
grant trigger on public.v_stats to anon;
grant truncate on public.v_stats to anon;
grant update on public.v_stats to anon;
grant delete on public.v_stats to authenticated;
grant insert on public.v_stats to authenticated;
grant references on public.v_stats to authenticated;
grant select on public.v_stats to authenticated;
grant trigger on public.v_stats to authenticated;
grant truncate on public.v_stats to authenticated;
grant update on public.v_stats to authenticated;
grant delete on public.v_stats to service_role;
grant insert on public.v_stats to service_role;
grant references on public.v_stats to service_role;
grant select on public.v_stats to service_role;
grant trigger on public.v_stats to service_role;
grant truncate on public.v_stats to service_role;
grant update on public.v_stats to service_role;
revoke all on public.v_apply_queue from anon, authenticated, service_role;
grant delete on public.v_apply_queue to anon;
grant insert on public.v_apply_queue to anon;
grant references on public.v_apply_queue to anon;
grant select on public.v_apply_queue to anon;
grant trigger on public.v_apply_queue to anon;
grant truncate on public.v_apply_queue to anon;
grant update on public.v_apply_queue to anon;
grant delete on public.v_apply_queue to authenticated;
grant insert on public.v_apply_queue to authenticated;
grant references on public.v_apply_queue to authenticated;
grant select on public.v_apply_queue to authenticated;
grant trigger on public.v_apply_queue to authenticated;
grant truncate on public.v_apply_queue to authenticated;
grant update on public.v_apply_queue to authenticated;
grant delete on public.v_apply_queue to service_role;
grant insert on public.v_apply_queue to service_role;
grant references on public.v_apply_queue to service_role;
grant select on public.v_apply_queue to service_role;
grant trigger on public.v_apply_queue to service_role;
grant truncate on public.v_apply_queue to service_role;
grant update on public.v_apply_queue to service_role;
revoke all on public.v_email_stats from anon, authenticated, service_role;
grant delete on public.v_email_stats to anon;
grant insert on public.v_email_stats to anon;
grant references on public.v_email_stats to anon;
grant select on public.v_email_stats to anon;
grant trigger on public.v_email_stats to anon;
grant truncate on public.v_email_stats to anon;
grant update on public.v_email_stats to anon;
grant delete on public.v_email_stats to authenticated;
grant insert on public.v_email_stats to authenticated;
grant references on public.v_email_stats to authenticated;
grant select on public.v_email_stats to authenticated;
grant trigger on public.v_email_stats to authenticated;
grant truncate on public.v_email_stats to authenticated;
grant update on public.v_email_stats to authenticated;
grant delete on public.v_email_stats to service_role;
grant insert on public.v_email_stats to service_role;
grant references on public.v_email_stats to service_role;
grant select on public.v_email_stats to service_role;
grant trigger on public.v_email_stats to service_role;
grant truncate on public.v_email_stats to service_role;
grant update on public.v_email_stats to service_role;
revoke all on public.v_candidate_stats from anon, authenticated, service_role;
grant delete on public.v_candidate_stats to anon;
grant insert on public.v_candidate_stats to anon;
grant references on public.v_candidate_stats to anon;
grant select on public.v_candidate_stats to anon;
grant trigger on public.v_candidate_stats to anon;
grant truncate on public.v_candidate_stats to anon;
grant update on public.v_candidate_stats to anon;
grant delete on public.v_candidate_stats to authenticated;
grant insert on public.v_candidate_stats to authenticated;
grant references on public.v_candidate_stats to authenticated;
grant select on public.v_candidate_stats to authenticated;
grant trigger on public.v_candidate_stats to authenticated;
grant truncate on public.v_candidate_stats to authenticated;
grant update on public.v_candidate_stats to authenticated;
grant delete on public.v_candidate_stats to service_role;
grant insert on public.v_candidate_stats to service_role;
grant references on public.v_candidate_stats to service_role;
grant select on public.v_candidate_stats to service_role;
grant trigger on public.v_candidate_stats to service_role;
grant truncate on public.v_candidate_stats to service_role;
grant update on public.v_candidate_stats to service_role;
revoke all on function public.admin_overview() from public, anon, authenticated, service_role;
grant execute on function public.admin_overview() to authenticated;
grant execute on function public.admin_overview() to service_role;
revoke all on function public.admin_reset_workspace(p_user uuid) from public, anon, authenticated, service_role;
grant execute on function public.admin_reset_workspace(p_user uuid) to authenticated;
grant execute on function public.admin_reset_workspace(p_user uuid) to service_role;
revoke all on function public.app_uid_or_owner() from public, anon, authenticated, service_role;
grant execute on function public.app_uid_or_owner() to anon;
grant execute on function public.app_uid_or_owner() to authenticated;
grant execute on function public.app_uid_or_owner() to service_role;
revoke all on function public.app_uid() from public, anon, authenticated, service_role;
grant execute on function public.app_uid() to anon;
grant execute on function public.app_uid() to authenticated;
grant execute on function public.app_uid() to service_role;
revoke all on function public.applications_today() from public, anon, authenticated, service_role;
grant execute on function public.applications_today() to anon;
grant execute on function public.applications_today() to authenticated;
grant execute on function public.applications_today() to service_role;
revoke all on function public.catalogue_sync(p_user uuid) from public, anon, authenticated, service_role;
grant execute on function public.catalogue_sync(p_user uuid) to service_role;
revoke all on function public.claim_next_job() from public, anon, authenticated, service_role;
grant execute on function public.claim_next_job() to authenticated;
grant execute on function public.claim_next_job() to service_role;
revoke all on function public.ensure_workspace() from public, anon, authenticated, service_role;
grant execute on function public.ensure_workspace() to authenticated;
grant execute on function public.ensure_workspace() to service_role;
revoke all on function public.find_answer(q text) from public, anon, authenticated, service_role;
grant execute on function public.find_answer(q text) to authenticated;
grant execute on function public.find_answer(q text) to service_role;
revoke all on function public.is_active_member() from public, anon, authenticated, service_role;
grant execute on function public.is_active_member() to anon;
grant execute on function public.is_active_member() to authenticated;
grant execute on function public.is_active_member() to service_role;
revoke all on function public.is_app_owner() from public, anon, authenticated, service_role;
grant execute on function public.is_app_owner() to authenticated;
grant execute on function public.is_app_owner() to service_role;
revoke all on function public.make_workspace(p_user uuid) from public, anon, authenticated, service_role;
grant execute on function public.make_workspace(p_user uuid) to service_role;
revoke all on function public.request_access(p_full_name text) from public, anon, authenticated, service_role;
grant execute on function public.request_access(p_full_name text) to anon;
grant execute on function public.request_access(p_full_name text) to authenticated;
grant execute on function public.request_access(p_full_name text) to service_role;
revoke all on function public.retention_apply(step text, max_rows integer) from public, anon, authenticated, service_role;
grant execute on function public.retention_apply(step text, max_rows integer) to authenticated;
grant execute on function public.retention_apply(step text, max_rows integer) to service_role;
revoke all on function public.retention_eligible(j jobs, step text) from public, anon, authenticated, service_role;
grant execute on function public.retention_eligible(j jobs, step text) to service_role;
revoke all on function public.retention_unreferenced(job uuid) from public, anon, authenticated, service_role;
grant execute on function public.retention_unreferenced(job uuid) to service_role;
revoke all on function public.route_scored_job() from public, anon, authenticated, service_role;
grant execute on function public.route_scored_job() to anon;
grant execute on function public.route_scored_job() to authenticated;
grant execute on function public.route_scored_job() to service_role;
revoke all on function public.schema_export() from public, anon, authenticated, service_role;
grant execute on function public.schema_export() to authenticated;
grant execute on function public.schema_export() to service_role;
revoke all on function public.schema_report() from public, anon, authenticated, service_role;
grant execute on function public.schema_report() to anon;
grant execute on function public.schema_report() to authenticated;
grant execute on function public.schema_report() to service_role;
revoke all on function public.storage_report() from public, anon, authenticated, service_role;
grant execute on function public.storage_report() to authenticated;
grant execute on function public.storage_report() to service_role;
revoke all on function public.sync_job_from_email() from public, anon, authenticated, service_role;
grant execute on function public.sync_job_from_email() to anon;
grant execute on function public.sync_job_from_email() to authenticated;
grant execute on function public.sync_job_from_email() to service_role;
revoke all on function public.touch_profile() from public, anon, authenticated, service_role;
grant execute on function public.touch_profile() to anon;
grant execute on function public.touch_profile() to authenticated;
grant execute on function public.touch_profile() to service_role;
revoke all on function public.touch_updated_at() from public, anon, authenticated, service_role;
grant execute on function public.touch_updated_at() to anon;
grant execute on function public.touch_updated_at() to authenticated;
grant execute on function public.touch_updated_at() to service_role;
revoke all on function public.touch_updated() from public, anon, authenticated, service_role;
grant execute on function public.touch_updated() to anon;
grant execute on function public.touch_updated() to authenticated;
grant execute on function public.touch_updated() to service_role;
revoke all on function public.workspaces_ready() from public, anon, authenticated, service_role;
grant execute on function public.workspaces_ready() to anon;
grant execute on function public.workspaces_ready() to authenticated;
grant execute on function public.workspaces_ready() to service_role;
alter publication supabase_realtime add table public.agent;
alter publication supabase_realtime add table public.emails;
alter publication supabase_realtime add table public.jobs;
alter publication supabase_realtime add table public.runs;
insert into storage.buckets (id, name, public) values ('artifacts', 'artifacts', false) on conflict (id) do nothing;
create policy "app owner manages artifacts" on storage.objects as permissive for all to authenticated using (((bucket_id = 'artifacts'::text) AND is_app_owner())) with check (((bucket_id = 'artifacts'::text) AND is_app_owner()));
create policy "members manage own artifacts" on storage.objects as permissive for all to authenticated using (((bucket_id = 'artifacts'::text) AND ((storage.foldername(name))[1] = 'u'::text) AND ((storage.foldername(name))[2] = (auth.uid())::text) AND ( SELECT is_active_member() AS is_active_member))) with check (((bucket_id = 'artifacts'::text) AND ((storage.foldername(name))[1] = 'u'::text) AND ((storage.foldername(name))[2] = (auth.uid())::text) AND ( SELECT is_active_member() AS is_active_member)));
