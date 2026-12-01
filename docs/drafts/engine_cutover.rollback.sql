-- ROLLBACK for docs/drafts/engine_cutover.draft.sql: puts back step 1's
-- app_uid() (20261208110000_engine_identity.sql, word for word): the owner's
-- login may again name another person in x-act-as. Then restore the owner's
-- two repository secrets if they were removed. Can be applied twice.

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
     and (exists (select 1 from app_owner where user_id = me)
          or (public.is_engine()
              and (exists (select 1 from public.members m where m.user_id = named::uuid and m.status = 'approved')
                   or exists (select 1 from public.app_owner o where o.user_id = named::uuid)))) then
    return named::uuid;
  end if;
  return me;
end $$;
