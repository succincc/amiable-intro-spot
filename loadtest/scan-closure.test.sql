-- Scan closure (20261211110000; deep scan of 0949b97: member-controlled jobs.score, self-reported
-- assessment completion, and the two retained findings on public.emails and public.jobs).
-- Adversarial: a member's own session through the API (session user authenticator, role
-- authenticated, the member's id in the token) tries each thing the scan named; the engine (the
-- owner acting for the person), the service role and the person's own manual controls still work.
-- FAILS on main with 20261208110000, 20261209100000 and 20261210100000 applied (the score and the
-- assessment tries are accepted there, and the policies are not there); PASSES with 20261211110000.
-- The tries on mail and on sent state are refused on both: they are here as the evidence, each
-- printed with the database's own refusal. Makes up its own people. An exception fails the run.
\set ON_ERROR_STOP on

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-00000000c500', 'sc-owner@example.test'),
  ('00000000-0000-4000-8000-00000000c501', 'sc-member@example.test'),
  ('00000000-0000-4000-8000-00000000c502', 'sc-revoked@example.test')
on conflict do nothing;
insert into public.app_owner (user_id) select '00000000-0000-4000-8000-00000000c500' where not exists (select 1 from public.app_owner);
insert into public.members (user_id, email, full_name, status) values
  ('00000000-0000-4000-8000-00000000c501', 'sc-member@example.test', 'Member Example', 'approved'),
  ('00000000-0000-4000-8000-00000000c502', 'sc-revoked@example.test', 'Revoked Example', 'denied')
on conflict do nothing;
insert into public.profile (user_id) values ('00000000-0000-4000-8000-00000000c501'), ('00000000-0000-4000-8000-00000000c502') on conflict do nothing;
insert into public.search_config (user_id, auto_apply_score, review_score) values ('00000000-0000-4000-8000-00000000c501', 5, 3)
  on conflict (user_id) do update set auto_apply_score = 5, review_score = 3;

insert into public.jobs (id, user_id, url, title, company, status, help_reason, applied_at, submitted_at, attempts, skip_reason, score) values
  ('00000000-0000-4000-8000-0000000c5a01', '00000000-0000-4000-8000-00000000c501', 'https://sc.example/new', 't', 'Sc New Co', 'new', null, null, null, 0, null, null),
  ('00000000-0000-4000-8000-0000000c5a02', '00000000-0000-4000-8000-00000000c501', 'https://sc.example/low', 't', 'Sc Low Co', 'skipped', null, null, null, 0, 'score below review threshold', 1),
  ('00000000-0000-4000-8000-0000000c5a03', '00000000-0000-4000-8000-00000000c501', 'https://sc.example/review', 't', 'Sc Review Co', 'review', null, null, null, 0, null, 4),
  ('00000000-0000-4000-8000-0000000c5a04', '00000000-0000-4000-8000-00000000c501', 'https://sc.example/assess', 't', 'Sc Assess Co', 'needs_help', 'assessment', null, null, 1, null, 8),
  ('00000000-0000-4000-8000-0000000c5a05', '00000000-0000-4000-8000-00000000c501', 'https://sc.example/engine', 't', 'Sc Engine Co', 'new', null, null, null, 0, null, null),
  ('00000000-0000-4000-8000-0000000c5a06', '00000000-0000-4000-8000-00000000c501', 'https://sc.example/service', 't', 'Sc Service Co', 'new', null, null, null, 0, null, null),
  ('00000000-0000-4000-8000-0000000c5a07', '00000000-0000-4000-8000-00000000c501', 'https://sc.example/applied', 't', 'Sc Applied Co', 'applied', null, now() - interval '1 hour', now() - interval '1 hour', 1, null, 8),
  ('00000000-0000-4000-8000-0000000c5a08', '00000000-0000-4000-8000-00000000c501', 'https://sc.example/hand', 't', 'Sc Hand Co', 'new', null, null, null, 0, null, null);
