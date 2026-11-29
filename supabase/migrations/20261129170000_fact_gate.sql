-- ============================================================================
-- A default fact nobody confirmed is not on file; four statements one
-- answer settles; questions only the person answers.
--
-- The profile's columns have defaults that claim something (work
-- authorised "Yes", no sponsorship, over 18 "Yes", passes a background
-- check "Yes", not a protected veteran, not relocating, starts
-- immediately, lives in the United States). The applier no longer sends
-- one the person never confirmed (factgate.mjs): a form that asks it waits
-- for them, parked "incomplete" on the fact's own question, and every
-- other form goes on. The database's reading of a parked posting, used
-- when the person saves an answer to send back what it settles
-- (questionnaire_reconsider, migrations 20261129050000 and 130000), is
-- brought in line:
--
--  - profile_held_facts(uid): the facts held. A fact is the person's own
--    where it differs from its default, or is confirmed at its present
--    value (review_marks "fact:..."), or what they said implies it (an
--    adult date of birth: over 18; a United States citizenship: work
--    authorisation and no sponsorship; a state of the United States as
--    home: the country). As src/lib/review.ts factClass.
--  - profile_verified(uid): the profile with each held fact blank, which
--    is what a parked posting's questions are settled against now: a
--    question the applier answers from a held fact is not settled by it.
--  - question_profile_field: the three facts no form's wording names, in
--    the words the applier writes for them ("Veteran status", "When could
--    you start a new job?", "Country you live in").
--  - question_statement(k): the statement a question is one wording of:
--    terminated, restrictive_agreement, debarment (each asked the adverse
--    way round: a "No" from the person settles every wording "No"; a "Yes"
--    settles none, each wording then goes to them) and resume_complete
--    (the resume lists every employer: settles "have you worked for this
--    employer" where the resume does not name the employer). The rules
--    that answered these "No" for everybody are gone (docs/DEFAULTS.md).
--  - question_person_topic(k): relatives, household, a conflict of
--    interest, a financial interest, an earlier application or interview:
--    the person's, once per wording.
--  - A saved answer the person did not say (answers.provenance not
--    "person") to a question of a statement, of a person-only topic, or of
--    a held fact settles nothing: the applier does not use it either.
--  - questionnaire_reconsider never sends back a posting held at the
--    database level (jobs.send_hold, 20261129171000; the column is made
--    here too where that one is not yet in place).
--  - review_marks: a fact or a statement confirmed sends back, at once,
--    each of that person's parked postings it settles where nothing else
--    they stopped on still waits (questionnaire_reconsider). The profile's
--    own trigger now also watches the three facts above.
--
-- Each reading is a copy of the engine's (factgate.mjs) and the panel's
-- (src/lib/questionnaire.ts, src/lib/review.ts), held to one list of
-- examples (loadtest/question-keys.json; loadtest/factgate.test.sql).
--
-- Needs 20261129110000 (review_marks, answers.provenance). Functions and
-- triggers only: no row changes on applying this, and no posting moves
-- until the person next saves an answer or confirms something.
-- ============================================================================

set lock_timeout = '5s';

-- Written by 20261129171000 (the hold on uncertain sends); here too, so the
-- questionnaire below stands on a database that has not had that one yet.
alter table public.jobs add column if not exists send_hold text;
alter table public.jobs add column if not exists send_hold_at timestamptz;

-- An age from a date of birth as the profile keeps it (MM/DD/YYYY or
-- YYYY-MM-DD), or null. As eligibility.mjs ageFrom.
create or replace function public.age_from(dob text)
returns integer
language plpgsql
stable
set search_path = public
as $$
declare
  m text[];
  y integer;
  mo integer;
  d integer;
  born date;
begin
  m := regexp_match(btrim(coalesce(dob, '')), '^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$');
  if m is not null then
    y := m[3]::integer; mo := m[1]::integer; d := m[2]::integer;
  else
    m := regexp_match(btrim(coalesce(dob, '')), '^(\d{4})-(\d{1,2})-(\d{1,2})$');
    if m is null then
      return null;
    end if;
    y := m[1]::integer; mo := m[2]::integer; d := m[3]::integer;
  end if;
  if y < 1900 or mo < 1 or mo > 12 or d < 1 or d > 31 then
    return null;
  end if;
  begin
    born := make_date(y, mo, d);
  exception when others then
    return null;
  end;
  if born > current_date then
    return null;
  end if;
  return extract(year from age(current_date, born))::integer;
end;
$$;

-- Whether a state on file is one of the United States (or the District).
create or replace function public.us_state(s text)
returns boolean
language sql
immutable
parallel safe
set search_path = public
as $$
  select upper(btrim(coalesce(s, ''))) = any (string_to_array('AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY DC', ' '))
      or lower(regexp_replace(btrim(coalesce(s, '')), '\s+', ' ', 'g')) = any (array['alabama', 'alaska', 'arizona', 'arkansas', 'california', 'colorado', 'connecticut', 'delaware', 'florida', 'georgia', 'hawaii', 'idaho', 'illinois', 'indiana', 'iowa', 'kansas', 'kentucky', 'louisiana', 'maine', 'maryland', 'massachusetts', 'michigan', 'minnesota', 'mississippi', 'missouri', 'montana', 'nebraska', 'nevada', 'new hampshire', 'new jersey', 'new mexico', 'new york', 'north carolina', 'north dakota', 'ohio', 'oklahoma', 'oregon', 'pennsylvania', 'rhode island', 'south carolina', 'south dakota', 'tennessee', 'texas', 'utah', 'vermont', 'virginia', 'washington', 'west virginia', 'wisconsin', 'wyoming', 'district of columbia']);
$$;

-- The facts held for one person's confirmation (factgate.mjs heldFacts).
create or replace function public.profile_held_facts(uid uuid)
returns text[]
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  p jsonb;
  pair text[];
  f text;
  v text;
  a integer;
  held text[] := '{}';
begin
  select to_jsonb(x) into p from public.profile x where x.user_id = uid limit 1;
  if p is null then
    return held;
  end if;
  foreach pair slice 1 in array array[
    ['work_authorized', 'Yes'], ['needs_sponsorship', 'No'], ['over_18', 'Yes'], ['can_background_check', 'Yes'],
    ['veteran_status', 'I am not a protected veteran'], ['willing_to_relocate', 'No'], ['earliest_start', 'Immediately'],
    ['country', 'United States']] loop
    f := pair[1];
    v := nullif(btrim(p ->> f), '');
    continue when v is null or v <> pair[2];
    continue when exists (select 1 from public.review_marks r
                           where r.user_id = uid and r.item = 'fact:' || f and r.state = 'confirmed'
                             and btrim(coalesce(r.value, '')) = v);
    if f = 'over_18' then
      a := public.age_from(p ->> 'date_of_birth');
      continue when a is not null and a >= 18;
    end if;
    continue when f in ('work_authorized', 'needs_sponsorship')
      and btrim(coalesce(p ->> 'citizenship', '')) ~* '^(united states|usa?$|u\.s\.?)';
    continue when f = 'country' and public.us_state(p ->> 'state');
    held := held || f;
  end loop;
  return held;
end;
$$;
revoke all on function public.profile_held_facts(uuid) from public, anon, authenticated;

-- One person's profile as a parked posting's questions are settled against: each held fact blank.
create or replace function public.profile_verified(uid uuid, held text[] default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  p jsonb;
  f text;
begin
  select to_jsonb(x) into p from public.profile x where x.user_id = uid limit 1;
  if p is null then
    return null;
  end if;
  foreach f in array coalesce(held, public.profile_held_facts(uid)) loop
    p := jsonb_set(p, array[f], 'null'::jsonb);
  end loop;
  return p;
end;
$$;
revoke all on function public.profile_verified(uuid, text[]) from public, anon, authenticated;

-- The person's answers to the statements, from their marks: {id: "Yes" | "No"}.
create or replace function public.person_statements(uid uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_object_agg(substr(r.item, 11), case when btrim(r.value) ~* '^y' then 'Yes' else 'No' end), '{}'::jsonb)
    from public.review_marks r
   where r.user_id = uid and r.state = 'confirmed' and r.item like 'statement:%'
     and substr(r.item, 11) in ('terminated', 'restrictive_agreement', 'debarment', 'resume_complete')
     and btrim(coalesce(r.value, '')) ~* '^(yes|no)$';
$$;
revoke all on function public.person_statements(uuid) from public, anon, authenticated;

-- The statement a question (as a question_key, read with its employer) is
-- one wording of, or null. As factgate.mjs statementFor.
create or replace function public.question_statement(k text)
returns text
language plpgsql
immutable
parallel safe
set search_path = public
as $$
declare
  yes_no constant text := '^(have|has|had|were|was|are|is|do|does|did|will|would) (you|there)\y';
begin
  if coalesce(k, '') = '' or k ~ '\y(explain|describe|details?|reason|why|when|where|which|what|list|provide|if so|if yes|please (state|indicate|specify))\y' then
    return null;
  end if;
  -- Most questions name none of these, and are known for that at once.
  if k !~ '(terminat|fired|dismiss|discharg|let go|resign|separated|compete|solicit|covenant|agreement|restrict|prevent|prohibit|limit|debar|exclu|sanction|ofac|suspend|revoke|barred|disqualif|investigat|pending|licensing board|governmental entity|this employer)' then
    return null;
  end if;
  if public.question_compound(k) then
    return null;
  end if;
  if k ~ '^(have|has|had|were|was) you\y'
     and k ~ '\y(terminated|fired|dismissed|discharged|let go|asked to resign|forced to resign|resigned in lieu|involuntarily separated)\y'
     and k !~ '\y(convict\w*|criminal|crime|military|armed forces|dishonorabl\w*|honorabl\w*)\y' then
    return 'terminated';
  end if;
  if k ~ yes_no
     and k ~ '\y(non ?competes?|noncompetes?|non ?solicitations?|nonsolicitations?|non ?solicit|restrictive covenants?|covenants? not to compete|entered into any agreements?|agreements? (that|which) (would|could|might|may) (restrict|prevent|prohibit|limit)|(restrict|prevent|prohibit|limit)s? you from (working|accepting|joining|performing))\y' then
    return 'restrictive_agreement';
  end if;
  if k ~ yes_no
     and k ~ '\y(debar\w*|excluded|exclusion lists?|sanction\w*|ofac|suspended|revoked|barred from|disqualified|investigat\w*|pending (inquiry|investigation|proceedings?)|licensing board|governmental entity)\y'
     and k !~ '\y(school|student|academic|convict\w*|criminal|crime|driver|driving|drivers)\y' then
    return 'debarment';
  end if;
  if k ~ '^(have|did|are|were|do) you (ever |previously |currently |now |ever previously |also )*(been )?(worked|work|working|employed|been employed|interned|done contract work|provided (any )?contract work|worked as an? (contractor|consultant|intern|temporary worker|contingent worker))( (full time|part time|as an? (employee|contractor|intern|consultant)))? (for|at|by|with) this employer$' then
    return 'resume_complete';
  end if;
  return null;
end;
$$;

-- A question only the person answers, once per wording. As factgate.mjs PERSON_TOPIC.
create or replace function public.question_person_topic(k text)
returns boolean
language sql
immutable
parallel safe
set search_path = public
as $$
  select coalesce(k, '') ~ '\y(relatives?|family members?|related to (anyone|an employee|any employee|someone|a current)|immediate family|household|conflicts? of interest|financial interest|previously applied|applied (to|with|at) this employer (before|previously)|previously interviewed|interviewed (with|at) this employer)\y';
$$;

-- Whether a resume names an employer anywhere. As factgate.mjs resumeNames.
create or replace function public.resume_names(resume text, company text)
returns boolean
language plpgsql
immutable
parallel safe
set search_path = public
as $$
declare
  firm text := btrim(regexp_replace(regexp_replace(public.question_key(company, ''), '\y(inc|llc|ltd|corp|corporation|company|co|group|holdings|the)\y', ' ', 'g'), '\s+', ' ', 'g'));
begin
  if length(firm) < 3 then
    return true;
  end if;
  return strpos(' ' || public.question_key(resume, '') || ' ', ' ' || firm || ' ') > 0;
end;
$$;

-- Whether the person's answer to a statement settles a question it covers.
-- As src/lib/questionnaire.ts statementSettles.
create or replace function public.statement_settles(id text, said text, resume text, company text)
returns boolean
language sql
immutable
parallel safe
set search_path = public
as $$
  select case
    when said is null then false
    when id = 'resume_complete' then said = 'Yes' and btrim(coalesce(company, '')) <> '' and not public.resume_names(resume, company)
    else said = 'No'
  end;
$$;

-- Whether a saved answer to this question (a question_key) is one the
-- person alone gives, so that one they did not say settles nothing.
create or replace function public.question_person_only(k text, held text[])
returns boolean
language sql
immutable
parallel safe
set search_path = public
as $$
  select public.question_statement(k) is not null
      or public.question_person_topic(k)
      or coalesce(public.question_profile_field(k) = any (coalesce(held, '{}')), false);
$$;

-- The field a question names (20261129080000), and the three facts no
-- form's wording names, in the applier's own words for them.
create or replace function public.question_profile_field_named(k text)
returns text
language plpgsql
immutable
parallel safe
set search_path = public
as $$
declare
  age integer;
  student constant text := '\y[fj] ?1\y.{0,60}\ystatus\y|\ystatus\y.{0,30}\y[fj] ?1\y|\y(student|exchange visitor) visa\y|\y[fj] ?1 (visa|student)\y';
begin
  if k = 'veteran status' then return 'veteran_status'; end if;
  if k = 'when could you start a new job' then return 'earliest_start'; end if;
  if k = 'country you live in' then return 'country'; end if;
  -- Most questions name none of these, and are known for that at once.
  if coalesce(k, '') !~ '1[4-9]|2[0-5]|legal working age|citizen|[fj] ?1|status|visa|sponsor|h ?1b|work permit|authoriz|eligible to work|right to work|permitted to work|entitled to work|permission to work|salary|compensation|pay|experience|degree|education|highest level|background|drug|relocat' then
    return null;
  end if;
  -- An age, where that is all it asks.
  age := public.question_age(k);
  if age is not null then
    if btrim(regexp_replace(k, '\y(are|you|at|least|over|older|than|the|age|of|years|year|old|or|and|above|up|aged|minimum|is|your|i|am|legally|under|younger|below|less|1[4-9]|2[0-5])\y|\+', '', 'g')) <> '' then
      return null;
    end if;
    return case when abs(age) = 18 then 'over_18' else 'date_of_birth' end;
  end if;
  if k ~ '\ylegal working age\y' then return 'over_18'; end if;
  -- The record's work authorisation, sponsorship and citizenship are for
  -- work in the United States.
  if k ~ '\ycitizen' or k ~ student then
    return case when public.question_other_country(k) then null else 'citizenship' end;
  end if;
  if k ~ '\ysponsor|\yvisa\y|\yh ?1b\y|\ywork permit\y' then
    return case when public.question_other_country(k) then null else 'needs_sponsorship' end;
  end if;
  if k ~ 'authorized to work|work authorization|legal authorization|authorization to work|eligible to work|right to work|permitted to work|entitled to work|permission to work' then
    return case when public.question_other_country(k) then null else 'work_authorized' end;
  end if;
  if k ~ '\y(salary|compensation|pay)\y.{0,60}\y(expect|expecting|expectation|looking for|seeking|require|desire|want)|\y(expect|desired|required|target|anticipated)\w*\s+(annual |base |total |yearly )*(salary|compensation|pay)\y' then return 'salary_expectation'; end if;
  if k ~ '^(how many |total |overall )*years( of)?( total| professional| work| relevant| overall)* experience( do you have)?( in total| total| overall)?$' then return 'years_experience'; end if;
  if k ~ '\y(degree|education level|highest level)\y' and k !~ '\ygpa\y|grade point' and k !~ '^(have|has|do|did|are|were) you\y' then return 'education_level'; end if;
  if k ~ 'background check|drug screen|drug test' then return 'can_background_check'; end if;
  if k ~ '\yrelocat' then return 'willing_to_relocate'; end if;
  return null;
end;
$$;

revoke all on function public.age_from(text) from public, anon;
revoke all on function public.us_state(text) from public, anon;
revoke all on function public.question_statement(text) from public, anon;
revoke all on function public.question_person_topic(text) from public, anon;
revoke all on function public.resume_names(text, text) from public, anon;
revoke all on function public.statement_settles(text, text, text, text) from public, anon;
revoke all on function public.question_person_only(text, text[]) from public, anon;
revoke all on function public.question_profile_field_named(text) from public, anon;
grant execute on function public.age_from(text), public.us_state(text), public.question_statement(text),
  public.question_person_topic(text), public.resume_names(text, text), public.statement_settles(text, text, text, text),
  public.question_person_only(text, text[]), public.question_profile_field_named(text) to authenticated, service_role;

-- questionnaire_reconsider (20261129130000), against the profile as it may
-- be answered from: the held facts blank; a question a statement covers is
-- settled by the person's answer to it; an answer the person did not say
-- to a question only they answer settles nothing. `fields` may name a
-- statement as "statement:<id>".
create or replace function public.questionnaire_reconsider(uid uuid, said text[], fields text[])
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  held text[];
  p jsonb;
  st jsonb;
  j record;
  s record;
  k text;
  f text;
  stm text;
  firm text;
  word text;
  said_free text[];
  said_keys text[];
  given_free text[];
  given_text text;
  given text[];
  hit boolean;
  holds boolean;
  moved integer := 0;
begin
  if uid is null then
    return 0;
  end if;
  held := public.profile_held_facts(uid);
  p := public.profile_verified(uid, held);
  st := public.person_statements(uid);
  -- The question just answered, and every confirmed answer that may settle
  -- a question, each read once with no employer; read again with a
  -- posting's employer only where it names that employer.
  select coalesce(array_agg(distinct public.question_key(q, '')), '{}') into said_free
    from unnest(coalesce(said, '{}')) as q where coalesce(q, '') <> '';
  select coalesce(array_agg(distinct v.kk), '{}') into given_free
    from public.answers a,
         lateral (values (public.question_key(a.question, '')), (public.question_key(a.q_key, ''))) as v(kk)
   where a.user_id = uid and a.confirmed is true and btrim(a.answer) <> '' and v.kk <> ''
     and (a.provenance = 'person' or (a.provenance is null and btrim(coalesce(a.question, '')) ~* '^about you:')
          or not public.question_person_only(v.kk, held));
  select coalesce(string_agg(lower(coalesce(a.question, '') || ' ' || a.q_key), ' | '), '') into given_text
    from public.answers a
   where a.user_id = uid and a.confirmed is true and btrim(a.answer) <> '';
  for j in
    select jb.id, jb.company, jb.last_error
      from public.jobs jb
     where jb.user_id = uid
       and jb.status = 'needs_help'
       and jb.help_reason = 'incomplete'
       and jb.applied_at is null
       and jb.confirmed_at is null
       and jb.confirm_state is null
       and jb.last_error is not null
       -- Nothing whose Submit was, or may have been, pressed, nor one held.
       and jb.submitted_at is null
       and jb.send_hold is null
       and not public.note_says_pressed(jb.last_error)
       for update skip locked
  loop
    firm := public.question_firm(j.company);
    said_keys := said_free;
    given := null;
    if length(firm) >= 3 then
      word := split_part(firm, ' ', 1);
      select said_keys || coalesce(array_agg(public.question_key(q, j.company)), '{}') into said_keys
        from unnest(coalesce(said, '{}')) as q where strpos(lower(coalesce(q, '')), word) > 0;
    end if;
    hit := false;
    holds := false;
    for s in select * from public.question_stops(j.last_error) loop
      if not public.question_for_person(s.item) then
        continue;
      end if;
      k := public.question_key(s.item, j.company);
      if k = '' then
        continue;
      end if;
      f := public.question_profile_field(k);
      stm := case when f is null then public.question_statement(k) end;
      -- One wording of a statement the person's answer settles.
      if stm is not null and public.statement_settles(stm, st ->> stm, p ->> 'resume_text', j.company) then
        if ('statement:' || stm) = any(coalesce(fields, '{}')) then
          hit := true;
        end if;
        continue;
      end if;
      if (f is not null and f = any(coalesce(fields, '{}')) and not (f = any(held)))
         or k = any(said_keys)
         or (s.cut and exists (select 1 from unnest(said_keys) as sk where public.question_key_matches(k, true, sk))) then
        hit := true;
        continue;
      end if;
      -- Another question on the same form: answered on the record as it
      -- may be answered from, or by a confirmed answer in any writing, or
      -- it still holds the posting.
      if f is not null and public.question_settled_on_file(k, f, p) then
        continue;
      end if;
      if given is null then
        given := given_free;
        if length(firm) >= 3 and strpos(given_text, word) > 0 then
          select given || coalesce(array_agg(v.kk), '{}') into given
            from public.answers a,
                 lateral (values (public.question_key(a.question, j.company)), (public.question_key(a.q_key, j.company))) as v(kk)
           where a.user_id = uid and a.confirmed is true and btrim(a.answer) <> ''
             and strpos(lower(coalesce(a.question, '') || ' ' || a.q_key), word) > 0
             and (a.provenance = 'person' or (a.provenance is null and btrim(coalesce(a.question, '')) ~* '^about you:')
                  or not public.question_person_only(v.kk, held));
        end if;
      end if;
      if k = any(given) or (s.cut and exists (select 1 from unnest(given) as g where public.question_key_matches(k, true, g))) then
        continue;
      end if;
      holds := true;
      exit;
    end loop;
    if hit and not holds then
      update public.jobs
         set status = 'queued', help_reason = null, attempts = 0, updated_at = now()
       where id = j.id and status = 'needs_help' and help_reason = 'incomplete' and submitted_at is null;
      if found then
        moved := moved + 1;
      end if;
    end if;
  end loop;
  return moved;
end;
$$;
revoke all on function public.questionnaire_reconsider(uuid, text[], text[]) from public, anon, authenticated;

-- One of the profile's own facts saved, or changed: the ten of
-- 20261129050000 and the three the applier now names as themselves. A
-- default fact the person changed is marked confirmed at its new value
-- (review_marks), so that setting one back to its default in Settings is
-- the person's word too; the review's own confirmations write the same.
create or replace function public.questionnaire_profile_saved()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  o jsonb := to_jsonb(old);
  n jsonb := to_jsonb(new);
  f text;
  changed text[] := '{}';
begin
  foreach f in array array['citizenship', 'date_of_birth', 'over_18', 'needs_sponsorship', 'work_authorized',
                           'salary_expectation', 'years_experience', 'education_level', 'can_background_check', 'willing_to_relocate',
                           'veteran_status', 'earliest_start', 'country'] loop
    if nullif(btrim(n ->> f), '') is not null and (n ->> f) is distinct from (o ->> f) then
      changed := changed || f;
      -- Only the person's own pages write these columns: a fact they
      -- changed is theirs, at the value they chose, even where that is the
      -- column's default (set back to "Yes" in Settings).
      if f in ('work_authorized', 'needs_sponsorship', 'over_18', 'can_background_check', 'veteran_status',
               'willing_to_relocate', 'earliest_start', 'country') then
        insert into public.review_marks (user_id, item, state, value, at)
        values (new.user_id, 'fact:' || f, 'confirmed', left(btrim(n ->> f), 1000), now())
        on conflict (user_id, item) do update set state = 'confirmed', value = excluded.value, at = excluded.at;
      end if;
    end if;
  end loop;
  if cardinality(changed) > 0 then
    perform public.questionnaire_reconsider(new.user_id, null, changed);
  end if;
  return null;
end;
$$;
revoke all on function public.questionnaire_profile_saved() from public, anon, authenticated;

-- A fact or a statement confirmed in the review (or the questionnaire).
create or replace function public.review_marks_confirmed()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.state = 'confirmed'
     and (tg_op = 'INSERT' or old.state is distinct from new.state or old.value is distinct from new.value) then
    if new.item like 'fact:%' then
      perform public.questionnaire_reconsider(new.user_id, null, array[substr(new.item, 6)]);
    elsif new.item like 'statement:%' then
      perform public.questionnaire_reconsider(new.user_id, null, array[new.item]);
    end if;
  end if;
  return null;
end;
$$;
revoke all on function public.review_marks_confirmed() from public, anon, authenticated;

drop trigger if exists trg_review_marks_confirmed on public.review_marks;
create trigger trg_review_marks_confirmed after insert or update of state, value on public.review_marks
  for each row execute function public.review_marks_confirmed();

-- A confirmed answer saved or changed (20261129050000), and now also one
-- the person confirmed as it stands (provenance set to "person") to a
-- question only they answer: there, an answer nobody could say who gave
-- settled nothing, and the person saying it is what settles it. (Any other
-- answer confirmed as it stood settled its questions already.)
create or replace function public.questionnaire_answer_saved()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.confirmed is true and btrim(coalesce(new.answer, '')) <> ''
     and (tg_op = 'INSERT' or old.confirmed is distinct from true or old.answer is distinct from new.answer
          or old.question is distinct from new.question or old.q_key is distinct from new.q_key
          or (new.provenance = 'person' and old.provenance is distinct from 'person'
              and public.question_person_only(public.question_key(coalesce(nullif(new.question, ''), new.q_key), ''),
                                              public.profile_held_facts(new.user_id)))) then
    perform public.questionnaire_reconsider(new.user_id, array[new.question, new.q_key], null);
  end if;
  return null;
end;
$$;
revoke all on function public.questionnaire_answer_saved() from public, anon, authenticated;

drop trigger if exists trg_questionnaire_answer_saved on public.answers;
create trigger trg_questionnaire_answer_saved after insert or update of answer, confirmed, question, q_key, provenance on public.answers
  for each row execute function public.questionnaire_answer_saved();
