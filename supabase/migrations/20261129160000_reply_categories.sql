-- ============================================================================
-- Automatic replies, one kind at a time, each switched on by the person.
--
-- reply_switches: one row per person, one switch per kind of low-risk reply
-- the engine may send in their name without asking (src/lib/replykind.ts):
--   acknowledge         a short "thank you, received" to a message that asks
--                       for nothing but that
--   scheduling          proposing or confirming interview times, only from
--                       the calendar's free/busy and the person's own stated
--                       availability; never a time outside it
--   verified_facts      confirming facts the person has said or confirmed
--                       themselves (work authorisation, sponsorship, start,
--                       relocation...), never a default nobody confirmed
--   interview_details   asking the employer for the format, length and who
--                       the interview is with
--   follow_up           answering an employer's check-in ("are you still
--                       interested?") on an application still open
--   offer_details       asking for the written offer and when an answer is
--                       wanted; never accepting, declining or negotiating
-- Every switch is off until the person turns it on, and none takes effect
-- unless their autopilot and auto-reply are on too. Absent row = all off.
-- Read and written with the person's own session only (own_rows).
--
-- emails.reply_kind: which of those kinds the reply was written as (null for
-- anything else: a draft for the person). emails.reply_plan: what the reply
-- rested on, for the sender and the reporter: the facts it used and their
-- standing, the times it proposed or confirmed, whether it was automatic,
-- and why not where it was not. Counts read from it never carry text.
--
-- Structure only: no existing row changes.
-- ============================================================================

set lock_timeout = '5s';

create table if not exists public.reply_switches (
  user_id uuid primary key default public.app_uid() references auth.users (id) on delete cascade,
  acknowledge boolean not null default false,
  scheduling boolean not null default false,
  verified_facts boolean not null default false,
  interview_details boolean not null default false,
  follow_up boolean not null default false,
  offer_details boolean not null default false,
  updated_at timestamptz not null default now()
);

alter table public.reply_switches enable row level security;
drop policy if exists own_rows on public.reply_switches;
create policy own_rows on public.reply_switches for all to authenticated
  using (user_id = (select public.app_uid()) and (select public.is_active_member()))
  with check (user_id = (select public.app_uid()) and (select public.is_active_member()));
revoke all on public.reply_switches from anon;
grant select, insert, update, delete on public.reply_switches to authenticated;
grant all on public.reply_switches to service_role;

create or replace function public.reply_switches_touch()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function public.reply_switches_touch() from public, anon, authenticated;
drop trigger if exists trg_reply_switches_touch on public.reply_switches;
create trigger trg_reply_switches_touch before insert or update on public.reply_switches
  for each row execute function public.reply_switches_touch();

-- A workspace emptied (its profile removed) takes its switches with it: a
-- fresh workspace starts with every automatic reply off.
create or replace function public.reply_switches_profile_gone()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.reply_switches where user_id = old.user_id;
  return null;
end;
$$;
revoke all on function public.reply_switches_profile_gone() from public, anon, authenticated;
drop trigger if exists trg_reply_switches_profile_gone on public.profile;
create trigger trg_reply_switches_profile_gone after delete on public.profile
  for each row execute function public.reply_switches_profile_gone();

alter table public.emails add column if not exists reply_kind text;
alter table public.emails drop constraint if exists emails_reply_kind_check;
alter table public.emails add constraint emails_reply_kind_check check (
  reply_kind is null or reply_kind in
    ('acknowledge', 'scheduling', 'verified_facts', 'interview_details', 'follow_up', 'offer_details'));
alter table public.emails add column if not exists reply_plan jsonb;
