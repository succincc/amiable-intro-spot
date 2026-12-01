-- Database advisor (1 Dec 2026): "function search path mutable".
--
-- Twelve SQL functions had no search_path of their own. None runs with its
-- owner's rights and every table they read is written public.<name>, so
-- nothing could be redirected through them; this pins the path anyway, so the
-- name resolution of each no longer depends on the caller's session at all.
-- The empty path is right because each body is fully schema-qualified (only
-- built-ins, which are always found, are written bare).
--
-- Only the setting changes: no body, no rights, no owner, no volatility.
-- Three more (archive_set, archive_set2, archive_period_bounds) are left as
-- they are ON PURPOSE: the planner folds them into the archive queries that
-- call them, and a function with a setting of its own is never folded in
-- (docs/SECURITY-ADVISORIES.md has the plans).
--
-- Additive and idempotent: each statement runs only where that exact function
-- exists, and setting the same path twice changes nothing.

do $$
declare
  f regprocedure;
begin
  for f in
    select p.oid::regprocedure
    from pg_catalog.pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and p.prokind = 'f'
      and not p.prosecdef
      and p.oid::regprocedure::text in (
        'workspaces_ready()',
        'compact_kind_of(text,text,timestamp with time zone,timestamp with time zone,timestamp with time zone,integer,text,timestamp with time zone,text,integer,uuid)',
        'archive_period_state(text)',
        'archive_digest(uuid,text)',
        'archive_digest2(uuid,text,text,jsonb)',
        'archive_slim_due(jobs)',
        'archive_mail_due(emails)',
        'archive_object_path(uuid,text,text,integer)',
        'archive_object_path(uuid,text,text,integer,text)',
        'archive_policy_for(bigint)',
        'archive_next_part(uuid,text,text)',
        'archive_name_pattern()')
  loop
    -- A fixed statement per function: the name comes from the catalogue's own
    -- regprocedure (already quoted), never from data.
    case f::text
      when 'workspaces_ready()' then alter function public.workspaces_ready() set search_path = '';
      when 'archive_period_state(text)' then alter function public.archive_period_state(text) set search_path = '';
      when 'archive_digest(uuid,text)' then alter function public.archive_digest(uuid, text) set search_path = '';
      when 'archive_digest2(uuid,text,text,jsonb)' then alter function public.archive_digest2(uuid, text, text, jsonb) set search_path = '';
      when 'archive_slim_due(jobs)' then alter function public.archive_slim_due(public.jobs) set search_path = '';
      when 'archive_mail_due(emails)' then alter function public.archive_mail_due(public.emails) set search_path = '';
      when 'archive_object_path(uuid,text,text,integer)' then alter function public.archive_object_path(uuid, text, text, integer) set search_path = '';
      when 'archive_object_path(uuid,text,text,integer,text)' then alter function public.archive_object_path(uuid, text, text, integer, text) set search_path = '';
      when 'archive_policy_for(bigint)' then alter function public.archive_policy_for(bigint) set search_path = '';
      when 'archive_next_part(uuid,text,text)' then alter function public.archive_next_part(uuid, text, text) set search_path = '';
      when 'archive_name_pattern()' then alter function public.archive_name_pattern() set search_path = '';
      else alter function public.compact_kind_of(text, text, timestamptz, timestamptz, timestamptz, integer, text, timestamptz, text, integer, uuid) set search_path = '';
    end case;
  end loop;
end $$;
