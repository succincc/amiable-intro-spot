-- Retention on made-up rows (loadtest/fresh.sh, then this file). Every row
-- that must be kept is checked by name; an exception fails the run.
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000000001', 'owner@example.test'),
  ('00000000-0000-4000-8000-000000000002', 'member@example.test');
insert into public.app_owner values ('00000000-0000-4000-8000-000000000001');
insert into public.members (user_id, email, full_name, status) values
  ('00000000-0000-4000-8000-000000000002', 'member@example.test', 'Member Example', 'approved');

insert into public.jobs (url, title, status, description, tailored_resume, found_at, posted_at, applied_at, attempts, help_reason, user_id) values
  ('u/thin-old-skipped', 'a', 'skipped', repeat('d', 3000), repeat('r', 2000), now() - interval '60 days', now() - interval '60 days', null, 0, null, '00000000-0000-4000-8000-000000000002'),
  ('u/keep-applied', 'b', 'applied', repeat('d', 3000), null, now() - interval '200 days', now() - interval '200 days', now() - interval '190 days', 1, null, '00000000-0000-4000-8000-000000000002'),
  ('u/keep-tried', 'c', 'skipped', repeat('d', 3000), null, now() - interval '200 days', now() - interval '200 days', null, 1, null, '00000000-0000-4000-8000-000000000002'),
  ('u/keep-needs-help', 'd', 'needs_help', repeat('d', 3000), null, now() - interval '200 days', now() - interval '200 days', null, 0, 'captcha', '00000000-0000-4000-8000-000000000001'),
  ('u/thin-not-delete-emailed', 'e', 'new', repeat('d', 3000), null, now() - interval '200 days', now() - interval '200 days', null, 0, null, '00000000-0000-4000-8000-000000000001'),
  ('u/delete-very-old', 'f', 'skipped', repeat('d', 3000), null, now() - interval '200 days', now() - interval '200 days', null, 0, null, '00000000-0000-4000-8000-000000000001'),
  ('u/keep-recent', 'g', 'skipped', repeat('d', 3000), null, now() - interval '10 days', now() - interval '10 days', null, 0, null, '00000000-0000-4000-8000-000000000001'),
  ('u/keep-queued', 'h', 'queued', repeat('d', 3000), null, now() - interval '200 days', now() - interval '200 days', null, 0, null, '00000000-0000-4000-8000-000000000001'),
  ('u/keep-unconfirmed', 'i', 'skipped', repeat('d', 3000), null, now() - interval '200 days', now() - interval '200 days', null, 0, 'unconfirmed', '00000000-0000-4000-8000-000000000001'),
  ('u/keep-posted-recently-found-long-ago', 'j', 'skipped', repeat('d', 3000), null, now() - interval '200 days', now() - interval '5 days', null, 0, null, '00000000-0000-4000-8000-000000000001');
insert into public.emails (message_id, job_id, user_id)
  select 'm1', id, user_id from public.jobs where url = 'u/thin-not-delete-emailed';

-- A member is refused; the owner gets the report.
begin;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000002';
set local role authenticated;
do $$ begin
  perform public.storage_report();
  raise exception 'FAIL: a member read the storage report';
exception when raise_exception then
  if sqlerrm like 'FAIL%' then raise; end if;
end $$;
do $$ begin
  perform public.schema_export();
  raise exception 'FAIL: a member read the structure export';
exception when raise_exception then
  if sqlerrm like 'FAIL%' then raise; end if;
end $$;
do $$ begin
  perform public.retention_apply('thin');
  raise exception 'FAIL: a member ran retention';
exception when raise_exception then
  if sqlerrm like 'FAIL%' then raise; end if;
end $$;
rollback;

begin;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
set local role authenticated;
do $$
declare r jsonb := public.storage_report();
begin
  if (r->'retention'->'thin'->>'rows')::int <> 3 then raise exception 'FAIL: thin rows %', r->'retention'->'thin'; end if;
  if (r->'retention'->'delete'->>'rows')::int <> 1 then raise exception 'FAIL: delete rows %', r->'retention'->'delete'; end if;
  if (r->'jobs'->>'rows')::int <> 10 then raise exception 'FAIL: report changed rows'; end if;
  if (r->>'database_bytes')::bigint <= 0 then raise exception 'FAIL: no size'; end if;
  if (public.retention_apply('thin')->>'rows')::int <> 3 then raise exception 'FAIL: thin did not touch 3'; end if;
  if (public.retention_apply('thin')->>'rows')::int <> 0 then raise exception 'FAIL: thin again touched rows'; end if;
  if (public.retention_apply('delete')->>'rows')::int <> 1 then raise exception 'FAIL: delete did not remove 1'; end if;
  if (public.retention_apply('delete')->>'rows')::int <> 0 then raise exception 'FAIL: delete again removed rows'; end if;
end $$;
commit;

do $$
declare
  kept text[] := array['u/keep-applied', 'u/keep-tried', 'u/keep-needs-help', 'u/keep-recent', 'u/keep-queued', 'u/keep-unconfirmed', 'u/keep-posted-recently-found-long-ago'];
  u text;
begin
  foreach u in array kept loop
    if not exists (select 1 from public.jobs where url = u and description is not null) then
      raise exception 'FAIL: % lost its row or description', u;
    end if;
  end loop;
  if exists (select 1 from public.jobs where url = 'u/delete-very-old') then raise exception 'FAIL: very old row kept'; end if;
  if not exists (select 1 from public.jobs where url = 'u/thin-not-delete-emailed' and description is null) then raise exception 'FAIL: emailed row'; end if;
  if not exists (select 1 from public.jobs where url = 'u/thin-old-skipped' and description is null and tailored_resume is null and title = 'a') then raise exception 'FAIL: thinned row'; end if;
  if (select count(*) from public.emails where job_id is not null) <> 1 then raise exception 'FAIL: email lost its posting'; end if;
  raise notice 'retention: all checks passed';
end $$;
