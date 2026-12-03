-- member_setup (migration 20261213140000, Genesis GEN-ROLES): each person
-- reads and writes only their own row; anon reads nothing; the search mode is
-- one of three; a person without a row is in Targeted mode (no row = default).
--   psql -d <db with the migrations> -v ON_ERROR_STOP=1 -qtA -f loadtest/member-setup.test.sql
begin;
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000000f1', 'ms-a@example.test'),
  ('00000000-0000-4000-8000-0000000000f2', 'ms-b@example.test')
on conflict do nothing;
insert into public.members (user_id, email, full_name, status) values
  ('00000000-0000-4000-8000-0000000000f1', 'ms-a@example.test', 'A', 'approved'),
  ('00000000-0000-4000-8000-0000000000f2', 'ms-b@example.test', 'B', 'approved')
on conflict do nothing;
insert into public.profile (id, user_id, full_name) values
  (1, '00000000-0000-4000-8000-0000000000f1', 'A'),
  (1, '00000000-0000-4000-8000-0000000000f2', 'B')
on conflict (user_id) do nothing;
insert into public.member_setup (user_id, search_mode, roles) values
  ('00000000-0000-4000-8000-0000000000f2', 'both', '[{"key":"buyer","title":"Buyer","status":"approved"}]');

set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000f1';
set local role authenticated;
do $$
begin
  if exists (select 1 from public.member_setup) then raise exception 'FAILED: another person''s row was readable'; end if;
  insert into public.member_setup (search_mode, onboarding_step, onboarding_done) values ('eligible', 'contact', '{welcome}');
  if (select user_id from public.member_setup) <> '00000000-0000-4000-8000-0000000000f1' then raise exception 'FAILED: the row is not the person''s own'; end if;
  update public.member_setup set search_mode = 'targeted' where user_id = '00000000-0000-4000-8000-0000000000f2';
  begin
    insert into public.member_setup (user_id) values ('00000000-0000-4000-8000-0000000000f2');
    raise exception 'FAILED: a row for another person was accepted';
  exception when insufficient_privilege or unique_violation or check_violation then null;
  end;
  begin
    update public.member_setup set search_mode = 'everything';
    raise exception 'FAILED: an unknown search mode was accepted';
  exception when check_violation then null;
  end;
  raise notice 'ok: own row only, modes checked';
end $$;
reset role;
do $$
begin
  if (select search_mode from public.member_setup where user_id = '00000000-0000-4000-8000-0000000000f2') <> 'both' then raise exception 'FAILED: another person''s row was changed'; end if;
end $$;
set local role anon;
do $$
begin
  perform 1 from public.member_setup;
  raise exception 'FAILED: anon read member_setup';
exception when insufficient_privilege then raise notice 'ok: anon refused';
end $$;
rollback;
select 'member-setup: passed';