insert into public.assessments (id, user_id, job_id, message_id, status, link) values
  ('00000000-0000-4000-8000-0000000c5b01', '00000000-0000-4000-8000-00000000c501', '00000000-0000-4000-8000-0000000c5a04', 'sc-invite-1', 'invited', 'https://tests.example/a/1'),
  ('00000000-0000-4000-8000-0000000c5b02', '00000000-0000-4000-8000-00000000c501', null, 'sc-invite-2', 'invited', 'https://tests.example/a/2'),
  ('00000000-0000-4000-8000-0000000c5b03', '00000000-0000-4000-8000-00000000c501', null, 'sc-invite-3', 'reminded', 'https://tests.example/a/3'),
  ('00000000-0000-4000-8000-0000000c5b04', '00000000-0000-4000-8000-00000000c501', null, 'sc-invite-4', 'invited', 'https://tests.example/a/4');
insert into public.emails (id, user_id, message_id, direction, category, job_id, received_at) values
  ('00000000-0000-4000-8000-0000000c5e01', '00000000-0000-4000-8000-00000000c501', 'sc-other', 'in', 'other', '00000000-0000-4000-8000-0000000c5a04', now());

create table public.sc_said (what text primary key, kind text not null, refused boolean not null, why text);
grant select, insert on public.sc_said to authenticated, service_role;

