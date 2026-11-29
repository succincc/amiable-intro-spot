-- Job board postings: more ways to the employer's own application, a fifth
-- board, and a record of what a board's own search answered.
--
--   1. board_routes.board also takes 'glassdoor'. Glassdoor is Indeed's;
--      an application made on Glassdoor is submitted through Indeed's
--      services, and its terms forbid automated access like the others'
--      (docs/BOARDS.md). A posting found there is routed like any board's:
--      the employer's own application where it can be found without
--      opening Glassdoor, otherwise the person's apply-yourself list.
--   2. board_routes.via also takes the ways the wider reading finds the
--      employer's own application (boardroute.mjs, off unless BOARD_WIDER
--      is "on"): 'employer_posting_near' (the same role under another
--      listing's dress, among the postings read from the employer's own
--      feed), 'posting_text' (an address on the employer's own hiring
--      system named in the posting's own text), 'employer_tenant' (the same
--      role found on the employer's own list at the hiring system on
--      record for it).
--   3. board_search_log: one row each time a board's own published search
--      is asked for a person (only ZipRecruiter's read-only search exists,
--      behind the person's switch and the owner's), saying how it answered:
--      answered, refused at the door (HTTP 403, as GitHub's runners were
--      when last tried), limited, unreachable. Counts only, the person's
--      own (own_rows). It is what "does the search work from the runner"
--      is measured by (boardreport.mjs), and what keeps a refusal from
--      being knocked on again for a week (feeds.mjs).
--
-- Nothing here changes a row that exists.

alter table public.board_routes drop constraint if exists board_routes_board_check;
alter table public.board_routes add constraint board_routes_board_check
  check (board in ('linkedin', 'indeed', 'ziprecruiter', 'monster', 'glassdoor'));

alter table public.board_routes drop constraint if exists board_routes_via_check;
alter table public.board_routes add constraint board_routes_via_check
  check (via is null or via in ('apply_url', 'posting_url', 'redirect_param', 'employer_posting', 'employer_posting_near', 'posting_text', 'employer_tenant'));

comment on column public.board_routes.via is
  'How the employer''s own application was found, never by opening the board: apply_url, posting_url (an employer address on the posting), redirect_param (carried in a board redirect already held), employer_posting, employer_posting_near (the same role read from the employer''s own feed), posting_text (named in the posting''s own text), employer_tenant (the same role on the employer''s own list at its hiring system).';

create table if not exists public.board_search_log (
  id bigint generated always as identity primary key,
  user_id uuid not null default public.app_uid() references auth.users (id) on delete cascade,
  board text not null check (board in ('ziprecruiter')),
  at timestamptz not null default now(),
  outcome text not null check (outcome in ('answered', 'refused', 'limited', 'unreachable', 'no_tool', 'error', 'not_asked_refused')),
  http_status integer check (http_status is null or http_status between 0 and 599),
  calls integer not null default 0 check (calls between 0 and 10000),
  postings integer not null default 0 check (postings between 0 and 1000000),
  employers integer not null default 0 check (employers between 0 and 1000000),
  ms integer check (ms is null or ms >= 0)
);

create index if not exists idx_board_search_log_recent on public.board_search_log (user_id, board, at desc);

alter table public.board_search_log enable row level security;
drop policy if exists own_rows on public.board_search_log;
create policy own_rows on public.board_search_log for all to authenticated
  using (user_id = (select public.app_uid()) and (select public.is_active_member()))
  with check (user_id = (select public.app_uid()) and (select public.is_active_member()));
revoke all on public.board_search_log from anon;
revoke all on public.board_search_log from authenticated;
grant select, insert, delete on public.board_search_log to authenticated;
grant all on public.board_search_log to service_role;

comment on table public.board_search_log is
  'How a job board''s own published search answered each time it was asked for a person (ZipRecruiter''s read-only search for assistants, the only one): answered, refused, limited, unreachable. Counts only. feeds.mjs writes it; boardreport.mjs reads it. docs/BOARDS.md.';
