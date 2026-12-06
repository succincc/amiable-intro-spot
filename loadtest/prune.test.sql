-- The owner's retention windows (migration 20261218100000_retention_owner_windows.sql) on made-up rows, on the
-- production structure. Every row that must be kept is checked by name; an exception fails the run.
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000000a1', 'owner-prune@example.test'),
  ('00000000-0000-4000-8000-0000000000a2', 'member-prune@example.test')
  on conflict do nothing;
insert into public.app_owner values ('00000000-0000-4000-8000-0000000000a1') on conflict do nothing;

insert into public.jobs (url, title, status, found_at, posted_at, updated_at, applied_at, attempts, help_reason, submitted_at, user_id) values
  ('p/go-skipped-15d', 'a', 'skipped', now() - interval '20 days', now() - interval '20 days', now() - interval '15 days', null, 0, null, null, '00000000-0000-4000-8000-0000000000a2'),
  ('p/go-queued-posted-40d', 'b', 'queued', now() - interval '20 days', now() - interval '40 days', now() - interval '1 day', null, 0, null, null, '00000000-0000-4000-8000-0000000000a2'),
  ('p/go-new-posted-31d', 'c', 'new', now() - interval '31 days', now() - interval '31 days', now() - interval '31 days', null, 0, null, null, '00000000-0000-4000-8000-0000000000a2'),
  ('p/keep-skipped-10d', 'd', 'skipped', now() - interval '20 days', now() - interval '20 days', now() - interval '10 days', null, 0, null, null, '00000000-0000-4000-8000-0000000000a2'),
  ('p/keep-queued-posted-20d', 'e', 'queued', now() - interval '20 days', now() - interval '20 days', now() - interval '20 days', null, 0, null, null, '00000000-0000-4000-8000-0000000000a2'),
  ('p/keep-applied-old', 'f', 'applied', now() - interval '90 days', now() - interval '90 days', now() - interval '90 days', now() - interval '80 days', 1, null, null, '00000000-0000-4000-8000-0000000000a2'),
  ('p/keep-tried-old', 'g', 'needs_help', now() - interval '90 days', now() - interval '90 days', now() - interval '90 days', null, 1, 'captcha', null, '00000000-0000-4000-8000-0000000000a2'),
  ('p/keep-unconfirmed-old', 'h', 'skipped', now() - interval '90 days', now() - interval '90 days', now() - interval '90 days', null, 0, 'unconfirmed', null, '00000000-0000-4000-8000-0000000000a2'),
  ('p/keep-pressed-old', 'i', 'skipped', now() - interval '90 days', now() - interval '90 days', now() - interval '90 days', null, 0, null, now() - interval '89 days', '00000000-0000-4000-8000-0000000000a2'),
  ('p/keep-applying-old', 'j', 'applying', now() - interval '90 days', now() - interval '90 days', now() - interval '90 days', null, 0, null, null, '00000000-0000-4000-8000-0000000000a2'),
  ('p/keep-emailed-old', 'k', 'skipped', now() - interval '90 days', now() - interval '90 days', now() - interval '90 days', null, 0, null, null, '00000000-0000-4000-8000-0000000000a2'),
  ('p/keep-found-recently-posted-old', 'l', 'queued', now() - interval '5 days', now() - interval '45 days', now() - interval '5 days', null, 0, null, null, '00000000-0000-4000-8000-0000000000a2');
insert into public.emails (message_id, job_id, user_id)
  select 'prune-m1', id, user_id from public.jobs where url = 'p/keep-emailed-old';

-- A member is refused.
begin;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000a2';
set local role authenticated;
do $$ begin
  perform public.retention_apply('prune');
  raise exception 'FAIL: a member ran the prune';
exception when raise_exception then
  if sqlerrm like 'FAIL%' then raise; end if;
end $$;
rollback;

begin;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000a1';
set local role authenticated;
do $$ begin
  if (public.retention_apply('prune')->>'rows')::int <> 3 then raise exception 'FAIL: prune did not remove 3'; end if;
  if (public.retention_apply('prune')->>'rows')::int <> 0 then raise exception 'FAIL: prune again removed rows'; end if;
end $$;
commit;

do $$
declare
  kept text[] := array['p/keep-skipped-10d', 'p/keep-queued-posted-20d', 'p/keep-applied-old', 'p/keep-tried-old', 'p/keep-unconfirmed-old',
    'p/keep-pressed-old', 'p/keep-applying-old', 'p/keep-emailed-old', 'p/keep-found-recently-posted-old'];
  gone text[] := array['p/go-skipped-15d', 'p/go-queued-posted-40d', 'p/go-new-posted-31d'];
  u text;
begin
  foreach u in array kept loop
    if not exists (select 1 from public.jobs where url = u) then raise exception 'FAIL: % was removed', u; end if;
  end loop;
  foreach u in array gone loop
    if exists (select 1 from public.jobs where url = u) then raise exception 'FAIL: % was kept', u; end if;
  end loop;
  if (select count(*) from public.emails where message_id = 'prune-m1' and job_id is not null) <> 1 then raise exception 'FAIL: email lost its posting'; end if;
  raise notice 'prune: all checks passed';
end $$;