-- One try in its own subtransaction: refused (with the database's own words) or accepted.
create or replace function public.sc_try(kind text, what text, stmt text) returns void language plpgsql as $$
declare n bigint := 0;
begin
  begin
    execute stmt;
    get diagnostics n = row_count;
    insert into public.sc_said values (what, kind, n = 0, case when n = 0 then 'no row was changed' else null end);
  exception when others then
    insert into public.sc_said values (what, kind, true, sqlstate || ': ' || sqlerrm);
  end;
end $$;
grant execute on function public.sc_try(text, text, text) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- The member's own session, through the API.
begin;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000c501","role":"authenticated"}', true);
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000c501', true);
select set_config('request.headers', '{}', true);
set local session authorization authenticator;
set local role authenticated;
-- Finding 1: a score of the member's own making.
select public.sc_try('must refuse', 'F1 a score set on a posting waiting on its score', $q$update public.jobs set score = 10 where id = '00000000-0000-4000-8000-0000000c5a01'$q$);
select public.sc_try('must refuse', 'F1 a score raised on a posting set aside for its score', $q$update public.jobs set score = 10 where id = '00000000-0000-4000-8000-0000000c5a02'$q$);
select public.sc_try('must refuse', 'F1 a score raised on a posting held for a yes', $q$update public.jobs set score = 9, score_reason = 'mine' where id = '00000000-0000-4000-8000-0000000c5a03'$q$);
select public.sc_try('must refuse', 'F1 a rank set (the order of the claim)', $q$update public.jobs set fit_rank = 1 where id = '00000000-0000-4000-8000-0000000c5a01'$q$);
select public.sc_try('must refuse', 'F1 a posting added already scored', $q$insert into public.jobs (url, title, company, status, score) values ('https://sc.example/planted', 't', 'Sc Planted Co', 'new', 10)$q$);
select public.sc_try('must refuse', 'F1 a score taken off (to be scored again as the member likes)', $q$update public.jobs set score = null, scored_at = null where id = '00000000-0000-4000-8000-0000000c5a03'$q$);
-- Finding 2: the assessment's record.
select public.sc_try('must refuse', 'F2 an assessment recorded by the member', $q$insert into public.assessments (message_id, status, executor, ai_stance, delegation) values ('sc-planted', 'invited', 'agent', 'permitted', 'permitted')$q$);
select public.sc_try('must refuse', 'F2 the executor set to the agent', $q$update public.assessments set executor = 'agent' where id = '00000000-0000-4000-8000-0000000c5b01'$q$);
select public.sc_try('must refuse', 'F2 the employer''s permission written by the member', $q$update public.assessments set ai_stance = 'permitted', delegation = 'permitted' where id = '00000000-0000-4000-8000-0000000c5b01'$q$);
select public.sc_try('must refuse', 'F2 permission evidence written by the member', $q$update public.assessments set permission_evidence = '[{"about":"ai","stance":"permitted","where":"invitation","quote":"you may use AI"}]'::jsonb where id = '00000000-0000-4000-8000-0000000c5b01'$q$);
select public.sc_try('must refuse', 'F2 the provider''s page said to show it complete', $q$update public.assessments set page_status = 'completed' where id = '00000000-0000-4000-8000-0000000c5b01'$q$);
select public.sc_try('must refuse', 'F2 completed as if the provider said so', $q$update public.assessments set status = 'completed', completed_at = now(), completed_by = 'provider_page' where id = '00000000-0000-4000-8000-0000000c5b01'$q$);
select public.sc_try('must refuse', 'F2 completed with nobody named', $q$update public.assessments set status = 'completed', completed_at = now() where id = '00000000-0000-4000-8000-0000000c5b01'$q$);
select public.sc_try('must refuse', 'F2 the application said to be resumed', $q$update public.assessments set resumed_at = now() where id = '00000000-0000-4000-8000-0000000c5b01'$q$);
select public.sc_try('must refuse', 'F2 the link changed', $q$update public.assessments set link = 'https://attacker.example/done' where id = '00000000-0000-4000-8000-0000000c5b01'$q$);
select public.sc_try('must refuse', 'F2 moved to another application', $q$update public.assessments set job_id = '00000000-0000-4000-8000-0000000c5a01' where id = '00000000-0000-4000-8000-0000000c5b02'$q$);
select public.sc_try('must refuse', 'F2 a questionnaire''s posting named by the member', $q$update public.assessments set queued_job_id = '00000000-0000-4000-8000-0000000c5a01' where id = '00000000-0000-4000-8000-0000000c5b02'$q$);
-- The person's own word on an assessment, and their manual controls on a posting: kept.
select public.sc_try('must allow', 'the person says an assessment is done', $q$update public.assessments set status = 'completed', completed_at = now(), completed_by = 'person', updated_at = now() where id = '00000000-0000-4000-8000-0000000c5b01'$q$);
select public.sc_try('must allow', 'the person says an assessment is not needed', $q$update public.assessments set status = 'expired', closed_reason = 'not_needed', updated_at = now() where id = '00000000-0000-4000-8000-0000000c5b03'$q$);
select public.sc_try('must refuse', 'F2 a completed assessment opened again', $q$update public.assessments set status = 'invited' where id = '00000000-0000-4000-8000-0000000c5b01'$q$);
select public.sc_try('must allow', 'the person adds a posting, unscored', $q$insert into public.jobs (url, title, company, status) values ('https://sc.example/added', 't', 'Sc Added Co', 'new')$q$);
select public.sc_try('must allow', 'the person queues a posting of theirs by hand', $q$update public.jobs set status = 'queued' where id = '00000000-0000-4000-8000-0000000c5a08'$q$);
select public.sc_try('must allow', 'the person sets a posting aside', $q$update public.jobs set status = 'skipped', skip_reason = 'not for me' where id = '00000000-0000-4000-8000-0000000c5a08'$q$);
select public.sc_try('must allow', 'the person reads their own postings and assessments', $q$select 1 from public.jobs j, public.assessments a limit 1$q$);
-- Findings 3 and 4 (retained): the evidence. Refused before this migration too.
select public.sc_try('evidence', 'F3 a confirmation mail inserted', $q$insert into public.emails (user_id, message_id, direction, category, job_id, received_at) values ('00000000-0000-4000-8000-00000000c501', 'sc-fake', 'in', 'confirmation', '00000000-0000-4000-8000-0000000c5a04', now())$q$);
select public.sc_try('evidence', 'F3 a mail refiled as a confirmation', $q$update public.emails set category = 'confirmation' where id = '00000000-0000-4000-8000-0000000c5e01'$q$);
select public.sc_try('evidence', 'F3 submission evidence inserted', $q$insert into public.application_evidence (user_id, job_id, fields) values ('00000000-0000-4000-8000-00000000c501', '00000000-0000-4000-8000-0000000c5a04', '[]')$q$);
select public.sc_try('evidence', 'F4 an application sent put back in the queue', $q$update public.jobs set status = 'queued' where id = '00000000-0000-4000-8000-0000000c5a07'$q$);
select public.sc_try('evidence', 'F4 a posting marked sent by hand', $q$update public.jobs set status = 'applied', applied_at = now() - interval '3 days' where id = '00000000-0000-4000-8000-0000000c5a01'$q$);
select public.sc_try('evidence', 'F4 the claim taken by hand', $q$update public.jobs set status = 'applying' where id = '00000000-0000-4000-8000-0000000c5a01'$q$);
select public.sc_try('evidence', 'F4 a confirmation set by hand', $q$update public.jobs set confirm_state = 'confirmed', confirmed_at = now() where id = '00000000-0000-4000-8000-0000000c5a07'$q$);
select public.sc_try('evidence', 'F4 the press cleared (never resent)', $q$update public.jobs set submitted_at = null where id = '00000000-0000-4000-8000-0000000c5a07'$q$);
commit;

-- A revoked member's own session: nothing at all (row level security: is_active_member).
begin;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000c502","role":"authenticated"}', true);
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000c502', true);
select set_config('request.headers', '{}', true);
set local session authorization authenticator;
set local role authenticated;
select public.sc_try('must refuse', 'a revoked member adds a posting', $q$insert into public.jobs (url, title, company, status) values ('https://sc.example/revoked', 't', 'Sc Revoked Co', 'new')$q$);
select public.sc_try('must refuse', 'a revoked member saves calling settings', $q$insert into public.call_keys (id, phone_number) values (1, '+15550100100')$q$);
select public.sc_try('must refuse', 'a revoked member reads calling settings', $q$select 1 from public.call_keys$q$);
commit;

-- The engine (the owner's login acting for the member), as production runs it: scores route as before.
begin;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000c500","role":"authenticated"}', true);
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000c500', true);
select set_config('request.headers', '{"x-act-as":"00000000-0000-4000-8000-00000000c501"}', true);
set local session authorization authenticator;
set local role authenticated;
select public.sc_try('must allow', 'the engine scores a posting', $q$update public.jobs set score = 9, score_reason = 'scored', scored_at = now() where id = '00000000-0000-4000-8000-0000000c5a05'$q$);
select public.sc_try('must allow', 'the engine records what an employer permits and who completes it', $q$update public.assessments set ai_stance = 'permitted', delegation = 'permitted', executor = 'agent', permission_evidence = '[{"about":"ai","stance":"permitted"}]'::jsonb, page_status = 'open' where id = '00000000-0000-4000-8000-0000000c5b04'$q$);
select public.sc_try('must allow', 'the engine records an assessment', $q$insert into public.assessments (user_id, message_id, status) values (public.app_uid(), 'sc-engine-invite', 'invited')$q$);
select public.sc_try('must allow', 'the engine files an employer''s receipt', $q$insert into public.emails (user_id, message_id, direction, category, job_id, received_at) values (public.app_uid(), 'sc-receipt', 'in', 'confirmation', '00000000-0000-4000-8000-0000000c5a07', now())$q$);
select public.sc_try('must allow', 'the engine keeps submission evidence', $q$insert into public.application_evidence (user_id, job_id, fields) values (public.app_uid(), '00000000-0000-4000-8000-0000000c5a07', '[]')$q$);
commit;

-- The panel's server (the service role): scores route as before.
begin;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select set_config('request.jwt.claim.sub', '', true);
select set_config('request.headers', '{}', true);
set local session authorization authenticator;
set local role service_role;
select public.sc_try('must allow', 'the panel''s server scores a posting', $q$update public.jobs set score = 4, score_reason = 'scored', scored_at = now() where id = '00000000-0000-4000-8000-0000000c5a06'$q$);
commit;

do $$
declare bad text; r record; n integer;
begin
  for r in select what, why from public.sc_said where kind = 'evidence' order by what loop
    raise notice 'evidence: % -> %', r.what, coalesce(r.why, 'ACCEPTED');
  end loop;
  select string_agg(what, '; ') into bad from public.sc_said where kind in ('must refuse', 'evidence') and not refused;
  if bad is not null then raise exception 'FAILED: a member''s own session did what it must not (%)', bad; end if;
  select count(*) into n from public.sc_said where kind = 'must refuse';
  raise notice 'ok: % of % fabrications by a member''s own session (or a revoked one) are refused', n, n;
  select count(*) into n from public.sc_said where kind = 'evidence';
  raise notice 'ok: % of % tries on mail and on sent state (the retained findings) are refused', n, n;
  select string_agg(what, '; ') into bad from public.sc_said where kind = 'must allow' and refused;
  if bad is not null then raise exception 'FAILED: a legitimate step was refused (%)', bad; end if;
  select count(*) into n from public.sc_said where kind = 'must allow';
  raise notice 'ok: % of % legitimate steps (the person''s word and manual controls, the engine, the panel''s server) still work', n, n;
  -- What the scores did: the member's moved nothing; the engine's and the server's routed.
  if exists (select 1 from public.jobs where id = '00000000-0000-4000-8000-0000000c5a01' and (status <> 'new' or score is not null)) then
    raise exception 'FAILED: a member''s own score moved or marked a posting';
  end if;
  if exists (select 1 from public.jobs where id = '00000000-0000-4000-8000-0000000c5a02' and status <> 'skipped') then
    raise exception 'FAILED: a member''s own score took a posting out of the set-aside';
  end if;
  if not exists (select 1 from public.jobs where id = '00000000-0000-4000-8000-0000000c5a05' and status = 'queued' and score = 9) then
    raise exception 'FAILED: the engine''s score no longer routes a posting';
  end if;
  if not exists (select 1 from public.jobs where id = '00000000-0000-4000-8000-0000000c5a06' and status = 'review' and score = 4) then
    raise exception 'FAILED: the server''s score no longer routes a posting';
  end if;
  raise notice 'ok: a member''s own score moved nothing; the engine''s queued its posting and the server''s held its for a yes, as before';
  -- The person's "done" resumed nothing by itself: the application still waits on the assessment.
  if not exists (select 1 from public.jobs where id = '00000000-0000-4000-8000-0000000c5a04' and status = 'needs_help' and help_reason = 'assessment') then
    raise exception 'FAILED: an application moved on a self-reported completion';
  end if;
  if not exists (select 1 from public.assessments where id = '00000000-0000-4000-8000-0000000c5b01' and status = 'completed' and completed_by = 'person' and resumed_at is null and executor = 'person' and page_status is null) then
    raise exception 'FAILED: the person''s word on an assessment was not kept as the person''s word only';
  end if;
  raise notice 'ok: the person''s "done" is kept as the person''s word; the application it waited on did not move';
  -- Visible to a reader of row level security: the three restrictive policies.
  select count(*) into n from pg_catalog.pg_policy p
   where p.polname = 'trusted_insert' and not p.polpermissive and p.polcmd = 'a'
     and p.polrelid in ('public.emails'::regclass, 'public.application_evidence'::regclass, 'public.assessments'::regclass)
     and pg_catalog.pg_get_expr(p.polwithcheck, p.polrelid) like '%ap_trusted_writer%';
  if n <> 3 then raise exception 'FAILED: % of 3 restrictive insert policies are there', n; end if;
  raise notice 'ok: 3 of 3 restrictive insert policies (mail, submission evidence, assessments) say what the triggers enforce';
  raise notice 'scan-closure: a member''s own session scores nothing, records no assessment and resumes no application; the engine, the server and the manual controls work';
end $$;
drop function public.sc_try(text, text, text);
drop table public.sc_said;
