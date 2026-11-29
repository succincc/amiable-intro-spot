-- ============================================================================
-- Which applications already sent rested on something the person never
-- said: each person's own, private list, kept only here.
--
-- Until 29 Nov the applier sent the profile's defaults (work authorised,
-- no sponsorship, over 18, a background check passed, not a protected
-- veteran, not relocating, starting immediately, living in the United
-- States) as the person's answers wherever a form asked, and answered "No"
-- for everybody to earlier work for the employer, a dismissal, relatives
-- there, a conflict of interest, a non-compete, a debarment (factgate.mjs,
-- docs/DEFAULTS.md). No form's answers were kept per application, so what
-- each sent application said is not on record. What is:
--
--   linked    a saved answer that was not the person's (answers.provenance
--             assumed, legacy, or a rule's to a question only the person
--             answers) and that names this application's employer, or
--             that was last used on a form within the minutes this one was
--             sent;
--   possible  a default fact still at its default and not confirmed by the
--             person when this one was sent: sent on its form if its form
--             asked (which is not recorded).
--
-- past_application_audit holds, for each such application of a person,
-- what it may have rested on and how strongly that is known, the answers
-- concerned (their own words, for them alone), and when the person marked
-- it looked at. Row-level security: a person reads only their own rows and
-- can change nothing but reviewed_at; rows are written only by
-- audit_past_applications(), which a person runs on their own rows (the
-- panel, and the public reporter pastaudit.mjs, which prints its counts
-- only). Nothing here resends, amends or withdraws any application.
-- ============================================================================

set lock_timeout = '5s';

create table if not exists public.past_application_audit (
  user_id uuid not null default public.app_uid() references auth.users (id) on delete cascade,
  job_id uuid not null,
  company text,
  title text,
  sent_at timestamptz,
  sent_state text not null check (sent_state in ('sent', 'uncertain')),
  evidence text not null check (evidence in ('linked', 'possible')),
  basis text[] not null default '{}',
  facts text[] not null default '{}',
  answers jsonb not null default '[]'::jsonb,
  reviewed_at timestamptz,
  built_at timestamptz not null default now(),
  primary key (user_id, job_id)
);
comment on table public.past_application_audit is
  'Private to each person: applications already sent that may have rested on a default fact they never confirmed, or an answer they never gave. Read by the panel; never printed.';

alter table public.past_application_audit enable row level security;
drop policy if exists own_rows_read on public.past_application_audit;
create policy own_rows_read on public.past_application_audit for select to authenticated
  using (user_id = (select public.app_uid()) and (select public.is_active_member()));
drop policy if exists own_rows_mark on public.past_application_audit;
create policy own_rows_mark on public.past_application_audit for update to authenticated
  using (user_id = (select public.app_uid()) and (select public.is_active_member()))
  with check (user_id = (select public.app_uid()) and (select public.is_active_member()));
revoke all on public.past_application_audit from anon, authenticated;
grant select on public.past_application_audit to authenticated;
grant update (reviewed_at) on public.past_application_audit to authenticated;
grant all on public.past_application_audit to service_role;

-- The audit, rebuilt from the person's own rows: who calls it is whose it is.
-- Returns counts only.
create or replace function public.audit_past_applications()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := public.app_uid();
  p jsonb;
  j record;
  a record;
  pair text[];
  f text;
  v text;
  age integer;
  k_free text;
  k_firm text;
  st text;
  facts text[];
  basis text[];
  ans jsonb;
  linked boolean;
  sent integer := 0;
  rows integer := 0;
  n_linked integer := 0;
  n_possible integer := 0;
  by_basis jsonb := '{}'::jsonb;
  b text;
  has_prov boolean;
  has_events boolean;
  firm_at timestamptz;
