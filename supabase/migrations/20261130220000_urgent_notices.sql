-- ============================================================================
-- Immediate attention for the few employer messages that cannot wait
-- (src/lib/urgent.ts, urgent.server.ts): an interview request, a link to
-- pick an interview time, a message with a deadline.
--
-- urgent_notices   one row per employer message that needs the person now:
--                  what it is, what is asked (in this program's own words,
--                  never the employer's), by when, the one thing to do, when
--                  the person was first told and through what, how many
--                  reminders went (two at most, so three messages in all:
--                  the database refuses a third reminder), and when and how
--                  it was acted on. One row a message (user_id, message_id):
--                  a notice is recorded, and sent, once.
--                  Everything a notice sends goes to the person's own
--                  address from their own Gmail, or is shown to them in the
--                  panel. Nothing here is ever sent to an employer.
-- notice_prefs     the person's own settings for these notices: whether the
--                  first one is emailed at once, how many reminders (0 to 2),
--                  hours in which no reminder is sent, and whether assessment
--                  deadlines are reminded. An absent row is the defaults.
--                  profile.notify_moments stays the master switch for every
--                  email this system sends the person.
-- urgent_notices_live()
--                  whether notices are sent at all. FALSE as shipped: until
--                  it answers true the pass only records what it would have
--                  told the person (mode 'recorded'), for the reporter to
--                  measure, and sends nothing and shows nothing. Switched on
--                  by a later migration that replaces this one function with
--                  "select true" (docs/COMMS.md), and by nothing else.
--
-- Each person sees and changes only their own rows (own_rows). No function
-- here runs with its owner's rights. Structure only: no existing row changes.
-- ============================================================================

set lock_timeout = '5s';

create table if not exists public.urgent_notices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default public.app_uid() references auth.users (id) on delete cascade,
  message_id text not null,
  thread_id text,
  job_id uuid references public.jobs (id) on delete set null,
  kind text not null check (kind in ('interview_request', 'scheduling_link', 'interview_time', 'deadline', 'assessment', 'offer')),
  asked text not null default '' check (length(asked) <= 300),
  action text not null default '' check (length(action) <= 300),
  link text check (link is null or (link ~ '^https://' and length(link) <= 2000)),
  link_provider text check (link_provider is null or link_provider ~ '^[a-z0-9_]{2,40}$'),
  due_text text check (due_text is null or length(due_text) <= 120),
  due_at timestamptz,
  received_at timestamptz not null,
  recorded_at timestamptz not null default now(),
  mode text not null default 'recorded' check (mode in ('recorded', 'live')),
  email_state text not null default 'none' check (email_state in ('none', 'sending', 'sent', 'off', 'failed')),
  noticed_at timestamptz,
  noticed_by text check (noticed_by is null or noticed_by in ('email', 'moment_email', 'feed')),
  reminders smallint not null default 0 check (reminders between 0 and 2),
  last_reminded_at timestamptz,
  state text not null default 'open' check (state in ('open', 'acted', 'superseded', 'expired', 'dismissed')),
  acted_at timestamptz,
  acted_how text check (acted_how is null or acted_how in
    ('replied', 'booked', 'completed', 'done_by_person', 'newer_message', 'rejected', 'deadline_passed', 'too_old', 'dismissed', 'nothing_to_do')),
  updated_at timestamptz not null default now(),
  unique (user_id, message_id),
  -- A notice that is not open says when it stopped being so.
  check (state = 'open' or acted_at is not null),
  -- A reminder only ever follows a first notice.
  check (reminders = 0 or noticed_at is not null)
);

create index if not exists idx_urgent_notices_open on public.urgent_notices (user_id, state, received_at desc);
-- The posting a notice is about may be removed (archived): found by this, not by reading every notice.
create index if not exists idx_urgent_notices_job on public.urgent_notices (job_id) where job_id is not null;

alter table public.urgent_notices enable row level security;
drop policy if exists own_rows on public.urgent_notices;
create policy own_rows on public.urgent_notices for all to authenticated
  using (user_id = (select public.app_uid()) and (select public.is_active_member()))
  with check (user_id = (select public.app_uid()) and (select public.is_active_member()));
revoke all on public.urgent_notices from anon;
grant select, insert, update, delete on public.urgent_notices to authenticated;
grant all on public.urgent_notices to service_role;

comment on table public.urgent_notices is
  'One row per employer message that needs the person now (interview request, scheduling link, deadline). Notices go only to the person themselves; at most one first notice and two reminders a message.';

create table if not exists public.notice_prefs (
  user_id uuid primary key default public.app_uid() references auth.users (id) on delete cascade,
  immediate boolean not null default true,
  reminders smallint not null default 2 check (reminders between 0 and 2),
  quiet_from smallint check (quiet_from is null or quiet_from between 0 and 1439),
  quiet_to smallint check (quiet_to is null or quiet_to between 0 and 1439),
  assessment_reminders boolean not null default true,
  updated_at timestamptz not null default now(),
  check ((quiet_from is null) = (quiet_to is null))
);

alter table public.notice_prefs enable row level security;
drop policy if exists own_rows on public.notice_prefs;
create policy own_rows on public.notice_prefs for all to authenticated
  using (user_id = (select public.app_uid()) and (select public.is_active_member()))
  with check (user_id = (select public.app_uid()) and (select public.is_active_member()));
revoke all on public.notice_prefs from anon;
grant select, insert, update, delete on public.notice_prefs to authenticated;
grant all on public.notice_prefs to service_role;

-- When either row was last changed. Runs with the caller's own rights.
create or replace function public.comms_touch()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function public.comms_touch() from public, anon, authenticated;

drop trigger if exists trg_urgent_notices_touch on public.urgent_notices;
create trigger trg_urgent_notices_touch before update on public.urgent_notices
  for each row execute function public.comms_touch();
drop trigger if exists trg_notice_prefs_touch on public.notice_prefs;
create trigger trg_notice_prefs_touch before insert or update on public.notice_prefs
  for each row execute function public.comms_touch();

-- A workspace emptied (its profile removed) takes its notices and settings
-- with it. With the caller's own rights: whoever may remove the profile row
-- (the person, under own_rows; or the reset, which runs as the owner of the
-- tables) may remove these rows of the same person, and nobody else's.
create or replace function public.comms_notices_profile_gone()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  delete from public.urgent_notices where user_id = old.user_id;
  delete from public.notice_prefs where user_id = old.user_id;
  return null;
end;
$$;
revoke all on function public.comms_notices_profile_gone() from public, anon, authenticated;

drop trigger if exists trg_comms_notices_profile_gone on public.profile;
create trigger trg_comms_notices_profile_gone after delete on public.profile
  for each row execute function public.comms_notices_profile_gone();

-- Whether notices are sent. False as shipped: the pass records and measures,
-- and sends and shows nothing. See the header for how it is switched on.
create or replace function public.urgent_notices_live()
returns boolean
language sql
stable
set search_path = ''
as $$ select false $$;
revoke all on function public.urgent_notices_live() from public, anon;
grant execute on function public.urgent_notices_live() to authenticated, service_role;
