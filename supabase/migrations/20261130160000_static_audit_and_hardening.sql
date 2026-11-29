-- Corrective migration (29 Nov 2026): the security finding on
-- audit_past_applications, and the same review applied to every function.
--
-- The finding: "the function audit_past_applications runs database commands
-- it assembles from stored rows, and any signed-in user can call it".
--
-- What was there (migration 20261129172000): one dynamic statement
-- (FOR ... IN EXECUTE) whose text was put together from fixed pieces and one
-- catalogue check (does answers.provenance exist), with the person's id
-- passed as a bound parameter; and two temporary tables made inside a
-- SECURITY DEFINER function whose search_path did not put pg_temp last. No
-- stored value was ever part of the statement's text, so no stored row could
-- change what ran (loadtest/dbsec.test.sql shows this on the old function and
-- on this one, with hostile values in every column it reads). The pattern
-- itself is what a reviewer cannot be asked to trust, so it is gone:
--
--   1. audit_past_applications: static SQL only. No EXECUTE, no temporary
--      table (the working lists are held in variables), search_path empty
--      with every object named by its schema. Same result, row for row
--      (loadtest/pastaudit.test.sql passes unchanged). Callable by signed-in
--      people only; it works on public.app_uid()'s rows and refuses anyone
--      who is not an active member, as before.
--   2. reconsider_posting: its one dynamic statement (a fixed string with a
--      bound parameter) made static, and scoped to the person as well.
--   3. Every SECURITY DEFINER function in public: pg_temp put last in its
--      search_path, so no temporary object can stand in for a table or type
--      it names. (None was reachable: PostgREST gives no way to create one.
--      This closes it by rule.)
--   4. Grants no one needs: app_uid_or_owner(), request_access(text) and
--      schema_report() are no longer executable by anonymous visitors.
--      app_uid_or_owner() gave an anonymous caller the owner's id.
--   5. archive_path_locked(text): answers only the owner; anyone else is
--      told "locked", which is the refusing answer in the two storage
--      policies that ask it.
--
-- Structure and grants only: no row is read, changed or moved by applying
-- this. loadtest/dbsec.test.sql then holds every function to these rules.

set lock_timeout = '5s';

-- 1. The private audit, static.
create or replace function public.audit_past_applications()
returns jsonb
language plpgsql
security definer
set search_path = ''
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
$$;
revoke all on function public.audit_past_applications() from public, anon;
grant execute on function public.audit_past_applications() to authenticated, service_role;

