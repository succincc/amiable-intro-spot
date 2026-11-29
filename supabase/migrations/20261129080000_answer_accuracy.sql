-- ============================================================================
-- A fact on file answers only the question it is about.
--
-- The applier answered "Are you legally authorized to work in Canada?" and
-- "Will you require sponsorship for a UK visa?" from the profile's work
-- authorisation and sponsorship, which are about the United States, and
-- "Are you 18 or older and able to lift 50 lbs?" from being 18. It no
-- longer does (screening.mjs). The database's reading of a question, used
-- when an answer is saved to send back the postings it settles
-- (questionnaire_reconsider, migration 20261129050000), is brought in line:
--
--  - question_other_country: the question names a country, region or place
--    other than the United States ("in the UK", "a Canadian citizen",
--    "outside the US"). Such a question is never one of the profile's
--    United States facts: not settled by them, never saved into them.
--  - question_compound: the question sets two conditions or more ("18 or
--    older and able to lift 50 lbs", "authorized to work in the US and
--    available weekends"). It is a question of its own, never one profile
--    field.
--  - question_age: a number of something else is not an age ("at least 20
--    hours per week").
--  - question_profile_field: the three above, and work authorisation in
--    the engine's wider wording ("permitted to work", "entitled to work").
--
-- Each is a copy of the engine's screening.mjs and the panel's
-- src/lib/questionnaire.ts, held to the same list of examples
-- (loadtest/question-keys.json, loadtest/questionnaire.test.sql).
--
-- Functions only: no row is changed by applying this. A posting is sent
-- back only on the next save, and fewer are than before (a Canada or a
-- two-part question no longer counts as settled by the profile).
-- ============================================================================

set lock_timeout = '5s';

-- Another country, region or place than the United States, on a question_key.
create or replace function public.question_other_country(k text)
returns boolean
language sql
immutable
parallel safe
set search_path = public
as $$
  select coalesce(k, '') ~ '\y(canada|canadian|united kingdom|u ?k|great britain|britain|british|england|scotland|wales|northern ireland|ireland|irish|europe|european|eu|eea|schengen|australia|australian|new zealand|india|indian|mexico|mexican|germany|german|france|french|spain|italy|netherlands|belgium|switzerland|sweden|norway|denmark|finland|poland|portugal|israel|singapore|japan|china|hong kong|philippines|brazil|argentina|colombia|chile|south africa|united arab emirates|uae|ontario|quebec|alberta|manitoba|saskatchewan|nova scotia|new brunswick|toronto|vancouver|montreal|london|dublin|sydney|melbourne|another country|other countr(y|ies)|countr(y|ies) other than|outside (of )?(the )?us)\y';
$$;

-- Whether a question (as a question_key) sets two conditions or more. As
-- screening.mjs conditionsOf: the words that join two conditions without
-- being one ("18 and older", "live and work", "a background check and drug
-- screen") are read as one; then a question is two where it parts, at
-- "and" or at a second "are you" / "do you", into a condition and another
-- condition, or something else it asks of the person.
create or replace function public.question_compound(k text)
returns boolean
language plpgsql
immutable
parallel safe
set search_path = public
as $$
declare
  cond constant text := '\y(1[4-9]|2[0-5]) ?\+'
    || '|\y(at least|over|under|older than|younger than|age of|aged|minimum age( of)?) (1[4-9]|2[0-5])\y'
    || '|\y(1[4-9]|2[0-5])( years?)?( old| of age)? (or|and) (older|over|above|up)\y'
    || '|\y(1[4-9]|2[0-5]) years? (old|of age)\y'
    || '|legal working age|age of majority'
    || '|authorized to work|work authorization|legal authorization|authorization to work|eligible to work|right to work|permitted to work|entitled to work|permission to work'
    || '|\ysponsor|\yvisa\y|\yh ?1b\y|\ywork permit\y|\ycitizen|\y[fj] ?1\y'
    || '|background (check|screen|investigation)|drug (test|screen)|screening test|reference check'
    || '|\ylicen[sc]e|\ylicensed\y|\ycertifi(ed|cation|cate)|\yclearance\y'
    || '|\y(degree|diploma|ged|bachelors?|associates?|masters?|high school)\y'
    || '|\y(lift|lifting|carry|carrying|stand|standing|sit|sitting|walk|walking|climb|climbing|bend|bending|kneel|push|pull|physical|physically)\y'
    || '|\y(weekends?|nights?|evenings?|holidays?|overtime|shifts?|saturdays?|sundays?|schedule|full time|part time)\y'
    || '|\y(travel|relocate|relocation|relocating|commute|transportation|vehicle)\y';
  asks constant text := '\y(able|ability|willing|willingness|available|have|has|hold|possess|own|can|could|will|would|pass|submit|provide|obtain|meet|agree|consent|comfortable|interested|work|perform|speak|member|graduate|valid|current|active|reliable|access|eligible|authorized|require|need|undergo|complete|completed)\y';
  t text := coalesce(k, '');
  part text;
  says integer := 0;
  parts integer := 0;
  any_cond boolean := false;
begin
  if t !~ cond then
    return false;
  end if;
  t := regexp_replace(t, '\y(1[4-9]|2[0-5])( years?)?( old| of age)? and (older|over|above|up)\y', '\1\2\3 or \4', 'g');
  t := regexp_replace(t, '\y(live and work|work and live)\y', 'work', 'g');
  t := regexp_replace(t, '\ynow (and|or) (will you )?(at any time )?in the future\y', 'now or in the future', 'g');
  t := regexp_replace(t, '\yidentity and (employment )?eligibility\y', 'identity', 'g');
  t := regexp_replace(t, '\ybackground (check|screen|screening|investigation)s? and (a |any )?(pre employment )?drug (test|screen|screening|testing)s?\y', 'background check', 'g');
  t := regexp_replace(t, '\ydrug (test|screen|screening|testing)s? and (a |any )?background (check|screen|screening|investigation)s?\y', 'background check', 'g');
  t := regexp_replace(t, '\y(willing and able|able and willing)\y', 'able', 'g');
  t := regexp_replace(t, '\yand or\y', 'or', 'g');
  t := regexp_replace(t, '\y(and )?without (any )?restrictions?\y', ' ', 'g');
  t := regexp_replace(t, '\y(and|as well as|plus|along with|in addition to)\y', '|', 'g');
  t := regexp_replace(t, '(\yyou\y[^|]*?) (are|do|does|have|has|can|could|will|would|did|is|were) you\y', '\1|\2 you', 'g');
  foreach part in array string_to_array(t, '|') loop
    part := btrim(regexp_replace(part, '\s+', ' ', 'g'));
    if part = '' then
      continue;
    end if;
    parts := parts + 1;
    if part ~ cond then
      any_cond := true;
      says := says + 1;
    elsif part ~ asks then
      says := says + 1;
    end if;
  end loop;
  return parts >= 2 and says >= 2 and any_cond;
end;
$$;

-- The age an age question asks about (negative where it asks "under"), or
-- null. As eligibility.mjs ageThreshold, on a question_key; a number of
-- something else ("at least 20 hours per week") is not an age.
create or replace function public.question_age(k text)
returns integer
language plpgsql
immutable
parallel safe
set search_path = public
as $$
declare
  n text;
  t text;
begin
  if coalesce(k, '') !~ '\y(1[4-9]|2[0-5])\y'
     or k ~ '(experience|worked|employment history|in business|in the industry|in this role|of service)' then
    return null;
  end if;
  t := regexp_replace(k, '\y(1[4-9]|2[0-5]) ?(hours?|hrs|miles?|pounds?|lbs?|kg|kilos?|days?|weeks?|months?|minutes?|mins?|credits?|units?|percent|dollars?|feet|ft|people|employees|shifts?|per)\y', ' ', 'g');
  n := substring(t from '\y(?:under|younger than|below|less than)(?: the age of)? (1[4-9]|2[0-5])\y');
  if n is not null then
    return -(n::integer);
  end if;
  n := coalesce(
    substring(t from '\y(?:at least|over|older than|minimum age(?: of)?|minimum of|age of|aged) (1[4-9]|2[0-5])\y'),
    substring(t from '\y(1[4-9]|2[0-5])(?: years?)?(?: old| of age)? (?:or|and) (?:older|over|above|up)\y'),
    substring(t from '\y(1[4-9]|2[0-5]) ?\+'),
    substring(t from '\y(1[4-9]|2[0-5]) years? (?:old|of age)\y'));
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
  f text;
begin
  f := public.question_profile_field_named(k);
  -- Two questions in one is a question of its own, whatever fact it names
  -- (asked only of a question that names one: most name none).
  if f is not null and public.question_compound(k) then
    return null;
  end if;
  return f;
end;
$$;

-- The field a question names, before asking whether it asks anything else.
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

revoke all on function public.question_other_country(text) from public, anon;
revoke all on function public.question_compound(text) from public, anon;
revoke all on function public.question_age(text) from public, anon;
revoke all on function public.question_profile_field(text) from public, anon;
revoke all on function public.question_profile_field_named(text) from public, anon;
grant execute on function public.question_other_country(text), public.question_compound(text),
  public.question_age(text), public.question_profile_field(text), public.question_profile_field_named(text) to authenticated, service_role;
