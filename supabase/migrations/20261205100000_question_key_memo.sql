-- ============================================================================
-- The reconsider step, made to fit inside one statement's time (2 Dec 2026).
--
-- Every confirmed answer saved makes the database look again at the person's
-- parked postings (questionnaire_reconsider, 20261129050000 and
-- 20261129170000). To do that it writes each saved answer's question, and
-- each parked posting's outstanding questions, as a normal form
-- (question_key: some forty text replacements each), and again with the
-- posting's employer wherever a question names that employer. Its cost grows
-- with answers on file times parked postings.
--
-- Measured in production on 2 Dec 2026 (public run logs, counts only): with
-- about 450 answers and 245 parked postings every such save took about 8 s,
-- the most the database allows one statement, and was cancelled: none of the
-- engine's ten settled answers a round was kept, and the person's own answer
-- saved in the panel runs the same step. On a copy of that size the same
-- save did not finish in five minutes where every question named its
-- employer.
--
-- The normal form of a question never changes (question_key is immutable),
-- so it is now worked out once and kept: public.question_key_memo holds it
-- under a digest of the question and the employer's name, and
-- question_key_cached reads it from there. questionnaire_reconsider is
-- 20261129170000's function with three changes, none to what it decides:
-- it calls question_key_cached; a look made for an answer just saved first
-- sets aside, cheaply, every posting none of whose outstanding questions is
-- that answer's (such a posting could never be sent back by it); and the
-- normal forms of all confirmed answers are worked out only when a posting
-- needs them. loadtest/questionnaire.test.sql and reconsider-same.test.sql
-- hold it to the old function's results.
--
-- The kept rows are normal forms of form questions only: no answer, no
-- person. Nobody reads the table but the function (row level security on, no
-- policy; no grant to a signed-in or anonymous caller).
--
-- Additive; can be applied twice.
-- ============================================================================

create table if not exists public.question_key_memo (
  h text primary key,
  k text not null,
  at timestamptz not null default now()
);
revoke all on public.question_key_memo from public, anon, authenticated;
grant all on public.question_key_memo to service_role;
alter table public.question_key_memo enable row level security;

create or replace function public.question_key_cached(q text, company text default '')
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  hh text := md5(coalesce(q, '') || chr(31) || coalesce(company, ''));
  kk text;
begin
  select m.k into kk from public.question_key_memo m where m.h = hh;
  if found then
    return kk;
  end if;
  kk := public.question_key(q, company);
  insert into public.question_key_memo (h, k) values (hh, coalesce(kk, '')) on conflict (h) do nothing;
  return kk;
end;
$$;
revoke all on function public.question_key_cached(text, text) from public, anon, authenticated;
grant execute on function public.question_key_cached(text, text) to service_role;

-- What a normal form is about (a profile field, one of the person's
-- statements, a question only the person can answer) is as fixed as the
-- form itself, and was the rest of the cost: kept the same way. The kind of
-- look-up is part of the digest, so one table serves all four.
create or replace function public.question_profile_field_cached(k text)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  hh text := md5('f' || chr(31) || coalesce(k, ''));
  v text;
begin
  select m.k into v from public.question_key_memo m where m.h = hh;
  if found then
    return nullif(v, '');
  end if;
  v := public.question_profile_field(k);
  insert into public.question_key_memo (h, k) values (hh, coalesce(v, '')) on conflict (h) do nothing;
  return v;
end;
$$;
create or replace function public.question_statement_cached(k text)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  hh text := md5('s' || chr(31) || coalesce(k, ''));
  v text;
begin
  select m.k into v from public.question_key_memo m where m.h = hh;
  if found then
    return nullif(v, '');
  end if;
  v := public.question_statement(k);
  insert into public.question_key_memo (h, k) values (hh, coalesce(v, '')) on conflict (h) do nothing;
  return v;
end;
$$;
create or replace function public.question_person_only_cached(k text, held text[])
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  hh text := md5('p' || chr(31) || coalesce(k, '') || chr(31) || coalesce(array_to_string(held, ',', '~'), ''));
  v text;
  b boolean;
begin
  select m.k into v from public.question_key_memo m where m.h = hh;
  if found then
    return case v when 't' then true when 'f' then false end;
  end if;
  b := public.question_person_only(k, held);
  insert into public.question_key_memo (h, k) values (hh, case b when true then 't' when false then 'f' else '' end) on conflict (h) do nothing;
  return b;
end;
$$;
revoke all on function public.question_profile_field_cached(text), public.question_statement_cached(text), public.question_person_only_cached(text, text[]) from public, anon, authenticated;
grant execute on function public.question_profile_field_cached(text), public.question_statement_cached(text), public.question_person_only_cached(text, text[]) to service_role;

