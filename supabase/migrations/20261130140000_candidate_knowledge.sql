-- ============================================================================
-- candidate_knowledge: what the record knows about one person, as the
-- applier last read it (knowledge.mjs knowledgeSummary), for that person's
-- own onboarding review (src/lib/knowledge.functions.ts getKnowledge).
--
-- One row a person: the summary (what is verified, what is derived and on
-- what, what is unknown, and the few missing facts worth one answer each),
-- written by the applier once a round with the person's own session (or the
-- runner acting for them), read only by them. It holds nothing the person's
-- own rows do not already hold: no date of birth (only whether they are 18
-- or older), no government number, nothing of anyone else. It changes no
-- posting, no answer and nothing the applier sends: the applier answers
-- from the record itself, and this is the person's view of it.
--
-- Nothing else depends on it: until it is applied, the applier says the
-- summary was not kept and the panel says it is not ready.
-- ============================================================================

set lock_timeout = '5s';

create table if not exists public.candidate_knowledge (
  user_id uuid primary key default public.app_uid_or_owner() references auth.users (id) on delete cascade,
  summary jsonb not null default '{}'::jsonb check (pg_column_size(summary) <= 262144),
  version integer not null default 1,
  built_at timestamptz not null default now()
);

alter table public.candidate_knowledge enable row level security;
drop policy if exists own_rows on public.candidate_knowledge;
create policy own_rows on public.candidate_knowledge for all to authenticated
  using (user_id = (select public.app_uid()) and (select public.is_active_member()))
  with check (user_id = (select public.app_uid()) and (select public.is_active_member()));
revoke all on public.candidate_knowledge from anon;
grant select, insert, update, delete on public.candidate_knowledge to authenticated;
grant all on public.candidate_knowledge to service_role;

-- A workspace emptied (its profile removed) takes its summary with it, as
-- the review's marks go (20261129110000): a fresh workspace starts with none.
create or replace function public.candidate_knowledge_profile_gone()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.candidate_knowledge where user_id = old.user_id;
  return null;
end;
$$;
revoke all on function public.candidate_knowledge_profile_gone() from public, anon, authenticated;

drop trigger if exists trg_candidate_knowledge_profile_gone on public.profile;
create trigger trg_candidate_knowledge_profile_gone after delete on public.profile
  for each row execute function public.candidate_knowledge_profile_gone();
