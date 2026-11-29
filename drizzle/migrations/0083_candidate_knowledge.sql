set lock_timeout = '5s';
create table if not exists public.candidate_knowledge (
  user_id uuid primary key default public.app_uid_or_owner(),
  summary jsonb not null default '{}'::jsonb check (pg_column_size(summary) <= 262144),
  version integer not null default 1,
  built_at timestamptz not null default now()
);
grant select, insert, update, delete on public.candidate_knowledge to authenticated;
grant all on public.candidate_knowledge to service_role;
alter table public.candidate_knowledge enable row level security;
drop policy if exists own_rows on public.candidate_knowledge;
create policy own_rows on public.candidate_knowledge for all to authenticated
  using (user_id = (select public.app_uid()) and (select public.is_active_member()))
  with check (user_id = (select public.app_uid()) and (select public.is_active_member()));
revoke all on public.candidate_knowledge from anon;
create or replace function public.candidate_knowledge_profile_gone()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  delete from public.candidate_knowledge where user_id = old.user_id;
  return null;
end;
$$;
revoke all on function public.candidate_knowledge_profile_gone() from public, anon, authenticated;
drop trigger if exists trg_candidate_knowledge_profile_gone on public.profile;
create trigger trg_candidate_knowledge_profile_gone after delete on public.profile
  for each row execute function public.candidate_knowledge_profile_gone();