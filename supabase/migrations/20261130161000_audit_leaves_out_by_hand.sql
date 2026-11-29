-- The private audit of past applications leaves out what the person sent
-- themselves (jobs.apply_mode = 'by_hand'): ApplyNow typed nothing on those,
-- so none of them can have rested on an answer ApplyNow assumed. Otherwise
-- the function is the corrected one of migration 20261130160000, word for
-- word: static SQL, no temporary table, empty search_path, signed-in active
-- members only, the caller's own rows. A by-hand row already on somebody's
-- list leaves it at their next look, unless they marked it looked at.
-- Functions and grants only; no row is read or changed by applying this.

set lock_timeout = '5s';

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
