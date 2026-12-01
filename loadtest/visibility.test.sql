-- Inbound recruiter visibility (migration 20261204151000) on made-up rows, on
-- the production structure with every migration: off by default; each person
-- sees and changes only their own row; signed out reads nothing; a pending
-- member nothing; an introduction authorisation is one per exact message.
-- An exception fails the run.
--
--   psql -d <db> -v ON_ERROR_STOP=1 -f loadtest/visibility.test.sql

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000000e2', 'member-vis@example.test'),
  ('00000000-0000-4000-8000-0000000000e3', 'pending-vis@example.test'),
  ('00000000-0000-4000-8000-0000000000e4', 'other-vis@example.test')
on conflict do nothing;
insert into public.members (user_id, email, full_name, status) values
  ('00000000-0000-4000-8000-0000000000e2', 'member-vis@example.test', 'Member Example', 'approved'),
  ('00000000-0000-4000-8000-0000000000e3', 'pending-vis@example.test', 'Pending Example', 'pending'),
  ('00000000-0000-4000-8000-0000000000e4', 'other-vis@example.test', 'Other Example', 'approved')
on conflict do nothing;
-- A person's own tables hang from their public.profile row (made at their first
-- sign-in by ensure_workspace), not from the managed users table (Cloud's rule).
insert into public.profile (id, user_id, full_name) values
  (1, '00000000-0000-4000-8000-0000000000e2', 'Member Example'),
  (1, '00000000-0000-4000-8000-0000000000e3', 'Pending Example'),
  (1, '00000000-0000-4000-8000-0000000000e4', 'Other Example')
on conflict (user_id) do nothing;
insert into public.recruiter_visibility (user_id, enabled, public_page, slug, published, fields) values
  ('00000000-0000-4000-8000-0000000000e4', true, true, 'othersslugabcdefghij', '{"headline":"x"}', '{"headline":true}');

-- A new row is off by default, and the person's own.
begin;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000e2';
set local role authenticated;
insert into public.recruiter_visibility (fields) values ('{"headline": true}');
do $$ begin
  if (select count(*) from public.recruiter_visibility) <> 1 then raise exception 'FAIL: saw another person''s row'; end if;
  if (select enabled or public_page or contact_opt_in from public.recruiter_visibility) then raise exception 'FAIL: on by default'; end if;
  update public.recruiter_visibility set enabled = false, published = null where user_id = '00000000-0000-4000-8000-0000000000e4';
  if exists (select 1 from public.recruiter_visibility where user_id = '00000000-0000-4000-8000-0000000000e4') then raise exception 'FAIL: reached another person''s row'; end if;
  begin
    insert into public.recruiter_visibility (user_id) values ('00000000-0000-4000-8000-0000000000e4');
    raise exception 'FAIL: wrote a row for another person';
  exception when insufficient_privilege or unique_violation then null;
  end;
  insert into public.recruiter_intro_auth (draft_hash, recipient_domain) values (repeat('a', 64), 'acme.example');
  begin
    insert into public.recruiter_intro_auth (draft_hash, recipient_domain) values (repeat('a', 64), 'acme.example');
    raise exception 'FAIL: one message authorised twice';
  exception when unique_violation then null;
  end;
  begin
    insert into public.recruiter_intro_auth (draft_hash, recipient_domain) values ('not-a-hash', 'acme.example');
    raise exception 'FAIL: an authorisation without an exact message';
  exception when check_violation then null;
  end;
end $$;
rollback;

-- Signed out: nothing.
begin;
set local role anon;
do $$ begin
  perform 1 from public.recruiter_visibility;
  raise exception 'FAIL: anon could read recruiter_visibility';
exception when insufficient_privilege then null;
end $$;
rollback;

-- Without a workspace: nothing.
begin;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000e3';
set local role authenticated;
do $$ begin
  if (select count(*) from public.recruiter_visibility) <> 0 then raise exception 'FAIL: a pending member read rows'; end if;
  begin
    insert into public.recruiter_visibility (enabled) values (false);
    raise exception 'FAIL: a pending member wrote a row';
  exception when insufficient_privilege then null;
  end;
end $$;
rollback;

do $$ begin
  if (select enabled and published is not null from public.recruiter_visibility where user_id = '00000000-0000-4000-8000-0000000000e4') is not true then raise exception 'FAIL: the other person''s row changed'; end if;
end $$;
select 'visibility: all passed' as result;
