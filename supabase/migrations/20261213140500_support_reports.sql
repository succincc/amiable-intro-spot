-- ============================================================================
-- GENESIS (GEN-PANEL, 3 Dec 2026): Beta "Report a Problem".
-- Additive and idempotent: run twice, the second run changes nothing. Nothing
-- in the engine reads this table; the panel feels for it (a database without
-- it answers "reports are not open yet" and nothing else changes).
--
--   support_reports   one row per report a member sends from the panel:
--                       page          the panel path it was sent from
--                       app_version   the panel build it was sent from
--                       description   the member's own words (1..2000)
--                       screenshot_path  a file in the private "support"
--                                     bucket, under the member's own folder
--                                     (<user id>/<uuid>.png|jpg|webp), or null
--                       diag          what the panel attaches, sanitized on the
--                                     server before it is stored (no tokens,
--                                     cookies, keys, other people's addresses)
--                       status        open | seen | closed (the owner's)
--
-- Isolation: grants before row level security; nothing to anon or public. A
-- member inserts and reads their own rows only (app_uid, is_active_member);
-- the owner reads every row and changes the status (is_app_owner). Nobody
-- deletes a report through the API; the row goes with the person's profile
-- (on delete cascade), and their screenshots with memberpurge.server.ts.
-- ============================================================================

set lock_timeout = '5s';

create table if not exists public.support_reports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default public.app_uid() references public.profile (user_id) on delete cascade,
  created_at timestamptz not null default now(),
  page text,
  app_version text,
  description text not null,
  screenshot_path text,
  diag jsonb not null default '{}'::jsonb,
  status text not null default 'open'
);

alter table public.support_reports drop constraint if exists support_reports_description_len;
alter table public.support_reports add constraint support_reports_description_len
  check (length(btrim(description)) between 1 and 2000);
alter table public.support_reports drop constraint if exists support_reports_page_len;
alter table public.support_reports add constraint support_reports_page_len
  check (page is null or length(page) <= 300);
alter table public.support_reports drop constraint if exists support_reports_version_len;
alter table public.support_reports add constraint support_reports_version_len
  check (app_version is null or length(app_version) <= 80);
alter table public.support_reports drop constraint if exists support_reports_status_known;
alter table public.support_reports add constraint support_reports_status_known
  check (status in ('open', 'seen', 'closed'));
alter table public.support_reports drop constraint if exists support_reports_diag_size;
alter table public.support_reports add constraint support_reports_diag_size
  check (jsonb_typeof(diag) = 'object' and pg_column_size(diag) <= 16384);
-- A screenshot is a file in the member's own folder of the private bucket, never anything else.
alter table public.support_reports drop constraint if exists support_reports_screenshot_shape;
alter table public.support_reports add constraint support_reports_screenshot_shape
  check (screenshot_path is null or screenshot_path ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(png|jpg|webp)$');

create index if not exists idx_support_reports_user_at on public.support_reports (user_id, created_at desc);
create index if not exists idx_support_reports_open on public.support_reports (created_at desc) where status = 'open';

revoke all on public.support_reports from public, anon;
grant select, insert on public.support_reports to authenticated;
grant update (status) on public.support_reports to authenticated;
grant all on public.support_reports to service_role;
alter table public.support_reports enable row level security;

drop policy if exists own_rows_read on public.support_reports;
drop policy if exists own_rows_add on public.support_reports;
drop policy if exists owner_reads_all on public.support_reports;
drop policy if exists owner_sets_status on public.support_reports;
create policy own_rows_read on public.support_reports for select to authenticated
  using (user_id = (select public.app_uid()) and (select public.is_active_member()));
create policy own_rows_add on public.support_reports for insert to authenticated
  with check (user_id = (select public.app_uid()) and (select public.is_active_member()) and status = 'open');
create policy owner_reads_all on public.support_reports for select to authenticated
  using ((select public.is_app_owner()));
create policy owner_sets_status on public.support_reports for update to authenticated
  using ((select public.is_app_owner()))
  with check ((select public.is_app_owner()));

-- The screenshots: a private bucket, each member's own folder; the owner reads all.
insert into storage.buckets (id, name, public)
values ('support', 'support', false)
on conflict (id) do nothing;

drop policy if exists "members add own support screenshots" on storage.objects;
create policy "members add own support screenshots" on storage.objects for insert to authenticated
  with check (bucket_id = 'support' and (storage.foldername(name))[1] = (select public.app_uid())::text
    and (select public.is_active_member())
    and name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(png|jpg|webp)$');

drop policy if exists "members read own support screenshots" on storage.objects;
create policy "members read own support screenshots" on storage.objects for select to authenticated
  using (bucket_id = 'support' and (storage.foldername(name))[1] = (select public.app_uid())::text and (select public.is_active_member()));

drop policy if exists "app owner reads support screenshots" on storage.objects;
create policy "app owner reads support screenshots" on storage.objects for select to authenticated
  using (bucket_id = 'support' and (select public.is_app_owner()));
