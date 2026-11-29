-- ============================================================================
-- Which fix a parked posting was offered again for, and a press in a note
-- holds a posting the way a press on the record does.
--
-- 1. jobs.reoffered_for, jobs.reoffered_at
--    A posting marked "the same again after a retry" is offered once more
--    when a change is made for its very stop (refixed.mjs). Until now the
--    offer left nothing on the posting once its next attempt rewrote the
--    note, so what became of the offers could not be counted. The applier
--    now writes the fix's key and the time here when it offers one, and
--    never offers a posting twice for one fix. Read by recovered.mjs:
--    attempted since, pressed, sent, confirmed by the employer, or stopped
--    again and how. Two empty columns: no existing row changes.
--
-- 2. note_says_pressed(note)
--    Whether a note says the posting's Submit was, or may have been,
--    pressed: the database's copy of submitgate.mjs pressEvidence's words
--    (loadtest/pressed.test.sql holds the two to the same examples). The
--    one press a note may carry and still be sent again is the form's own
--    refusal of it, with the form still standing ("pressed Submit; the
--    form refused it"), which is what the questionnaire sends back once
--    the questions it stopped on are answered.
--
-- 3. questionnaire_reconsider (20261129050000), the same, and two more
--    conditions on what it sends back to the queue when an answer is
--    saved: nothing whose press is on the record (jobs.submitted_at), and
--    nothing whose note says it was or may have been pressed. Before, a
--    posting waiting on a question was sent back whatever its note said.
--
-- No row changes and no setting changes.
-- ============================================================================

set lock_timeout = '5s';

alter table public.jobs add column if not exists reoffered_for text;
alter table public.jobs add column if not exists reoffered_at timestamptz;
comment on column public.jobs.reoffered_for is
  'The fix (refixed.mjs key) this posting was last offered again for, after it had stopped the same way twice.';
comment on column public.jobs.reoffered_at is
  'When it was offered again for that fix.';

-- Written by 20261129090000 (submit guard); here too, so this stands on a
-- database that has not had that one yet.
alter table public.jobs add column if not exists submitted_at timestamptz;

create or replace function public.note_says_pressed(note text)
returns boolean
language sql
immutable
set search_path = public
as $$
  select regexp_replace(
           regexp_replace(coalesce(note, ''), 'pressed submit; the form refused it', '', 'gi'),
           'nothing (was|has been) submitted|not (been )?submitted|did not submit', '', 'gi')
         ~* '(pressed submit|clicked submit|submit was pressed|resubmit|(was|been|and) submitted|page (is |has )?(now )?(loaded|loading)|gave up after|may (be with the employer|have gone through)|never sent again)'
$$;
revoke all on function public.note_says_pressed(text) from public, anon;
grant execute on function public.note_says_pressed(text) to authenticated, service_role;

-- questionnaire_reconsider: 20261129050000's, with the two conditions above.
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
       -- Nothing whose Submit was, or may have been, pressed.
       and jb.submitted_at is null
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

