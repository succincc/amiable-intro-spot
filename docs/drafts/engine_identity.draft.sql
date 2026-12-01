-- DRAFT, NOT A MIGRATION. Not in supabase/migrations on purpose: nothing
-- applies it. docs/ENGINE-CREDENTIALS.md says when it becomes one.
--
-- Step 1 of scoped engine credentials: a list of non-person "engine" logins
-- that may act for an approved member or the owner, and for nobody else.
-- With the list empty (as created) app_uid() and is_active_member() answer
-- exactly as before for every caller: the only new branch needs a row.
--
-- Cloud rules: no reference to the managed users table; grants before row
-- level security; nothing to anonymous or signed-in roles.

create table if not exists public.engine_identity (
  login_id uuid primary key,
  note text,
  created_at timestamptz not null default now()
);
revoke all on public.engine_identity from public, anon, authenticated;
grant select, insert, update, delete on public.engine_identity to service_role;
alter table public.engine_identity enable row level security;
-- No rule: nobody reaches it through the API. Rows are added by the owner in the SQL editor only.

-- app_uid(): copied from production word for word; ONE condition added (the
-- "or" branch): a listed engine login may name an approved member or the owner.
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
          or (exists (select 1 from engine_identity e where e.login_id = me)
              and (exists (select 1 from members m where m.user_id = named::uuid and m.status = 'approved')
                   or exists (select 1 from app_owner o where o.user_id = named::uuid)))) then
    return named::uuid;
  end if;
  return me;
end $$;

-- is_active_member(): the two existing conditions unchanged; one added: a
-- listed engine login that is validly acting for somebody (app_uid() moved).
create or replace function public.is_active_member()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (select 1 from app_owner where user_id = auth.uid())
       or exists (select 1 from members where user_id = auth.uid() and status = 'approved')
       or (exists (select 1 from engine_identity e where e.login_id = auth.uid())
           and public.app_uid() is distinct from auth.uid())
$$;

-- Rights are untouched: create or replace keeps each function's existing grants (both stay callable as today).