begin
  if me is null or not public.is_active_member() then
    return jsonb_build_object('error', 'not signed in');
  end if;
  select to_jsonb(x) into p from public.profile x where x.user_id = me limit 1;
  has_prov := exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'answers' and column_name = 'provenance');
  has_events := to_regclass('public.job_events') is not null;

  if to_regclass('pg_temp.audit_answers') is null then
    create temporary table audit_answers (
      question text, answer text, provenance text, used_at timestamptz, made_at timestamptz, k_free text, kind text
    ) on commit drop;
  end if;
  truncate audit_answers;
  -- The saved answers that were not the person's, and what each is.
  for a in execute
    'select a.question, a.q_key, a.answer, a.generated, a.last_used, a.created_at'
    || case when has_prov then ', a.provenance' else ', null::text as provenance' end
    || ' from public.answers a where a.user_id = $1 and btrim(coalesce(a.answer, '''')) <> '''''
    || ' and (a.confirmed is true or a.generated is true)'
    using me
  loop
    v := coalesce(a.provenance, case when a.generated is true then 'assumed' when btrim(coalesce(a.question, '')) ~* '^about you:' then 'person' else 'legacy' end);
    continue when v = 'person';
    k_free := public.question_key(coalesce(nullif(a.question, ''), a.q_key), '');
    st := public.question_statement(k_free);
    b := case
      when st is not null then 'removed_rule:' || st
      when public.question_person_topic(k_free) then 'removed_rule:person_topic'
      when k_free ~ '\y(previously|ever|currently) (worked|employed|been employed)\y' then 'removed_rule:resume_complete'
      when public.question_profile_field(k_free) in ('work_authorized', 'needs_sponsorship', 'over_18', 'can_background_check', 'veteran_status', 'willing_to_relocate', 'earliest_start', 'country')
        then 'default_fact:' || public.question_profile_field(k_free)
      when v = 'rule' then null
      else v || '_answer'
    end;
    continue when b is null;
    insert into audit_answers values (coalesce(nullif(a.question, ''), a.q_key), left(a.answer, 300), v, a.last_used, a.created_at, k_free, b);
  end loop;

  if to_regclass('pg_temp.audit_seen') is null then
    create temporary table audit_seen (job_id uuid primary key) on commit drop;
  end if;
  truncate audit_seen;
  for j in
    select jb.id, jb.company, jb.title,
           coalesce(jb.applied_at, jb.submitted_at, jb.updated_at) as sent_at,
           case when jb.applied_at is not null or jb.confirmed_at is not null then 'sent' else 'uncertain' end as sent_state
      from public.jobs jb
     where jb.user_id = me
       and (jb.applied_at is not null or jb.submitted_at is not null or jb.help_reason = 'unconfirmed' or jb.send_hold is not null)
  loop
    sent := sent + 1;
    facts := '{}';
    basis := '{}';
    linked := false;
    -- The default facts at their default, not confirmed when this was sent.
    if p is not null then
      foreach pair slice 1 in array array[
        ['work_authorized', 'Yes'], ['needs_sponsorship', 'No'], ['over_18', 'Yes'], ['can_background_check', 'Yes'],
        ['veteran_status', 'I am not a protected veteran'], ['willing_to_relocate', 'No'], ['earliest_start', 'Immediately'],
        ['country', 'United States']] loop
        f := pair[1];
        v := nullif(btrim(p ->> f), '');
        continue when v is null or v <> pair[2];
        continue when exists (select 1 from public.review_marks r
                               where r.user_id = me and r.item = 'fact:' || f and r.state = 'confirmed'
                                 and btrim(coalesce(r.value, '')) = v and r.at <= j.sent_at);
        if f = 'over_18' then
          age := public.age_from(p ->> 'date_of_birth');
          continue when age is not null and age >= 18;
        end if;
        continue when f in ('work_authorized', 'needs_sponsorship') and btrim(coalesce(p ->> 'citizenship', '')) ~* '^(united states|usa?$|u\.s\.?)';
        continue when f = 'country' and public.us_state(p ->> 'state');
        facts := facts || f;
        basis := basis || ('default_fact:' || f);
      end loop;
    end if;
    -- The answers that were not the person's: naming this employer, or
    -- used within the minutes this was sent.
    ans := '[]'::jsonb;
    k_firm := public.question_firm(j.company);
    for a in
      select * from audit_answers x
       where (x.made_at is null or x.made_at <= j.sent_at + interval '1 day')
         and ((case when length(k_firm) >= 3 and strpos(lower(x.question), split_part(k_firm, ' ', 1)) > 0
                    then strpos(public.question_key(x.question, j.company), 'this employer') > 0 and strpos(x.k_free, 'this employer') = 0
                    else false end)
              or (x.used_at is not null and x.used_at between j.sent_at - interval '45 minutes' and j.sent_at + interval '15 minutes'))
    loop
      linked := true;
      ans := ans || jsonb_build_array(jsonb_build_object('question', a.question, 'answer', a.answer, 'provenance', a.provenance, 'usedAt', a.used_at, 'kind', a.kind));
      if not (a.kind = any(basis)) then
        basis := basis || a.kind;
      end if;
    end loop;
    continue when cardinality(basis) = 0;
    rows := rows + 1;
    if linked then n_linked := n_linked + 1; else n_possible := n_possible + 1; end if;
    foreach b in array basis loop
      by_basis := jsonb_set(by_basis, array[b], to_jsonb(coalesce((by_basis ->> b)::integer, 0) + 1));
    end loop;
    insert into audit_seen values (j.id) on conflict do nothing;
    insert into public.past_application_audit (user_id, job_id, company, title, sent_at, sent_state, evidence, basis, facts, answers, built_at)
    values (me, j.id, j.company, j.title, j.sent_at, j.sent_state, case when linked then 'linked' else 'possible' end, basis, facts, ans, now())
    on conflict (user_id, job_id) do update
      set company = excluded.company, title = excluded.title, sent_at = excluded.sent_at, sent_state = excluded.sent_state,
          evidence = excluded.evidence, basis = excluded.basis, facts = excluded.facts, answers = excluded.answers,
          built_at = excluded.built_at;
  end loop;
  -- What no longer rests on anything (a fact confirmed before it was sent,
  -- an answer since said by the person) leaves the list, unless the person
  -- already looked at it.
  delete from public.past_application_audit x
   where x.user_id = me and x.reviewed_at is null
     and not exists (select 1 from audit_seen s where s.job_id = x.job_id);
  return jsonb_build_object(
    'sent', sent,
    'rows', rows,
    'linked', n_linked,
    'possible', n_possible,
    'reviewed', (select count(*) from public.past_application_audit x where x.user_id = me and x.reviewed_at is not null),
    'byBasis', by_basis);
end;
$$;
revoke all on function public.audit_past_applications() from public, anon;
grant execute on function public.audit_past_applications() to authenticated, service_role;