-- 2. The deliberate reconsideration (migration 20261129171000), its one
-- dynamic statement made static and scoped to the person.
create or replace function public.reconsider_posting(p_job uuid, p_confirm boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  me uuid := public.app_uid();
  j record;
  uncertain boolean;
  linked integer := 0;
  loose integer := 0;
  pressed timestamptz;
  firm text;
  word text;
  info jsonb;
begin
  if me is null or p_job is null or not public.is_active_member() then
    return jsonb_build_object('state', 'gone');
  end if;
  -- The same lock as claim_next_job and begin_submit.
  perform pg_advisory_xact_lock(20261129, hashtext(me::text));
  select * into j from public.jobs where id = p_job and user_id = me for update;
  if not found then
    return jsonb_build_object('state', 'gone');
  end if;
  if j.applied_at is not null or j.confirmed_at is not null or j.status in ('applied', 'interview', 'offer', 'rejected') then
    return jsonb_build_object('state', 'refused', 'reason', 'sent');
  end if;
  if j.status in ('queued', 'applying') then
    return jsonb_build_object('state', 'refused', 'reason', j.status);
  end if;
  uncertain := j.send_hold is not null or j.submitted_at is not null
    or j.help_reason in ('unconfirmed', 'interrupted', 'submitting')
    or public.note_says_pressed(j.last_error);
  -- What the employer said: confirmations linked to this posting, and
  -- those from its employer linked to none (matched by the employer's name).
  select count(*) into linked from public.emails e
   where e.user_id = me and e.job_id = p_job and e.direction = 'in' and e.category = 'confirmation';
  firm := public.question_firm(j.company);
  word := split_part(firm, ' ', 1);
  if length(word) >= 3 then
    select count(*) into loose from public.emails e
     where e.user_id = me and e.job_id is null and e.direction = 'in' and e.category = 'confirmation'
       and strpos(lower(coalesce(e.from_addr, '') || ' ' || coalesce(e.subject, '') || ' ' || coalesce(e.snippet, '')), word) > 0;
  end if;
  pressed := j.submitted_at;
  if pressed is null and to_regclass('public.job_events') is not null then
    select min(ev.at) into pressed from public.job_events ev where ev.job_id = p_job and ev.user_id = me and ev.kind = 'submitting';
  end if;
  info := jsonb_build_object(
    'uncertain', uncertain,
    'held', j.send_hold is not null,
    'helpReason', j.help_reason,
    'pressedAt', pressed,
    'confirmationsForPosting', linked,
    'confirmationsFromEmployer', loose);
  if uncertain and p_confirm is not true then
    return info || jsonb_build_object('state', 'warning');
  end if;
  insert into public.posting_reconsiderations (user_id, job_id, uncertain, before_status, before_help_reason, before_note, submitted_at,
                                               confirmations_for_posting, confirmations_from_employer)
  values (me, p_job, uncertain, j.status, j.help_reason, left(j.last_error, 600), pressed, linked, loose);
  perform set_config('app.release_hold', 'on', true);
  update public.jobs
     set status = 'queued', help_reason = null, attempts = 0,
         submitted_at = null, send_hold = null, send_hold_at = null,
         last_error = case when uncertain
                           then 'Offered again by the person, after the warning that it may have been sent before.'
                           else last_error end,
         updated_at = now()
   where id = p_job and user_id = me;
  perform set_config('app.release_hold', 'off', true);
  return info || jsonb_build_object('state', 'requeued');
end;
$function$;

revoke all on function public.reconsider_posting(uuid, boolean) from public, anon;
grant execute on function public.reconsider_posting(uuid, boolean) to authenticated, service_role;

-- 3. pg_temp last in the search_path of every SECURITY DEFINER function in
-- public that names one: a temporary object can then never stand in for a
-- table or type such a function refers to. (An empty search_path is left
-- as it is: everything there is named by its schema.) The names come from
-- the catalogue's own identifiers (regprocedure), never from a row.
do $$
declare
  fn record;
  cur text;
begin
  for fn in
    select p.oid::regprocedure as sig,
           (select substring(c from 13) from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%') as path
      from pg_proc p
     where p.pronamespace = 'public'::regnamespace and p.prosecdef and p.prokind in ('f', 'p')
       and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
  loop
    cur := coalesce(fn.path, '');
    continue when cur = '' or cur = '""' or cur ~* '\mpg_temp\M';
    execute format('alter function %s set search_path = %s, pg_temp', fn.sig, cur);
  end loop;
end $$;

-- 4. Grants no anonymous visitor needs.
revoke all on function public.app_uid_or_owner() from public, anon;
grant execute on function public.app_uid_or_owner() to authenticated, service_role;
revoke all on function public.request_access(text) from public, anon;
grant execute on function public.request_access(text) to authenticated, service_role;
revoke all on function public.schema_report() from public, anon;
grant execute on function public.schema_report() to authenticated, service_role;

-- 5. Whether an archive path is locked is the owner's to ask. Anyone else
-- is told it is, which refuses in both storage policies that ask.
create or replace function public.archive_path_locked(p_path text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case when not public.is_app_owner() then true
    else exists (select 1 from public.archive_ledger l where l.path = p_path and l.state in ('removing', 'removed'))
      or exists (select 1 from public.archive_packs p where p.path = p_path) end
$$;
revoke all on function public.archive_path_locked(text) from public, anon;
grant execute on function public.archive_path_locked(text) to authenticated, service_role;
