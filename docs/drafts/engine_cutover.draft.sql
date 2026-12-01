-- DRAFT, NOT A MIGRATION (scoped engine credentials, step 3). Not in
-- supabase/migrations on purpose: nothing applies it. docs/ENGINE-CREDENTIALS.md
-- section 5 says when it becomes one (after the cut-over: every engine job on
-- the engine login for a full day, and the preconditions there met).
--
-- The owner's personal login loses x-act-as: app_uid() honours the header
-- for a listed engine login only, naming an approved member or the owner.
-- The owner's own sign-in then reads and writes only the owner's own rows
-- (privacy finding P1 closed). Owner rights (is_app_owner) are unchanged.
-- Rollback: docs/drafts/engine_cutover.rollback.sql (step 1's app_uid()).
-- Test: docs/drafts/engine_cutover.draft.test.sql.

create or replace function public.app_uid()
returns uuid
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  me uuid := auth.uid();
  named text;
begin
  if me is null then
    return null;
  end if;
  begin
    named := nullif(current_setting('request.headers', true), '')::json ->> 'x-act-as';
  exception when others then
    named := null;
  end;
  if named is not null
     and named ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     and public.is_engine()
     and (exists (select 1 from public.members m where m.user_id = named::uuid and m.status = 'approved')
          or exists (select 1 from public.app_owner o where o.user_id = named::uuid)) then
    return named::uuid;
  end if;
  return me;
end $$;
-- create or replace keeps the existing grants. is_active_member() needs no change.
