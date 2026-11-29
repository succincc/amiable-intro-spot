-- ============================================================================
-- Who said each answer, and which of the profile's facts the person has
-- confirmed: the record the one-time onboarding review reads and writes.
--
-- answers.provenance: who said the answer on a row.
--   person   the person said it, or confirmed it (the panel's questionnaire
--            and review write this; nothing in the engine does).
--   rule     the applier's rules worked it out from the profile.
--   assumed  the applier or the model assumed it (generated).
--   legacy   said before this column, or by a writer that did not say who
--            it is: who said it cannot be told. Asked of the person once.
--   null     nothing said yet (a question waiting for an answer).
-- A writer says who it is by setting provenance. A writer that does not
-- (an older panel page, an older engine) is never taken for the person: a
-- confirmed or changed answer it writes is "legacy" (or "assumed" where it
-- marks it generated). An answer the person said is never un-confirmed or
-- overwritten by a machine-written one (generated) from a writer that did
-- not say otherwise; deleting it stays the person's to do.
--
-- Backfilled conservatively, from evidence only:
--   person   confirmed "About you:" answers: every machine path (apply.mjs
--            refreshAnswers, candidate.mjs, gaps.mjs) leaves them to the
--            person, so a confirmed one was confirmed by them.
--   assumed  generated rows.
--   legacy   every other answered row (a rule answer and the person's own
--            were saved alike: confirmed, generated false).
--
-- review_marks: what the person did with an item of the review: a profile
-- fact confirmed (with the value confirmed), or an optional item skipped.
-- A fact is the person's own where it is confirmed at its present value, or
-- where it differs from the column's default (only the person's pages write
-- those columns). A fact still at its default and never confirmed is an
-- assumption: the review asks it first. Nothing here changes what the
-- applier sends.
--
-- No posting changes on applying this: answers gain the column and its
-- value only (the questionnaire's trigger watches answer, confirmed,
-- question and q_key, not provenance).
-- ============================================================================

set lock_timeout = '5s';

alter table public.answers add column if not exists provenance text;
alter table public.answers add column if not exists provenance_at timestamptz;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'answers_provenance_check' and conrelid = 'public.answers'::regclass) then
    alter table public.answers add constraint answers_provenance_check
      check (provenance is null or provenance in ('person', 'rule', 'assumed', 'legacy'));
  end if;
end $$;

-- The backfill, before the trigger below exists: only rows not yet said.
update public.answers
   set provenance = case
         when generated is true then 'assumed'
         when confirmed is true and generated is not true and question ilike 'About you:%' then 'person'
         else 'legacy'
       end,
       provenance_at = now()
 where provenance is null
   and btrim(coalesce(answer, '')) <> '';

create or replace function public.answers_provenance()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  said boolean;
  changed boolean;
begin
  if tg_op = 'INSERT' then
    if new.provenance is null and btrim(coalesce(new.answer, '')) <> '' then
      new.provenance := case when new.generated is true then 'assumed' else 'legacy' end;
    end if;
    if new.provenance is not null then
      new.provenance_at := now();
    end if;
    return new;
  end if;
  said := new.provenance is distinct from old.provenance;
  if not said and old.provenance = 'person' then
    -- The person's answer: never un-confirmed, never written over by a
    -- machine-written one, by a writer that did not say otherwise.
    if old.confirmed is true and new.confirmed is not true then
      new.confirmed := true;
    end if;
    if new.generated is true and old.generated is not true then
      new.answer := old.answer;
      new.generated := old.generated;
      new.confirmed := old.confirmed;
    end if;
  elsif not said then
    changed := new.answer is distinct from old.answer
      or (new.confirmed is true and old.confirmed is not true)
      or (new.generated is true and old.generated is not true);
    if changed then
      new.provenance := case
        when btrim(coalesce(new.answer, '')) = '' then null
        when new.generated is true then 'assumed'
        -- A rule or legacy answer stays what it was: never promoted.
        when old.provenance in ('rule', 'legacy') then old.provenance
        else 'legacy'
      end;
    end if;
  end if;
  if new.provenance is distinct from old.provenance or said then
    new.provenance_at := now();
  end if;
  return new;
end;
$$;
revoke all on function public.answers_provenance() from public, anon, authenticated;

drop trigger if exists trg_answers_provenance on public.answers;
create trigger trg_answers_provenance before insert or update on public.answers
  for each row execute function public.answers_provenance();

create table if not exists public.review_marks (
  user_id uuid not null default public.app_uid() references auth.users (id) on delete cascade,
  item text not null check (length(item) between 1 and 700),
  state text not null check (state in ('confirmed', 'skipped')),
  value text check (value is null or length(value) <= 1000),
  at timestamptz not null default now(),
  primary key (user_id, item)
);

alter table public.review_marks enable row level security;
drop policy if exists own_rows on public.review_marks;
create policy own_rows on public.review_marks for all to authenticated
  using (user_id = (select public.app_uid()) and (select public.is_active_member()))
  with check (user_id = (select public.app_uid()) and (select public.is_active_member()));
revoke all on public.review_marks from anon;
grant select, insert, update, delete on public.review_marks to authenticated;
grant all on public.review_marks to service_role;

-- A workspace emptied (its profile removed) takes its confirmations with
-- it: a fresh profile's defaults are never read as confirmed by marks left
-- from before.
create or replace function public.review_marks_profile_gone()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.review_marks where user_id = old.user_id;
  return null;
end;
$$;
revoke all on function public.review_marks_profile_gone() from public, anon, authenticated;

drop trigger if exists trg_review_marks_profile_gone on public.profile;
create trigger trg_review_marks_profile_gone after delete on public.profile
  for each row execute function public.review_marks_profile_gone();
