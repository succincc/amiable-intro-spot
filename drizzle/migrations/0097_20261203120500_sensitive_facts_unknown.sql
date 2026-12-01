-- ============================================================================
-- Sensitive facts are unknown until the person says them (the owner's
-- decisions 4 and 4b of 1 Dec 2026).
--
-- These profile columns were created with a value already in them, so a new
-- account said things about the person that nobody had asked them:
--   work_authorized 'Yes', needs_sponsorship 'No' (4b: never inferred from a
--   place, a resume, an employer, a citizenship or anything else), and the
--   voluntary self-identification: veteran_status 'I am not a protected
--   veteran', disability_status 'I do not wish to answer', gender and
--   race_ethnicity 'Decline to self-identify' (4).
-- From here a new row holds nothing in them (null: "ask the person"), and an
-- existing row holds nothing where the value is still that former default
-- and the person never made it theirs. Citizenship, hispanic_latino and the
-- date of birth never had a default and are not touched.
--
-- What makes a value the person's (the review's and selfid.mjs's own rule;
-- provenance.mjs reads the same evidence as user_entered / user_confirmed):
--   - any value other than the former default (only the person's pages
--     write these columns);
--   - the former default confirmed in the review (review_marks
--     'fact:<column>' confirmed at that value; the profile trigger
--     questionnaire_profile_saved writes one whenever the person sets work
--     authorization, sponsorship or the veteran status in Settings, even
--     back to the default);
--   - for self-identification, any standing choice made for the category
--     (review_marks 'selfid:<category>' confirmed);
--   - the person's own answer at that value to a question of that column
--     (answers.provenance = 'person'; for work authorization and sponsorship
--     only a question about the United States: public.question_profile_field,
--     which never maps another country's question to these columns).
-- None of those is touched. setupcount.mjs counts each kind per person.
--
-- profile.facts_at (when the person's facts last changed) is kept as it was
-- for these rows: an assumption withdrawn is not the person changing a fact,
-- and moving it would retire every remembered model answer at once
-- (normalize.mjs withRemembered). The trigger that moves it is paused for
-- this one statement only, inside a single DO block (one statement: all or
-- nothing), and only where it exists. The other profile triggers run: a
-- column cleared to null changes nothing they act on.
--
-- The private audit of past applications (audit_past_applications) flags an
-- application sent while a fact was its unconfirmed default. So that
-- clearing it does not erase that from the person's own audit, the time each
-- default was withdrawn is kept (profile.default_withdrawn, {column: time},
-- written here only) and the audit reads a withdrawn fact as its former
-- default for what was sent before then. The function is 20261130161000's
-- word for word apart from those six lines: static SQL, no temporary table,
-- empty search_path, signed-in active members only, the caller's own rows.
--
-- Idempotent: dropping a default that is gone is a no-op, the column is
-- added only where missing, a second run finds no value at a former default
-- left to clear, and the function is replaced whole.
-- ============================================================================

set lock_timeout = '5s';

alter table public.profile alter column work_authorized drop default;
alter table public.profile alter column needs_sponsorship drop default;
alter table public.profile alter column veteran_status drop default;
alter table public.profile alter column disability_status drop default;
alter table public.profile alter column gender drop default;
alter table public.profile alter column race_ethnicity drop default;
alter table public.profile add column if not exists default_withdrawn jsonb not null default '{}'::jsonb;

do $$
declare
  paused boolean := exists (
    select 1 from pg_catalog.pg_trigger t
     where t.tgrelid = 'public.profile'::regclass and t.tgname = 'trg_profile_facts_at' and not t.tgisinternal);
begin
  if paused then
    alter table public.profile disable trigger trg_profile_facts_at;
  end if;

  with plan as (
    select p.user_id,
      (btrim(coalesce(p.work_authorized, '')) = 'Yes'
        and not exists (select 1 from public.review_marks r where r.user_id = p.user_id and r.state = 'confirmed'
                          and (r.item = 'fact:work_authorized' and btrim(coalesce(r.value, '')) = btrim(p.work_authorized)))
        and not exists (select 1 from public.answers a where a.user_id = p.user_id and a.provenance = 'person'
                          and public.question_profile_field(a.q_key) = 'work_authorized' and btrim(coalesce(a.answer, '')) = btrim(p.work_authorized))) as c_work_authorized,
      (btrim(coalesce(p.needs_sponsorship, '')) = 'No'
        and not exists (select 1 from public.review_marks r where r.user_id = p.user_id and r.state = 'confirmed'
                          and (r.item = 'fact:needs_sponsorship' and btrim(coalesce(r.value, '')) = btrim(p.needs_sponsorship)))
        and not exists (select 1 from public.answers a where a.user_id = p.user_id and a.provenance = 'person'
                          and public.question_profile_field(a.q_key) = 'needs_sponsorship' and btrim(coalesce(a.answer, '')) = btrim(p.needs_sponsorship))) as c_needs_sponsorship,
      (btrim(coalesce(p.veteran_status, '')) = 'I am not a protected veteran'
        and not exists (select 1 from public.review_marks r where r.user_id = p.user_id and r.state = 'confirmed'
                          and (r.item = 'selfid:veteran' or (r.item = 'fact:veteran_status' and btrim(coalesce(r.value, '')) = btrim(p.veteran_status))))
        and not exists (select 1 from public.answers a where a.user_id = p.user_id and a.provenance = 'person'
                          and a.q_key ~* 'veteran' and btrim(coalesce(a.answer, '')) = btrim(p.veteran_status))) as c_veteran_status,
      (btrim(coalesce(p.disability_status, '')) = 'I do not wish to answer'
        and not exists (select 1 from public.review_marks r where r.user_id = p.user_id and r.state = 'confirmed'
                          and (r.item = 'selfid:disability' or (r.item = 'fact:disability_status' and btrim(coalesce(r.value, '')) = btrim(p.disability_status))))
        and not exists (select 1 from public.answers a where a.user_id = p.user_id and a.provenance = 'person'
                          and a.q_key ~* 'disability' and btrim(coalesce(a.answer, '')) = btrim(p.disability_status))) as c_disability_status,
      (btrim(coalesce(p.gender, '')) = 'Decline to self-identify'
        and not exists (select 1 from public.review_marks r where r.user_id = p.user_id and r.state = 'confirmed'
                          and (r.item = 'selfid:gender' or (r.item = 'fact:gender' and btrim(coalesce(r.value, '')) = btrim(p.gender))))
        and not exists (select 1 from public.answers a where a.user_id = p.user_id and a.provenance = 'person'
                          and a.q_key ~* '(gender|\msex\M)' and btrim(coalesce(a.answer, '')) = btrim(p.gender))) as c_gender,
      (btrim(coalesce(p.race_ethnicity, '')) = 'Decline to self-identify'
        and not exists (select 1 from public.review_marks r where r.user_id = p.user_id and r.state = 'confirmed'
                          and (r.item = 'selfid:race' or (r.item = 'fact:race_ethnicity' and btrim(coalesce(r.value, '')) = btrim(p.race_ethnicity))))
        and not exists (select 1 from public.answers a where a.user_id = p.user_id and a.provenance = 'person'
                          and a.q_key ~* '(race|ethnic)' and btrim(coalesce(a.answer, '')) = btrim(p.race_ethnicity))) as c_race_ethnicity
    from public.profile p
  )
  update public.profile p
     set work_authorized = case when plan.c_work_authorized then null else p.work_authorized end,
         needs_sponsorship = case when plan.c_needs_sponsorship then null else p.needs_sponsorship end,
         veteran_status = case when plan.c_veteran_status then null else p.veteran_status end,
         disability_status = case when plan.c_disability_status then null else p.disability_status end,
         gender = case when plan.c_gender then null else p.gender end,
         race_ethnicity = case when plan.c_race_ethnicity then null else p.race_ethnicity end,
         default_withdrawn = p.default_withdrawn || case when plan.c_work_authorized then jsonb_build_object('work_authorized', now()) else '{}'::jsonb end || case when plan.c_needs_sponsorship then jsonb_build_object('needs_sponsorship', now()) else '{}'::jsonb end || case when plan.c_veteran_status then jsonb_build_object('veteran_status', now()) else '{}'::jsonb end || case when plan.c_disability_status then jsonb_build_object('disability_status', now()) else '{}'::jsonb end || case when plan.c_gender then jsonb_build_object('gender', now()) else '{}'::jsonb end || case when plan.c_race_ethnicity then jsonb_build_object('race_ethnicity', now()) else '{}'::jsonb end
    from plan
   where plan.user_id = p.user_id and (plan.c_work_authorized or plan.c_needs_sponsorship or plan.c_veteran_status or plan.c_disability_status or plan.c_gender or plan.c_race_ethnicity);

  if paused then
    alter table public.profile enable trigger trg_profile_facts_at;
  end if;
end $$;

comment on column public.profile.default_withdrawn is
  'When 20261203120500 withdrew each unconfirmed former default ({column: time}); read only by audit_past_applications for what was sent before then.';
comment on column public.profile.work_authorized is
  'Authorized to work in the United States, in the person''s own word: null until they say it (no default since 20261203120500).';
comment on column public.profile.needs_sponsorship is
  'Needs employer sponsorship for U.S. employment authorization, now or later, in the person''s own word: null until they say it.';
comment on column public.profile.veteran_status is
  'Voluntary self-identification: null until the person says it (no default since 20261203120500).';

create or replace function public.audit_past_applications()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  -- The saved answers that were not the person's (what the temporary table
  -- audit_answers held), and the postings seen this pass (audit_seen).
  held jsonb := '[]'::jsonb;
  seen uuid[] := '{}'::uuid[];
begin
  if me is null or not public.is_active_member() then
    return jsonb_build_object('error', 'not signed in');
  end if;
  select to_jsonb(pr) into p from public.profile pr where pr.user_id = me limit 1;

  -- The saved answers that were not the person's, and what each is. The
  -- provenance column is read through the row's own JSON, so the statement
  -- is the same whether or not the column is there.
  for a in
    select an.question, an.q_key, an.answer, an.generated, an.last_used, an.created_at,
           (to_jsonb(an) ->> 'provenance') as provenance
      from public.answers an
     where an.user_id = me
       and btrim(coalesce(an.answer, '')) <> ''
       and (an.confirmed is true or an.generated is true)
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
    held := held || jsonb_build_array(jsonb_build_object(
      'question', coalesce(nullif(a.question, ''), a.q_key), 'answer', left(a.answer, 300), 'provenance', v,
      'used_at', a.last_used, 'made_at', a.created_at, 'k_free', k_free, 'kind', b));
  end loop;

  for j in
    select jb.id, jb.company, jb.title,
           coalesce(jb.applied_at, jb.submitted_at, jb.updated_at) as sent_at,
           case when jb.applied_at is not null or jb.confirmed_at is not null then 'sent' else 'uncertain' end as sent_state
      from public.jobs jb
     where jb.user_id = me
       and (jb.applied_at is not null or jb.submitted_at is not null or jb.help_reason = 'unconfirmed' or jb.send_hold is not null)
       -- Sent by the person themselves (jobs.apply_mode 'by_hand', migration
       -- 20261130170000): nothing of ApplyNow's was typed on it.
       and jb.apply_mode is distinct from 'by_hand'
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
        -- A former default withdrawn unconfirmed (20261203120500): what was
        -- sent before then may still have rested on it.
        if v is null and nullif(p -> 'default_withdrawn' ->> f, '') is not null
           and j.sent_at < (p -> 'default_withdrawn' ->> f)::timestamptz then
          v := pair[2];
        end if;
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
      select h.question, h.answer, h.provenance, h.used_at, h.made_at, h.k_free, h.kind
        from jsonb_to_recordset(held) as h(question text, answer text, provenance text, used_at timestamptz, made_at timestamptz, k_free text, kind text)
       where (h.made_at is null or h.made_at <= j.sent_at + interval '1 day')
         and ((case when length(k_firm) >= 3 and strpos(lower(h.question), split_part(k_firm, ' ', 1)) > 0
                    then strpos(public.question_key(h.question, j.company), 'this employer') > 0 and strpos(h.k_free, 'this employer') = 0
                    else false end)
              or (h.used_at is not null and h.used_at between j.sent_at - interval '45 minutes' and j.sent_at + interval '15 minutes'))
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
    seen := seen || j.id;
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
  delete from public.past_application_audit pa
   where pa.user_id = me and pa.reviewed_at is null
     and not (pa.job_id = any(seen));
  return jsonb_build_object(
    'sent', sent,
    'rows', rows,
    'linked', n_linked,
    'possible', n_possible,
    'reviewed', (select count(*) from public.past_application_audit pa where pa.user_id = me and pa.reviewed_at is not null),
    'byBasis', by_basis);
end;
$function$;

revoke all on function public.audit_past_applications() from public, anon;
grant execute on function public.audit_past_applications() to authenticated, service_role;

notify pgrst, 'reload schema';
