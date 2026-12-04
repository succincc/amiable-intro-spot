-- Vanguard reconciliation: external_account_connections (20261214100000) and communication_actions (20261214100500)
-- isolation, by behaviour, with made-up people only. An exception fails the run.
--   psql -v ON_ERROR_STOP=1 -f loadtest/vanguard-tables.test.sql

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-00000000f001', 'vg-owner@example.test'),
  ('00000000-0000-4000-8000-00000000f002', 'vg-member-a@example.test'),
  ('00000000-0000-4000-8000-00000000f003', 'vg-member-b@example.test')
on conflict do nothing;
insert into public.app_owner (user_id)
  select '00000000-0000-4000-8000-00000000f001' where not exists (select 1 from public.app_owner);
insert into public.members (user_id, email, full_name, status) values
  ('00000000-0000-4000-8000-00000000f002', 'vg-member-a@example.test', 'Member A Example', 'approved'),
  ('00000000-0000-4000-8000-00000000f003', 'vg-member-b@example.test', 'Member B Example', 'approved')
on conflict do nothing;
insert into public.profile (id, user_id, full_name) values
  (1, '00000000-0000-4000-8000-00000000f002', 'Member A Example'),
  (1, '00000000-0000-4000-8000-00000000f003', 'Member B Example')
on conflict (user_id) do nothing;
insert into public.jobs (id, user_id, url, title) values
  ('00000000-0000-4000-8000-0000000fa001', '00000000-0000-4000-8000-00000000f002', 'https://example.test/a/1', 'Role A'),
  ('00000000-0000-4000-8000-0000000fb001', '00000000-0000-4000-8000-00000000f003', 'https://example.test/b/1', 'Role B')
on conflict do nothing;
-- The trusted server's rows (service_role): one connection each, with sealed-looking tokens.
insert into public.external_account_connections (user_id, provider, status, access_token, refresh_token, scopes)
values
  ('00000000-0000-4000-8000-00000000f002', 'ziprecruiter', 'connected', 'sealed:v1:k1:aaaa', 'sealed:v1:k1:bbbb', '{jobs.search}'),
  ('00000000-0000-4000-8000-00000000f003', 'ziprecruiter', 'connected', 'sealed:v1:k1:cccc', null, '{}')
on conflict (user_id, provider) do nothing;

create or replace function pg_temp.as_user(who uuid) returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', who, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', who::text, true);
  perform set_config('request.headers', '{}', true);
  execute 'set local role authenticated';
end $$;
create or replace function pg_temp.check(ok boolean, what text) returns void
language plpgsql as $$ begin if not coalesce(ok, false) then raise exception 'FAILED: %', what; end if; raise notice 'ok: %', what; end $$;
create or replace function pg_temp.refused(stmt text) returns boolean
language plpgsql as $$ begin execute stmt; return false; exception when others then return true; end $$;

-- external_account_connections
begin;
select pg_temp.as_user('00000000-0000-4000-8000-00000000f002');
select pg_temp.check((select count(*) from public.external_account_connections) = 1, 'vanguard: member A reads only their own platform connection');
select pg_temp.check(pg_temp.refused('select access_token from public.external_account_connections'), 'vanguard: a member cannot read the sealed access token');
select pg_temp.check(pg_temp.refused('select refresh_token from public.external_account_connections'), 'vanguard: a member cannot read the sealed refresh token');
select pg_temp.check(pg_temp.refused($q$update public.external_account_connections set search_enabled = true$q$), 'vanguard: a member cannot change their connection directly');
select pg_temp.check(pg_temp.refused($q$insert into public.external_account_connections (provider) values ('linkedin')$q$), 'vanguard: a member cannot add a connection directly');
rollback;

begin;
select pg_temp.check(pg_temp.refused($q$update public.external_account_connections set apply_enabled = true where provider = 'ziprecruiter'$q$), 'vanguard: application submission can never be switched on, even by the trusted server');
rollback;

begin;
set local role anon;
select pg_temp.check(pg_temp.refused('select id from public.external_account_connections'), 'vanguard: anonymous reads no platform connection');
select pg_temp.check(pg_temp.refused('select id from public.communication_actions'), 'vanguard: anonymous reads no communication record');
rollback;

-- communication_actions
begin;
select pg_temp.as_user('00000000-0000-4000-8000-00000000f002');
insert into public.communication_actions (job_id, kind, key, state) values ('00000000-0000-4000-8000-0000000fa001', 'referral_followup', 'recruiter@acme.test', 'reserved');
select pg_temp.check((select user_id from public.communication_actions limit 1) = '00000000-0000-4000-8000-00000000f002', 'vanguard: a reservation is A''s by default (app_uid)');
select pg_temp.check(pg_temp.refused($q$insert into public.communication_actions (job_id, kind, key, state) values ('00000000-0000-4000-8000-0000000fa001', 'referral_followup', 'recruiter@acme.test', 'reserved')$q$), 'vanguard: the same follow-up cannot be reserved twice');
select pg_temp.check(pg_temp.refused($q$insert into public.communication_actions (user_id, job_id, kind) values ('00000000-0000-4000-8000-00000000f003', '00000000-0000-4000-8000-0000000fb001', 'callback')$q$), 'vanguard: A cannot write a record in B''s name');
select pg_temp.check(pg_temp.refused($q$insert into public.communication_actions (job_id, kind, state) values ('00000000-0000-4000-8000-0000000fa001', 'callback', 'sent')$q$), 'vanguard: only the defined states are accepted');
update public.communication_actions set state = 'done' where kind = 'referral_followup';
select pg_temp.check((select state from public.communication_actions where kind = 'referral_followup') = 'done', 'vanguard: A settles their own reservation');
commit;

begin;
select pg_temp.as_user('00000000-0000-4000-8000-00000000f003');
select pg_temp.check((select count(*) from public.communication_actions) = 0, 'vanguard: member B sees none of A''s communication record');
update public.communication_actions set state = 'cancelled';
select pg_temp.check((select count(*) from public.communication_actions where state = 'cancelled') = 0, 'vanguard: B changes nothing of A''s');
rollback;

select pg_temp.check((select state from public.communication_actions where kind = 'referral_followup') = 'done', 'vanguard: A''s record is unchanged after B''s attempt');
select 'vanguard-tables: done';
