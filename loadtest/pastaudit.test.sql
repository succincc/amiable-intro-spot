-- The private audit of applications already sent (migration
-- 20261129172000), on made-up rows: what each sent application may have
-- rested on (a default fact not confirmed when it was sent, an answer the
-- person never gave that names its employer or was used as it was sent),
-- each person's own rows only, reviewed_at the one thing they can change,
-- and nothing sent, resent or moved. An exception fails the run.
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000000001', 'owner@example.test'),
  ('00000000-0000-4000-8000-000000000002', 'member@example.test');
insert into public.app_owner (user_id) values ('00000000-0000-4000-8000-000000000001');
insert into public.members (user_id, email, full_name, status) values
  ('00000000-0000-4000-8000-000000000002', 'member@example.test', 'Member Example', 'approved');
-- The claiming facts as rows held them before 20261203120500 (the columns' former defaults, never confirmed).
insert into public.profile (id, user_id, full_name, email, work_authorized, needs_sponsorship, veteran_status) values
  (1, '00000000-0000-4000-8000-000000000001', 'Owner Example', 'owner@example.test', 'Yes', 'No', 'I am not a protected veteran'),
  (1, '00000000-0000-4000-8000-000000000002', 'Member Example', 'member@example.test', 'Yes', 'No', 'I am not a protected veteran');
-- The member said everything themselves.
update public.profile set citizenship = 'United States only', date_of_birth = '01/02/1990', state = 'NJ', can_background_check = 'No',
       veteran_status = 'I do not wish to answer', willing_to_relocate = 'Yes', earliest_start = 'Two weeks'
 where user_id = '00000000-0000-4000-8000-000000000002';
-- The owner confirmed being over 18 five days ago.
insert into public.review_marks (user_id, item, state, value, at) values
  ('00000000-0000-4000-8000-000000000001', 'fact:over_18', 'confirmed', 'Yes', now() - interval '5 days');

insert into public.jobs (url, title, company, status, help_reason, applied_at, attempts, user_id) values
  ('o/acme-old',  't', 'Acme Parts', 'applied',    null,          now() - interval '7 days', 1, '00000000-0000-4000-8000-000000000001'),
  ('o/beta-new',  't', 'Beta Foods', 'applied',    null,          now() - interval '1 day',  1, '00000000-0000-4000-8000-000000000001'),
  ('o/uncertain', 't', 'Gamma Co',   'needs_help', 'unconfirmed', null,                      1, '00000000-0000-4000-8000-000000000001'),
  ('o/never',     't', 'Delta Co',   'queued',     null,          null,                      0, '00000000-0000-4000-8000-000000000001'),
  ('m/sent',      't', 'Acme Parts', 'applied',    null,          now() - interval '1 day',  1, '00000000-0000-4000-8000-000000000002');
insert into public.answers (q_key, question, answer, confirmed, generated, last_used, user_id, created_at) values
  -- Said by nobody, naming the employer: linked to the Acme application.
  ('have you ever worked for acme parts', 'Have you ever worked for Acme Parts?', 'No', true, false, null, '00000000-0000-4000-8000-000000000001', now() - interval '10 days'),
  -- Assumed by the model, used as the Beta application was sent.
  ('why do you want to work here', 'Why do you want to work here?', 'Because.', true, true, now() - interval '1 day' + interval '2 minutes', '00000000-0000-4000-8000-000000000001', now() - interval '3 days'),
  -- The person's own: never on the list.
  ('can you work weekends', 'Can you work weekends?', 'Yes', true, false, now() - interval '1 day', '00000000-0000-4000-8000-000000000001', now() - interval '3 days'),
  -- The member's legacy answer naming the employer.
  ('have you ever worked for acme parts', 'Have you ever worked for Acme Parts?', 'No', true, false, null, '00000000-0000-4000-8000-000000000002', now() - interval '10 days');
update public.answers set provenance = 'person' where q_key = 'can you work weekends';
create temporary table was as select url, status, help_reason, attempts, applied_at, last_error from public.jobs;
grant select on was to authenticated;

do $$
declare r jsonb; m jsonb; basis text[];
begin
  set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
  set local role authenticated;
  r := public.audit_past_applications();
  if (r ->> 'sent')::int <> 3 or (r ->> 'rows')::int <> 3 then raise exception 'FAIL: counts %', r; end if;
  if (r ->> 'linked')::int <> 2 or (r ->> 'possible')::int <> 1 then raise exception 'FAIL: evidence counts %', r; end if;
  select x.basis into basis from public.past_application_audit x join public.jobs j on j.id = x.job_id where j.url = 'o/acme-old';
  if not ('removed_rule:resume_complete' = any(basis)) or not ('default_fact:over_18' = any(basis)) or not ('default_fact:work_authorized' = any(basis)) then
    raise exception 'FAIL: the old Acme application rests on %', basis;
  end if;
  select x.basis into basis from public.past_application_audit x join public.jobs j on j.id = x.job_id where j.url = 'o/beta-new';
  if 'default_fact:over_18' = any(basis) then raise exception 'FAIL: a fact confirmed before the send was counted'; end if;
  if not ('assumed_answer' = any(basis)) or 'removed_rule:resume_complete' = any(basis) then raise exception 'FAIL: the Beta application rests on %', basis; end if;
  if exists (select 1 from public.past_application_audit x, jsonb_array_elements(x.answers) e where e ->> 'question' ilike '%weekends%') then raise exception 'FAIL: the person''s own answer is on the list'; end if;
  if exists (select 1 from public.past_application_audit x join public.jobs j on j.id = x.job_id where j.url = 'o/never') then raise exception 'FAIL: an application never sent is on the list'; end if;
  if (select evidence from public.past_application_audit x join public.jobs j on j.id = x.job_id where j.url = 'o/uncertain') <> 'possible' then raise exception 'FAIL: the uncertain one''s evidence'; end if;
  -- The person marks one looked at; nothing else of it can be changed.
  update public.past_application_audit set reviewed_at = now() where job_id = (select id from public.jobs where url = 'o/acme-old');
  begin
    update public.past_application_audit set basis = '{}' where true;
    raise exception 'FAIL: the list itself could be rewritten';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.past_application_audit (job_id, sent_state, evidence) values (gen_random_uuid(), 'sent', 'linked');
    raise exception 'FAIL: a row could be added by hand';
  exception when insufficient_privilege then null;
  end;
  -- Rebuilt: the look is kept.
  r := public.audit_past_applications();
  if (r ->> 'reviewed')::int <> 1 then raise exception 'FAIL: rebuilding lost the look: %', r; end if;
  -- The member: their own row only.
  set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000002';
  m := public.audit_past_applications();
  if (m ->> 'rows')::int <> 1 or (m ->> 'linked')::int <> 1 then raise exception 'FAIL: the member''s audit %', m; end if;
  if (select count(*) from public.past_application_audit) <> 1 then raise exception 'FAIL: the member sees % rows', (select count(*) from public.past_application_audit); end if;
  if exists (select 1 from public.past_application_audit where cardinality(facts) > 0) then raise exception 'FAIL: the member''s own facts were counted as defaults'; end if;
  update public.past_application_audit set reviewed_at = now() where user_id = '00000000-0000-4000-8000-000000000001';
  reset role;
  if (select count(*) from public.past_application_audit where user_id = '00000000-0000-4000-8000-000000000001' and reviewed_at is not null) <> 1 then raise exception 'FAIL: the member marked the owner''s rows'; end if;
  set local role anon;
  begin
    perform count(*) from public.past_application_audit;
    raise exception 'FAIL: the list can be read without signing in';
  exception when insufficient_privilege then null;
  end;
  reset role;
end $$;

-- Nothing was sent, resent or moved.
do $$ begin
  if exists (select 1 from public.jobs j join was w using (url)
              where j.status is distinct from w.status or j.help_reason is distinct from w.help_reason or j.attempts <> w.attempts
                 or j.applied_at is distinct from w.applied_at or j.last_error is distinct from w.last_error) then
    raise exception 'FAIL: the audit changed a posting';
  end if;
end $$;

select 'pastaudit: each person''s sent applications, what they may have rested on, theirs alone, nothing moved';