create or replace function public.questionnaire_reconsider(uid uuid, said text[], fields text[])
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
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
  select coalesce(array_agg(distinct public.question_key_cached(q, '')), '{}') into said_free
    from unnest(coalesce(said, '{}')) as q where coalesce(q, '') <> '';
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
      select said_keys || coalesce(array_agg(public.question_key_cached(q, j.company)), '{}') into said_keys
        from unnest(coalesce(said, '{}')) as q where strpos(lower(coalesce(q, '')), word) > 0;
    end if;
    -- A look made for an answer just saved (no profile field named) can only
    -- send back a posting one of whose outstanding questions is that answer's.
    -- Any other posting is left here, before the rest is worked out for it:
    -- the same postings move as before, and a save no longer reads them all.
    if coalesce(cardinality(fields), 0) = 0 then
      perform 1
         from public.question_stops(j.last_error) s2,
              lateral (select public.question_key_cached(s2.item, j.company) as kk) x
        where public.question_for_person(s2.item) and x.kk <> ''
          and (x.kk = any(said_keys)
               or (s2.cut and exists (select 1 from unnest(said_keys) as sk where public.question_key_matches(x.kk, true, sk))));
      if not found then
        continue;
      end if;
    else
      -- The same for a look made for a profile field or a statement of the
      -- person's: only a posting that asks for one of those, or for the
      -- answer just saved, can be sent back.
      perform 1
         from public.question_stops(j.last_error) s2,
              lateral (select public.question_key_cached(s2.item, j.company) as kk) x,
              lateral (select public.question_profile_field_cached(x.kk) as ff) y
        where public.question_for_person(s2.item) and x.kk <> ''
          and (y.ff = any(fields)
               or (y.ff is null and ('statement:' || public.question_statement_cached(x.kk)) = any(fields))
               or x.kk = any(said_keys)
               or (s2.cut and exists (select 1 from unnest(said_keys) as sk where public.question_key_matches(x.kk, true, sk))));
      if not found then
        continue;
      end if;
    end if;
    hit := false;
    holds := false;
    for s in select * from public.question_stops(j.last_error) loop
      if not public.question_for_person(s.item) then
        continue;
      end if;
      k := public.question_key_cached(s.item, j.company);
      if k = '' then
        continue;
      end if;
      f := public.question_profile_field_cached(k);
      stm := case when f is null then public.question_statement_cached(k) end;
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
        -- Every confirmed answer's normal form: worked out the first time a posting needs it, not on every save.
        if given_free is null then
      select coalesce(array_agg(distinct v.kk), '{}') into given_free
        from public.answers a,
             lateral (values (public.question_key_cached(a.question, '')), (public.question_key_cached(a.q_key, ''))) as v(kk)
       where a.user_id = uid and a.confirmed is true and btrim(a.answer) <> '' and v.kk <> ''
         and (a.provenance = 'person' or (a.provenance is null and btrim(coalesce(a.question, '')) ~* '^about you:')
              or not public.question_person_only_cached(v.kk, held));
        end if;
        given := given_free;
        if length(firm) >= 3 and strpos(given_text, word) > 0 then
          select given || coalesce(array_agg(v.kk), '{}') into given
            from public.answers a,
                 lateral (values (public.question_key_cached(a.question, j.company)), (public.question_key_cached(a.q_key, j.company))) as v(kk)
           where a.user_id = uid and a.confirmed is true and btrim(a.answer) <> ''
             and strpos(lower(coalesce(a.question, '') || ' ' || a.q_key), word) > 0
             and (a.provenance = 'person' or (a.provenance is null and btrim(coalesce(a.question, '')) ~* '^about you:')
                  or not public.question_person_only_cached(v.kk, held));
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

-- What is kept is only as good as the functions it was worked out with: a
-- migration that changes question_key, question_profile_field,
-- question_statement or question_person_only must empty this table, as this
-- one does (it is applied after every migration that defines them).
delete from public.question_key_memo;

-- The normal forms of what is on file now, worked out here, once, outside any
-- save and its time limit: every parked posting's outstanding questions and
-- every confirmed answer's question. Nothing is decided or moved by this.
do $$
begin
  set local statement_timeout = '10min';
  perform public.question_key_cached(a.question, ''), public.question_key_cached(a.q_key, '')
     from public.answers a where a.confirmed is true;
  perform public.question_profile_field_cached(x.kk), public.question_statement_cached(x.kk)
     from public.jobs j,
          lateral public.question_stops(j.last_error) s,
          lateral (select public.question_key_cached(s.item, j.company) as kk) x
    where j.status = 'needs_help' and j.help_reason = 'incomplete' and j.last_error is not null;
end $$;

notify pgrst, 'reload schema';
