-- ============================================================================
-- HELD, NOT A MIGRATION YET. Copy to supabase/migrations/ only when the gate
-- in docs/completion/comms.md (task 1) is met on production's own rows.
--
-- Immediate notices go live (docs/COMMS.md section 1, "How it is switched on",
-- step 2). Replaces one function and nothing else: from the next reading of
-- each mailbox, the pass that has been only RECORDING (mode 'recorded') tells
-- the person: an email from their own Gmail to their own address, the top of
-- their panel's feed, and up to two reminders. Never more than six emails a
-- person a reading; a first notice is emailed only while its message is up
-- to 72 hours old (older ones are shown in the panel, never emailed or
-- reminded), so the backlog recorded meanwhile cannot flood anybody.
-- Each person keeps control: profile.notify_moments (every email), and
-- notice_prefs (immediate email, 0 to 2 reminders, quiet hours, assessment
-- reminders). Nothing here is ever sent to an employer.
--
-- To switch off again: the same function answering false (the original in
-- 20261130220000_urgent_notices.sql). Idempotent; no row changes.
-- ============================================================================

set lock_timeout = '5s';

create or replace function public.urgent_notices_live()
returns boolean
language sql
stable
set search_path = ''
as $$ select true $$;
revoke all on function public.urgent_notices_live() from public, anon;
grant execute on function public.urgent_notices_live() to authenticated, service_role;
