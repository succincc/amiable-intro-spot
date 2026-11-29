-- Job board sign-ins: removed, and never stored again.
--
-- LinkedIn, Indeed, ZipRecruiter, Monster and Glassdoor each forbid a
-- program from using a person's account on their site (docs/BOARDS.md).
-- This program used to keep such sign-ins: a "job board logins" card in
-- Settings and the extension's "Sync board sessions" saved a person's
-- board email, password and browser session cookies into site_accounts,
-- and a scheduled job signed in with them. All of that code is removed.
-- What it left behind is removed here, with the owner's approval of
-- 29 Nov 2026 for exactly these rows:
--
--   1. public.is_board_host(text): whether a stored host (a bare host or a
--      whole address, as the column has held both) is on a job board's own
--      domain. The list is boardroute.mjs BOARD_DOMAINS, entry for entry
--      (unit.mjs fails the build where they differ).
--   2. Every site_accounts row on such a host is deleted, for every person:
--      the password and the saved session with it (both sealed at rest
--      where SEAL_KEY is set; deleting the row removes both). Nothing else
--      in site_accounts is touched: an employer's portal sign-in is not a
--      board's. The numbers removed are raised as a NOTICE, counts only.
--   3. A CHECK refuses any new or changed row on such a host, whoever
--      writes it (the panel, the engine, the service role).
--
-- Run twice, it removes nothing more and leaves the same constraint.
-- Row-level security, grants and every other column are as they were.
-- Destructive, and not reversible: a removed sign-in is not kept anywhere
-- by this migration. (Space the rows held is given back by the database's
-- own vacuum; `vacuum public.site_accounts;` after publishing does it at once.)

create or replace function public.is_board_host(h text)
returns boolean
language sql
immutable
parallel safe
set search_path = ''
as $$
  with x as (
    select regexp_replace(regexp_replace(regexp_replace(regexp_replace(
             lower(btrim(coalesce(h, ''), E' \t\n\r')),
             '^[a-z][a-z0-9+.-]*://', ''), '^[^/@]*@', ''), '[/:?#].*$', ''), '\.+$', '') as host
  )
  select exists (
    select 1
    from x, unnest(array[
      -- linkedin
      'linkedin.com',
      -- indeed
      'indeed.com', 'indeed.ca', 'indeed.co.uk', 'indeed.com.au', 'indeed.co.in', 'indeed.de',
      'indeed.fr', 'indeed.ie', 'indeed.nl', 'indeed.es', 'indeed.it', 'indeed.jp', 'indeed.com.br',
      'indeed.com.mx', 'indeed.ch', 'indeed.at', 'indeed.be', 'indeed.com.sg', 'indeed.co.nz',
      'indeed.co.za',
      -- ziprecruiter
      'ziprecruiter.com', 'ziprecruiter.ca', 'ziprecruiter.co.uk', 'ziprecruiter.ie',
      'ziprecruiter.de', 'ziprecruiter.fr', 'ziprecruiter.in', 'ziprecruiter.com.au',
      'ziprecruiter.co.nz',
      -- monster
      'monster.com', 'monster.ca', 'monster.co.uk', 'monster.ie', 'monster.de', 'monster.fr',
      'monster.nl', 'monster.be', 'monster.at', 'monster.ch', 'monster.se', 'monster.lu', 'monster.it',
      'monster.es',
      -- glassdoor
      'glassdoor.com', 'glassdoor.ca', 'glassdoor.co.uk', 'glassdoor.com.au', 'glassdoor.co.in',
      'glassdoor.de', 'glassdoor.fr', 'glassdoor.ie', 'glassdoor.nl', 'glassdoor.es', 'glassdoor.it',
      'glassdoor.com.br', 'glassdoor.com.mx', 'glassdoor.ch', 'glassdoor.at', 'glassdoor.be',
      'glassdoor.sg', 'glassdoor.co.nz', 'glassdoor.com.ar', 'glassdoor.com.hk'
    ]::text[]) as d(domain)
    where x.host = d.domain or right(x.host, length(d.domain) + 1) = '.' || d.domain
  );
$$;

comment on function public.is_board_host(text) is
  'Whether a host or address is on a job board''s own domain (LinkedIn, Indeed, ZipRecruiter, Monster, Glassdoor). A board''s sign-in is never stored: site_accounts refuses these hosts. The list is boardroute.mjs BOARD_DOMAINS.';

revoke all on function public.is_board_host(text) from public, anon;
grant execute on function public.is_board_host(text) to authenticated, service_role;

-- Counts only: how many rows, how many of them held a password or a saved
-- session, and for how many people. Never a host, an email or a value.
do $$
declare
  n_rows bigint;
  n_passwords bigint;
  n_sessions bigint;
  n_people bigint;
begin
  -- One statement: what is counted is exactly what was removed.
  with gone as (
    delete from public.site_accounts where public.is_board_host(host)
    returning user_id, password, session_state
  )
  select count(*),
         count(*) filter (where coalesce(password, '') <> ''),
         count(*) filter (where session_state is not null),
         count(distinct user_id)
    into n_rows, n_passwords, n_sessions, n_people
    from gone;
  raise notice 'job board sign-ins removed: % row(s), % with a password, % with a saved session, for % person(s)',
    n_rows, n_passwords, n_sessions, n_people;
end $$;

alter table public.site_accounts drop constraint if exists site_accounts_not_a_job_board;
alter table public.site_accounts add constraint site_accounts_not_a_job_board
  check (not public.is_board_host(host));

comment on constraint site_accounts_not_a_job_board on public.site_accounts is
  'A job board''s sign-in (LinkedIn, Indeed, ZipRecruiter, Monster, Glassdoor) is never stored: their terms forbid a program using a person''s account (docs/BOARDS.md).';
