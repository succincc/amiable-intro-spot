-- ============================================================================
-- answer_picks: a free model's choice from an employer's own option list,
-- kept for the person it was made for, so the next form that asks the same
-- question with the very same list is answered without asking the model
-- again (apply.mjs answerManyFromResume).
--
-- The key (options.mjs pickKey) is a hash of the person, the question as
-- questionKey writes it, the exact set of the list's lines and, where the
-- question is about the employer, the employer. Another list, another
-- employer's question about itself, or another person never matches it.
-- No question text is stored; the answer is one of the list's own lines.
-- The engine uses a row only when it is newer than the person's record
-- (profile.facts_at) and 60 days, so a changed resume or a reset workspace
-- starts afresh.
--
-- The engine works without this table (picks are then kept for one run).
-- Structure only: no existing row or rule changes.
-- ============================================================================

set lock_timeout = '5s';

create table if not exists public.answer_picks (
  user_id uuid not null default public.app_uid() references auth.users(id) on delete cascade,
  pick_key text not null check (pick_key ~ '^[0-9a-f]{32}$'),
  answer text not null check (length(answer) between 1 and 300),
  created_at timestamptz not null default now(),
  primary key (user_id, pick_key)
);

alter table public.answer_picks enable row level security;
drop policy if exists own_rows on public.answer_picks;
-- A person's own, and nobody else's: as every person-owned table.
create policy own_rows on public.answer_picks for all to authenticated
  using (user_id = (select public.app_uid()) and (select public.is_active_member()))
  with check (user_id = (select public.app_uid()) and (select public.is_active_member()));
revoke all on public.answer_picks from anon;
grant select, insert, update, delete on public.answer_picks to authenticated;
grant all on public.answer_picks to service_role;
