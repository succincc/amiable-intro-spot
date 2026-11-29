-- Postings found on the major job boards (LinkedIn, Indeed, ZipRecruiter,
-- Monster): the route each one was given, and, for a hand-off, what is
-- ready for the person (boardroute.mjs, docs/BOARDS.md).
--
-- None of the four boards lets a third party apply for a candidate, so a
-- board posting goes one of two ways:
--   direct  — the employer's own application was found without opening the
--             board (an employer address on the posting, one carried in a
--             board redirect, or the same role read from the employer's own
--             feed: direct_job_id). The engine applies there as usual.
--   handoff — the person applies on the board themselves: the posting is
--             on their "apply yourself" list (jobs.help_reason
--             'apply_yourself') with `handoff` holding the resume kind, the
--             answers they verified, the questions left to them, and the
--             link that opens the posting.
--   pending — the employer is known; its own feed is read first (48 hours
--             at most, then direct or handoff).
--
-- One row per posting, the person's own (RLS own_rows). Written by the
-- engine with the person's session; the panel reads it and may set
-- opened_at (the person opened the posting from the list).

create table if not exists public.board_routes (
  user_id uuid not null default public.app_uid() references auth.users (id) on delete cascade,
  job_id uuid not null references public.jobs (id) on delete cascade,
  board text not null check (board in ('linkedin', 'indeed', 'ziprecruiter', 'monster')),
  route text not null check (route in ('direct', 'pending', 'handoff')),
  via text check (via is null or via in ('apply_url', 'posting_url', 'redirect_param', 'employer_posting')),
  direct_job_id uuid references public.jobs (id) on delete set null,
  dest_ats text check (dest_ats is null or length(dest_ats) <= 40),
  reason text check (reason is null or length(reason) <= 400),
  handoff jsonb check (handoff is null or jsonb_typeof(handoff) = 'object'),
  decided_at timestamptz not null default now(),
  opened_at timestamptz,
  primary key (user_id, job_id),
  check ((route = 'handoff') = (handoff is not null)),
  check (route <> 'direct' or via is not null)
);

create index if not exists idx_board_routes_route on public.board_routes (user_id, route);
create index if not exists idx_board_routes_direct on public.board_routes (direct_job_id) where direct_job_id is not null;

alter table public.board_routes enable row level security;
drop policy if exists own_rows on public.board_routes;
create policy own_rows on public.board_routes for all to authenticated
  using (user_id = (select public.app_uid()) and (select public.is_active_member()))
  with check (user_id = (select public.app_uid()) and (select public.is_active_member()));
revoke all on public.board_routes from anon;
grant select, insert, update, delete on public.board_routes to authenticated;
grant all on public.board_routes to service_role;

comment on table public.board_routes is
  'Route given to each posting found on LinkedIn, Indeed, ZipRecruiter or Monster: direct (employer''s own application, found without opening the board) or handoff (the person applies on the board themselves, with resume and verified answers ready). boardroute.mjs, docs/BOARDS.md.';
