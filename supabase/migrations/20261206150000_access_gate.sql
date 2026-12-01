-- apx/sec (1 Dec 2026; inventory F1, finding S5): the public door's guard
-- (src/lib/accessgate.server.ts, src/routes/api/public/access/request.ts).
--
-- access_attempts: one row per request to join, by a keyed hash of the
-- caller's network address (never the address, never a person). Read and
-- written only by the panel's server (service role); nobody signed in and no
-- anonymous visitor reaches it. Rows older than two days are removed by the
-- route itself. Not a person's table: it has no user_id.
--
-- members.request_ref: the reference the requester was shown; the owner
-- checks it with the person before saying yes. Read through the existing
-- members_read policy (the person themselves, and the owner).
--
-- Additive and idempotent. Without it the route keeps its global limit only.

create table if not exists public.access_attempts (
  id bigint generated always as identity primary key,
  bucket text not null check (bucket ~ '^[0-9a-f]{16,64}$'),
  at timestamptz not null default now()
);

create index if not exists access_attempts_bucket_at on public.access_attempts (bucket, at);
create index if not exists access_attempts_at on public.access_attempts (at);

revoke all on table public.access_attempts from public;
revoke all on table public.access_attempts from anon;
revoke all on table public.access_attempts from authenticated;
grant select, insert, delete on table public.access_attempts to service_role;
alter table public.access_attempts enable row level security;

alter table public.members add column if not exists request_ref text;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'members_request_ref_shape' and conrelid = 'public.members'::regclass) then
    alter table public.members add constraint members_request_ref_shape
      check (request_ref is null or request_ref ~ '^[A-HJKMNP-Z2-9]{8}$');
  end if;
end $$;

comment on table public.access_attempts is 'Requests to join, by keyed hash of the caller address (apx/sec S5); service role only; kept 48 h.';
comment on column public.members.request_ref is 'Reference the requester was shown; the owner checks it with the person before approving (apx/sec S5).';
