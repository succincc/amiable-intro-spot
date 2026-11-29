-- ============================================================================
-- An answer saved is every posting waiting on it offered again.
--
-- A form that will not go without an answer nothing on file gives is
-- parked as needs_help / "incomplete", and its note names what stopped it
-- ("... Stopped before clicking: Are you 18 or older?; Desired hours (per
-- week)"). Until now a posting came back only when a run of the applier
-- went through the Answers page, and then every parked posting came back,
-- whatever it had stopped on.
--
-- Now, the moment the person saves an answer (a confirmed answers row, or
-- one of the profile's own facts), each of THEIR parked postings whose note
-- names that question goes back to the queue (status queued, help_reason
-- null, attempts 0, its note kept), where nothing else it names still waits
-- on them. Only postings that were never sent: never one applied, in
-- interview, offered or turned down, and never one whose sending is
-- uncertain (help_reason unconfirmed or interrupted stays as it is). A
-- posting another worker has in hand at that instant is left for the
-- applier's own pass.
--
-- How a question is recognised under its several writings is the engine's
-- normalize.mjs questionKey; the copies here (question_key, question_stops,
-- question_profile_field, question_for_person) are held to the engine's and
-- the panel's (src/lib/questionnaire.ts) by one list of examples,
-- loadtest/question-keys.json (loadtest/questionnaire.test.sql).
--
-- Nobody's postings change on applying this: it acts only on the next save.
-- ============================================================================

set lock_timeout = '5s';

-- The employer's name as question_key looks for it: lower case, no "Inc." or "The".
create or replace function public.question_firm(company text)
returns text
language sql
immutable
parallel safe
set search_path = public
as $$
  select btrim(regexp_replace(
    regexp_replace(regexp_replace(lower(coalesce(company, '')), '[^a-z0-9 ]+', ' ', 'g'),
      '\y(inc|llc|ltd|corp|corporation|company|co|group|holdings|the)\y', ' ', 'g'),
    '\s+', ' ', 'g'));
$$;

-- One question under its several writings (normalize.mjs questionKey).
create or replace function public.question_key(q text, company text default '')
returns text
language plpgsql
immutable
parallel safe
set search_path = public
as $$
declare
  t text := regexp_replace(normalize(lower(coalesce(q, '')), NFKD), '[̀-ͯ]', '', 'g');
  firm text := public.question_firm(company);
  pair text[];
begin
  t := regexp_replace(t, '[([]\s*(required|optional|if applicable|select one|choose one|please select|please choose|yes\s*/\s*no|y\s*/\s*n)\s*[])]', ' ', 'g');
  t := regexp_replace(t, '([?*:])\s*(required|mandatory|optional)\s*$', '\1');
  t := regexp_replace(t, '^\s*(required|mandatory|optional)\s*[:*-]\s*', '');
  t := regexp_replace(t, '\*+', ' ', 'g');
  t := regexp_replace(t, '^\s*q(uestion)?\s*\d{1,2}\s*[.):-]\s*', '');
  t := regexp_replace(t, '^\s*\d{1,2}\s*[.)]\s+', '');
  t := replace(t, '&', ' and ');
  t := regexp_replace(t, '[''’]', '', 'g');
  t := btrim(regexp_replace(regexp_replace(t, '[^a-z0-9+ ]+', ' ', 'g'), '\s+', ' ', 'g'));
  t := regexp_replace(t, '^please ', '');
  t := regexp_replace(t, ' (yes or no|yes no|y n)$', '');
  if length(firm) >= 3 then
    t := regexp_replace(t, '\y' || firm || 's?\y', 'this employer', 'g');
  end if;
  t := regexp_replace(t, '\y(this|our) (company|organization|organisation|firm|business)\y', 'this employer', 'g');
  t := regexp_replace(t, 'this employer( (inc|llc|ltd|corp|corporation|co|company|group|holdings))+\y', 'this employer', 'g');
  -- The word lists are gone through only where one of their words is there:
  -- a regular expression made anew for each word is what this costs most.
  if t ~ '\y(authorised|authorisation|organisation|licence|licences|labour|centre|programme|behaviour|favour|honour|e mail)\y' then
  foreach pair slice 1 in array array[
    ['authorised', 'authorized'], ['authorisation', 'authorization'], ['organisation', 'organization'], ['licence', 'license'], ['licences', 'licenses'],
    ['labour', 'labor'], ['centre', 'center'], ['programme', 'program'], ['behaviour', 'behavior'], ['favour', 'favor'], ['honour', 'honor'], ['e mail', 'email']] loop
    t := regexp_replace(t, '\y' || pair[1] || '\y', pair[2], 'g');
  end loop;
  end if;
  t := regexp_replace(t, '\y(the )?(united states of america|united states|u s a|u s|usa)\y', 'us', 'g');
  if t ~ '\y(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty)\y' then
  foreach pair slice 1 in array array[
    ['twenty one', '21'], ['twenty five', '25'],
    ['one', '1'], ['two', '2'], ['three', '3'], ['four', '4'], ['five', '5'], ['six', '6'], ['seven', '7'], ['eight', '8'], ['nine', '9'], ['ten', '10'],
    ['eleven', '11'], ['twelve', '12'], ['thirteen', '13'], ['fourteen', '14'], ['fifteen', '15'], ['sixteen', '16'], ['seventeen', '17'], ['eighteen', '18'],
    ['nineteen', '19'], ['twenty', '20'], ['thirty', '30'], ['forty', '40'], ['fifty', '50']] loop
    t := regexp_replace(t, '\y' || pair[1] || '\y', pair[2], 'g');
  end loop;
  end if;
  return btrim(regexp_replace(t, '\s+', ' ', 'g'));
end;
$$;

-- The questions a parked posting's note says stopped it, in order; cut where
-- an item may have been shortened (a label is kept to 60 characters, the
-- whole note to 300). As src/lib/questionnaire.ts stopItems.
create or replace function public.question_stops(note text)
returns table (n integer, item text, cut boolean)
language plpgsql
immutable
parallel safe
set search_path = public
as $$
declare
  whole text := regexp_replace(coalesce(note, ''), '\s*\[the same again after a retry[^]]*\]\s*$', '', 'i');
  rest text;
  parts text[];
  i integer;
  bare text;
begin
  rest := substring(whole from '(?i)(?:stopped before clicking|refused to move past this screen over|stopped on):\s*(.*)$');
  if rest is null then
    return;
  end if;
  select coalesce(array_agg(x order by o), '{}') into parts
    from (select regexp_replace(p, '^\s+|\s+$', '', 'g') as x, o
            from unnest(string_to_array(rest, ';')) with ordinality as u(p, o)) s
   where x <> '';
  for i in 1 .. coalesce(array_length(parts, 1), 0) loop
    bare := regexp_replace(parts[i], ' \[[^][]*\]?$', '');
    item := regexp_replace(regexp_replace(regexp_replace(bare, '^error-\s*', '', 'i'), '\s+the field .+ is required\y.*$', '', 'i'), '^\s+|\s+$', '', 'g');
    -- A label kept to 60 characters, a pick-one's question to 70, the note to 300.
    cut := length(bare) in (59, 60, 69, 70) or (i = array_length(parts, 1) and length(whole) >= 299);
    n := i;
    if item <> '' then
      return next;
    end if;
  end loop;
end;
$$;

-- Whether a stopped item is a question for the person at all (not the resume,
-- a password, a date of birth, contact details, a form's plumbing).
create or replace function public.question_for_person(item text)
returns boolean
language sql
immutable
parallel safe
set search_path = public
as $$
  select btrim(coalesce(item, '')) <> '' and btrim(item) !~* (
    '^a list would not take the answer|\yresume\y|\ycv\y|cover letter|no file input|\yupload|\yattach|password|passcode|verification code|\ypin\y|social security|\yssn\y|date of birth|birth ?date|birthday|\ydob\y'
    || '|^unnamed (field|choice)$|^(prefix|suffix|title|salutation)\y|^((first|last|middle|full|legal|preferred|given|family) )?name$|^(e-?mail|phone|mobile|telephone|cell)( number| address)?$'
    || '|^((street|home|mailing) )?address( line \d)?$|^(city|state|province|zip|zip code|postal code|country|county)$|^primaryquestionnaire--|^select one required [0-9a-f]{16,}|datesection|^(month|year)\y'
    || '|^(company|role description|degree|overall result|phone device type)$|^if (yes|no|so|applicable),? |^other agency\y|^please (select as appropriate|of the below options)|^note to california residents'
    || '|^[a-z]*[0-9_-][a-z0-9_-]*$|^(text|select|textarea|checkbox|radio|tel|number|date|combobox|search)$');
$$;

create or replace function public.question_age(k text)
returns integer
language plpgsql
immutable
parallel safe
set search_path = public
as $$
-- The age an age question asks about (negative where it asks "under"), or
-- null. As eligibility.mjs ageThreshold, on a question_key.
declare
  n text;
begin
  if coalesce(k, '') !~ '\y(1[4-9]|2[0-5])\y'
     or k ~ '(experience|worked|employment history|in business|in the industry|in this role|of service)' then
    return null;
  end if;
  n := substring(k from '\y(?:under|younger than|below|less than)(?: the age of)? (1[4-9]|2[0-5])\y');
  if n is not null then
    return -(n::integer);
  end if;
  n := coalesce(
    substring(k from '\y(?:at least|over|older than|minimum age(?: of)?|minimum of|age of|aged) (1[4-9]|2[0-5])\y'),
    substring(k from '\y(1[4-9]|2[0-5])(?: years?)?(?: old| of age)? (?:or|and) (?:older|over|above|up)\y'),
    substring(k from '\y(1[4-9]|2[0-5]) ?\+'),
    substring(k from '\y(1[4-9]|2[0-5]) years? (?:old|of age)\y'));
  return n::integer;
end;
$$;

-- The profile field a question (as a question_key) comes from, or null. As
-- src/lib/questionnaire.ts profileFieldFor.
create or replace function public.question_profile_field(k text)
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
  -- Most questions name none of these, and are known for that at once.
  if coalesce(k, '') !~ '1[4-9]|2[0-5]|legal working age|citizen|[fj] ?1|status|visa|sponsor|h ?1b|work permit|authoriz|eligible to work|right to work|salary|compensation|pay|experience|degree|education|highest level|background|drug|relocat' then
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
  if k ~ '\ycitizen' or k ~ student then return 'citizenship'; end if;
  if k ~ '\ysponsor|\yvisa\y|\yh ?1b\y|\ywork permit\y' then
    -- The record's answers are for work in the United States.
    return case when k ~ '\y(canada|canadian|united kingdom|uk|europe|eu|australia|india|mexico)\y' then null else 'needs_sponsorship' end;
  end if;
  if k ~ 'authorized to work|work authorization|legal authorization|authorization to work|eligible to work|right to work' then
    return case when k ~ '\y(canada|canadian|united kingdom|uk|europe|eu|australia|india|mexico)\y' then null else 'work_authorized' end;
  end if;
  if k ~ '\y(salary|compensation|pay)\y.{0,60}\y(expect|expecting|expectation|looking for|seeking|require|desire|want)|\y(expect|desired|required|target|anticipated)\w*\s+(annual |base |total |yearly )*(salary|compensation|pay)\y' then return 'salary_expectation'; end if;
  if k ~ '^(how many |total |overall )*years( of)?( total| professional| work| relevant| overall)* experience( do you have)?( in total| total| overall)?$' then return 'years_experience'; end if;
  if k ~ '\y(degree|education level|highest level)\y' and k !~ '\ygpa\y|grade point' and k !~ '^(have|has|do|did|are|were) you\y' then return 'education_level'; end if;
  if k ~ 'background check|drug screen|drug test' then return 'can_background_check'; end if;
  if k ~ '\yrelocat' then return 'willing_to_relocate'; end if;
  return null;
end;
$$;

-- Whether the record already gives the applier its answer to a question from
-- the field it comes from. As src/lib/questionnaire.ts settledOnFile.
create or replace function public.question_settled_on_file(k text, field text, p jsonb)
returns boolean
language sql
immutable
parallel safe
set search_path = public
as $$
  select case
    when p is null or field is null then false
    when nullif(btrim(p ->> field), '') is null then field = 'over_18' and nullif(btrim(p ->> 'date_of_birth'), '') is not null
    when field = 'citizenship' and k ~ '\y[fj] ?1\y.{0,60}\ystatus\y|\ystatus\y.{0,30}\y[fj] ?1\y|\y(student|exchange visitor) visa\y|\y[fj] ?1 (visa|student)\y'
      then btrim(p ->> field) ~* '^united states'
    else true
  end;
$$;

-- Whether a stop's question (its key, and whether it was cut short) is the
-- question with this key. As src/lib/questionnaire.ts keyMatches.
create or replace function public.question_key_matches(stop_key text, cut boolean, k text)
returns boolean
language sql
immutable
parallel safe
set search_path = public
as $$
  select coalesce(stop_key, '') <> '' and coalesce(k, '') <> '' and (
    stop_key = k
    or (cut and length(regexp_replace(stop_key, ' ?\S*$', '')) >= 30
        and left(k, length(regexp_replace(stop_key, ' ?\S*$', '')) + 1) = regexp_replace(stop_key, ' ?\S*$', '') || ' ')
  );
$$;

revoke all on function public.question_firm(text) from public, anon;
revoke all on function public.question_key(text, text) from public, anon;
revoke all on function public.question_stops(text) from public, anon;
revoke all on function public.question_for_person(text) from public, anon;
revoke all on function public.question_age(text) from public, anon;
revoke all on function public.question_profile_field(text) from public, anon;
revoke all on function public.question_settled_on_file(text, text, jsonb) from public, anon;
revoke all on function public.question_key_matches(text, boolean, text) from public, anon;
grant execute on function public.question_firm(text), public.question_key(text, text), public.question_stops(text),
  public.question_for_person(text), public.question_age(text), public.question_profile_field(text),
  public.question_settled_on_file(text, text, jsonb), public.question_key_matches(text, boolean, text) to authenticated, service_role;

-- One person's parked postings, offered again where an answer just saved
-- (the questions in `said`, or the profile fields in `fields`) is one they
-- stopped on and nothing else they name still waits on the person. Returns
-- how many went back to the queue.
create or replace function public.questionnaire_reconsider(uid uuid, said text[], fields text[])
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  p jsonb;
  j record;
  s record;
  k text;
  f text;
  firm text;
  word text;
  said_free text[];
  said_keys text[];
  given_free text[];
  given_text text;
  given text[];
  hit boolean;
  held boolean;
  moved integer := 0;
begin
  if uid is null then
    return 0;
  end if;
  select to_jsonb(x) into p from public.profile x where x.user_id = uid;
  -- The question just answered, and every confirmed answer, each read once
  -- with no employer; read again with a posting's employer only where it
  -- names that employer.
  select coalesce(array_agg(distinct public.question_key(q, '')), '{}') into said_free
    from unnest(coalesce(said, '{}')) as q where coalesce(q, '') <> '';
  select coalesce(array_agg(distinct v.kk), '{}') into given_free
    from public.answers a,
         lateral (values (public.question_key(a.question, '')), (public.question_key(a.q_key, ''))) as v(kk)
   where a.user_id = uid and a.confirmed is true and btrim(a.answer) <> '' and v.kk <> '';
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
    held := false;
    for s in select * from public.question_stops(j.last_error) loop
      if not public.question_for_person(s.item) then
        continue;
      end if;
      k := public.question_key(s.item, j.company);
      if k = '' then
        continue;
      end if;
      f := public.question_profile_field(k);
      if (f is not null and f = any(coalesce(fields, '{}')))
         or k = any(said_keys)
         or (s.cut and exists (select 1 from unnest(said_keys) as sk where public.question_key_matches(k, true, sk))) then
        hit := true;
        continue;
      end if;
      -- Another question on the same form: answered on the record, or by a
      -- confirmed answer in any writing, or it still holds the posting.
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
             and strpos(lower(coalesce(a.question, '') || ' ' || a.q_key), word) > 0;
        end if;
      end if;
      if k = any(given) or (s.cut and exists (select 1 from unnest(given) as g where public.question_key_matches(k, true, g))) then
        continue;
      end if;
      held := true;
      exit;
    end loop;
    if hit and not held then
      update public.jobs
         set status = 'queued', help_reason = null, attempts = 0, updated_at = now()
       where id = j.id;
      moved := moved + 1;
    end if;
  end loop;
  return moved;
end;
$$;
revoke all on function public.questionnaire_reconsider(uuid, text[], text[]) from public, anon, authenticated;

-- A confirmed answer saved, or changed.
create or replace function public.questionnaire_answer_saved()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.confirmed is true and btrim(coalesce(new.answer, '')) <> ''
     and (tg_op = 'INSERT' or old.confirmed is distinct from true or old.answer is distinct from new.answer
          or old.question is distinct from new.question or old.q_key is distinct from new.q_key) then
    perform public.questionnaire_reconsider(new.user_id, array[new.question, new.q_key], null);
  end if;
  return null;
end;
$$;
revoke all on function public.questionnaire_answer_saved() from public, anon, authenticated;

drop trigger if exists trg_questionnaire_answer_saved on public.answers;
create trigger trg_questionnaire_answer_saved after insert or update of answer, confirmed, question, q_key on public.answers
  for each row execute function public.questionnaire_answer_saved();

-- One of the profile's own facts saved, or changed.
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
                           'salary_expectation', 'years_experience', 'education_level', 'can_background_check', 'willing_to_relocate'] loop
    if nullif(btrim(n ->> f), '') is not null and (n ->> f) is distinct from (o ->> f) then
      changed := changed || f;
    end if;
  end loop;
  if cardinality(changed) > 0 then
    perform public.questionnaire_reconsider(new.user_id, null, changed);
  end if;
  return null;
end;
$$;
revoke all on function public.questionnaire_profile_saved() from public, anon, authenticated;

drop trigger if exists trg_questionnaire_profile_saved on public.profile;
create trigger trg_questionnaire_profile_saved after update on public.profile
  for each row execute function public.questionnaire_profile_saved();
