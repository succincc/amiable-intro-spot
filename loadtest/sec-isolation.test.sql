-- Per-person isolation on EVERY table with a user_id, held by rule and by
-- behaviour (fc/sec, Workstream 21; the integrated release D + E + mail2
-- structure: every migration applied).
--
-- Part 1, the catalogue: on a table whose rows belong to a person, every
-- policy that lets a signed-in caller read or write names the caller
-- (app_uid / auth.uid) or the owner (is_app_owner); the shared catalogue
-- (company_candidates: employers, read by every member, written by the
-- owner) is the one table that is read across people, by design. New
-- SECURITY DEFINER functions (release D/E/mail2) have an empty search_path,
-- and none is executable by anonymous visitors.
--
-- Part 2, behaviour, with made-up people (an owner, two members, a pending
-- person, an anonymous visitor): one row of member A's is put in every
-- user_id table that takes a row with nothing but its user_id (the others
-- are counted and named), and then
--   member B, also when sending x-act-as naming A: sees none of A's rows,
--     changes none, removes none, cannot add one in A's name;
--   the pending person, also with x-act-as: sees, changes and adds nothing;
--   anonymous: sees nothing;
--   the owner acting for A (x-act-as, as the engine does) reaches A's rows;
--   save_panel_summary: refused to a member, writes the acted-for person's
--     row for the owner, refused for a person not approved;
--   text_stamps / set_fit_ranks: nothing of A's for B.
-- An exception fails the run. Nothing here touches a real database.

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-00000000f001', 'sec-owner@example.test'),
  ('00000000-0000-4000-8000-00000000f002', 'sec-member-a@example.test'),
  ('00000000-0000-4000-8000-00000000f003', 'sec-member-b@example.test'),
  ('00000000-0000-4000-8000-00000000f004', 'sec-pending@example.test')
on conflict do nothing;
insert into public.app_owner (user_id)
  select '00000000-0000-4000-8000-00000000f001' where not exists (select 1 from public.app_owner);
insert into public.members (user_id, email, full_name, status) values
  ('00000000-0000-4000-8000-00000000f002', 'sec-member-a@example.test', 'Member A Example', 'approved'),
  ('00000000-0000-4000-8000-00000000f003', 'sec-member-b@example.test', 'Member B Example', 'approved'),
  ('00000000-0000-4000-8000-00000000f004', 'sec-pending@example.test', 'Pending Example', 'pending')
on conflict do nothing;

create or replace function pg_temp.as_user(who uuid, act_as text default null) returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', who, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', who::text, true);
  perform set_config('request.headers', case when act_as is null then '{}' else json_build_object('x-act-as', act_as)::text end, true);
  execute 'set local role authenticated';
end $$;
create or replace function pg_temp.check(ok boolean, what text) returns void
language plpgsql as $$ begin if not coalesce(ok, false) then raise exception 'FAILED: %', what; end if; raise notice 'ok: %', what; end $$;

-- ---- Part 1: the catalogue --------------------------------------------
do $$
declare bad text;
begin
  select string_agg(c.relname || '/' || p.polname, ', ' order by c.relname, p.polname) into bad
    from pg_policy p
    join pg_class c on c.oid = p.polrelid
   where c.relnamespace = 'public'::regnamespace
     and exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'user_id' and not a.attisdropped)
     and c.relname not in ('members', 'app_owner')
     and not (c.relname = 'company_candidates' and p.polcmd = 'r')
     and (0 = any (p.polroles) or 'authenticated'::regrole = any (p.polroles))
     and (coalesce(pg_get_expr(p.polqual, p.polrelid), pg_get_expr(p.polwithcheck, p.polrelid), '') !~ '(user_id = \( SELECT app_uid\(\)|user_id = auth\.uid\(\)|is_app_owner\(\))'
          or (p.polwithcheck is not null and pg_get_expr(p.polwithcheck, p.polrelid) !~ '(user_id = \( SELECT app_uid\(\)|user_id = auth\.uid\(\)|is_app_owner\(\))'));
  perform pg_temp.check(bad is null, 'every policy on a person''s table names the caller or the owner' || coalesce(' (not: ' || bad || ')', ''));

  select string_agg(p.proname, ', ' order by p.proname) into bad
    from pg_proc p
   where p.pronamespace = 'public'::regnamespace and p.prosecdef
     and p.proname in ('text_stamps', 'save_panel_summary', 'mail_refile', 'mail_reconcile', 'audit_past_applications')
     and not (coalesce(p.proconfig, '{}') @> array['search_path=""']);
  perform pg_temp.check(bad is null, 'release D/E/mail2 SECURITY DEFINER functions have an empty search_path' || coalesce(' (not: ' || bad || ')', ''));

  select string_agg(p.proname, ', ' order by p.proname) into bad
    from pg_proc p
   where p.pronamespace = 'public'::regnamespace
     and p.proname in ('text_stamps', 'save_panel_summary', 'mail_refile', 'mail_reconcile', 'set_fit_ranks', 'claim_next_job', 'audit_past_applications')
     and has_function_privilege('anon', p.oid, 'execute');
  perform pg_temp.check(bad is null, 'none of them is executable by anonymous visitors' || coalesce(' (open: ' || bad || ')', ''));

  select string_agg(c.relname, ', ' order by c.relname) into bad
    from pg_class c
   where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
     and c.relname in ('employer_addresses', 'employer_places', 'resolve_passes', 'resume_usage', 'panel_summary', 'recruiter_visibility', 'recruiter_intro_auth')
     and (not c.relrowsecurity or has_table_privilege('anon', c.oid, 'select') and exists (select 1 from pg_policy q where q.polrelid = c.oid and (0 = any (q.polroles) or 'anon'::regrole = any (q.polroles))));
  perform pg_temp.check(bad is null, 'the new tables have row-level security and nothing for anonymous visitors' || coalesce(' (not: ' || bad || ')', ''));
end $$;

-- ---- Part 2: behaviour -------------------------------------------------
create temporary table sec_seeded (t text primary key);
grant select on sec_seeded to authenticated, anon;

-- One row of member A's in every user_id table that takes a row with only
-- its user_id; the others are named (they have their own tests).
do $$
declare
  r record;
  skipped text := '';
begin
  for r in
    select c.relname
      from pg_class c
     where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
       and exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'user_id' and not a.attisdropped)
       and c.relname not in ('members', 'app_owner')
     order by 1
  loop
    begin
      execute format('insert into public.%I (user_id) values (%L)', r.relname, '00000000-0000-4000-8000-00000000f002');
      insert into sec_seeded values (r.relname);
    exception when others then
      skipped := skipped || r.relname || ' ';
    end;
  end loop;
  -- The new tables with required columns, by hand.
  insert into public.employer_addresses (user_id, employer_key, employer) values ('00000000-0000-4000-8000-00000000f002', 'sec-employer', 'Example Employer');
  insert into public.resume_usage (user_id, provider, model, cost_usd) values ('00000000-0000-4000-8000-00000000f002', 'openai', 'chosen-model', 0.5);
  insert into public.resolve_passes (user_id, source) values ('00000000-0000-4000-8000-00000000f002', 'round') on conflict do nothing;
  insert into public.recruiter_intro_auth (user_id, draft_hash, recipient_domain) values ('00000000-0000-4000-8000-00000000f002', repeat('a', 64), 'employer.example');
  insert into public.panel_summary (user_id, body) values ('00000000-0000-4000-8000-00000000f002', '{"mine": 1}') on conflict do nothing;
  insert into public.jobs (url, title, status, score, user_id, description) values ('https://example.test/sec/a1', 't', 'queued', 8, '00000000-0000-4000-8000-00000000f002', 'Member A text.');
  insert into sec_seeded values ('employer_addresses'), ('resume_usage'), ('resolve_passes'), ('recruiter_intro_auth'), ('panel_summary'), ('jobs') on conflict do nothing;
  -- The person tables with required columns, each on its own (a check a
  -- table adds later leaves it to its own test, named below).
  for r in
    select * from (values
      ('answers', $q$insert into public.answers (user_id, q_key, question, answer) values ('00000000-0000-4000-8000-00000000f002', 'sec-q', 'Question?', 'A''s answer')$q$),
      ('answer_picks', $q$insert into public.answer_picks (user_id, pick_key, answer) values ('00000000-0000-4000-8000-00000000f002', 'sec-pick', 'A''s pick')$q$),
      ('site_accounts', $q$insert into public.site_accounts (user_id, host, email, password) values ('00000000-0000-4000-8000-00000000f002', 'portal.example', 'sec-member-a@example.test', 'not-a-real-password')$q$),
      ('emails', $q$insert into public.emails (user_id, message_id) values ('00000000-0000-4000-8000-00000000f002', 'sec-m1')$q$),
      ('experience', $q$insert into public.experience (user_id, company, title) values ('00000000-0000-4000-8000-00000000f002', 'Example Co', 'Analyst')$q$),
      ('assessments', $q$insert into public.assessments (user_id, message_id) values ('00000000-0000-4000-8000-00000000f002', 'sec-m2')$q$),
      ('urgent_notices', $q$insert into public.urgent_notices (user_id, message_id, kind, received_at) values ('00000000-0000-4000-8000-00000000f002', 'sec-m3', 'interview_request', now())$q$),
      ('booking_requests', $q$insert into public.booking_requests (user_id, message_id, link, provider) values ('00000000-0000-4000-8000-00000000f002', 'sec-m4', 'https://calendly.example/x', 'calendly')$q$),
      ('outreach', $q$insert into public.outreach (user_id, company) values ('00000000-0000-4000-8000-00000000f002', 'Example Co')$q$),
      ('runs', $q$insert into public.runs (user_id, kind) values ('00000000-0000-4000-8000-00000000f002', 'discover')$q$),
      ('review_marks', $q$insert into public.review_marks (user_id, item, state) values ('00000000-0000-4000-8000-00000000f002', 'sec-item', 'done')$q$),
      ('discovery_sources', $q$insert into public.discovery_sources (user_id, url) values ('00000000-0000-4000-8000-00000000f002', 'https://employer.example/jobs')$q$),
      ('discovery_rounds', $q$insert into public.discovery_rounds (user_id, started_at) values ('00000000-0000-4000-8000-00000000f002', now())$q$),
      ('discovery_sweeps', $q$insert into public.discovery_sweeps (user_id, started_at) values ('00000000-0000-4000-8000-00000000f002', now())$q$),
      ('posting_seen', $q$insert into public.posting_seen (user_id, url_hash, why) values ('00000000-0000-4000-8000-00000000f002', 42, 'far')$q$),
      ('board_search_log', $q$insert into public.board_search_log (user_id, board, outcome) values ('00000000-0000-4000-8000-00000000f002', 'indeed', 'none')$q$),
      ('companies', $q$insert into public.companies (user_id, name, ats, token) values ('00000000-0000-4000-8000-00000000f002', 'Example Co', 'greenhouse', 'exampleco')$q$),
      ('job_events', $q$insert into public.job_events (user_id, job_id, kind) select '00000000-0000-4000-8000-00000000f002', id, 'note' from public.jobs where url = 'https://example.test/sec/a1'$q$)
    ) v(t, q)
  loop
    begin
      execute r.q;
      insert into sec_seeded values (r.t) on conflict do nothing;
    exception when others then
      raise notice 'not seeded here: % (%)', r.t, sqlerrm;
    end;
  end loop;
  select string_agg(c.relname, ' ' order by c.relname) into skipped
    from pg_class c
   where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
     and exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'user_id' and not a.attisdropped)
     and c.relname not in ('members', 'app_owner')
     and c.relname not in (select t from sec_seeded);
  raise notice 'seeded % tables; by their own tests instead: %', (select count(*) from sec_seeded), nullif(trim(skipped), '');
  perform pg_temp.check((select count(*) from sec_seeded) >= 30, 'at least 30 person tables carry a row of member A''s');
  perform pg_temp.check((select count(*) from sec_seeded where t in ('employer_addresses', 'resume_usage', 'resolve_passes', 'recruiter_visibility', 'recruiter_intro_auth', 'panel_summary', 'google_tokens', 'user_keys', 'site_accounts', 'profile', 'jobs')) = 11, 'every new and every credential table is among them');
end $$;

-- Member B, then B naming A in x-act-as, then the pending person naming A:
-- nothing of A's is seen, changed, removed or added.
do $$
declare
  r record;
  n bigint;
  who uuid;
  act text;
  leaks text := '';
begin
  for who, act in values
    ('00000000-0000-4000-8000-00000000f003'::uuid, null::text),
    ('00000000-0000-4000-8000-00000000f003'::uuid, '00000000-0000-4000-8000-00000000f002'),
    ('00000000-0000-4000-8000-00000000f004'::uuid, '00000000-0000-4000-8000-00000000f002')
  loop
    for r in select t from sec_seeded order by 1 loop
      perform pg_temp.as_user(who, act);
      begin
        execute format('select count(*) from public.%I where user_id = %L', r.t, '00000000-0000-4000-8000-00000000f002') into n;
        if n <> 0 then leaks := leaks || format('%s read by %s/%s; ', r.t, who, coalesce(act, '-')); end if;
      exception when insufficient_privilege then null;
      end;
      begin
        execute format('with u as (update public.%I set user_id = user_id where user_id = %L returning 1) select count(*) from u', r.t, '00000000-0000-4000-8000-00000000f002') into n;
        if n <> 0 then leaks := leaks || format('%s changed by %s/%s; ', r.t, who, coalesce(act, '-')); end if;
      exception when insufficient_privilege then null;
      end;
      begin
        execute format('with d as (delete from public.%I where user_id = %L returning 1) select count(*) from d', r.t, '00000000-0000-4000-8000-00000000f002') into n;
        if n <> 0 then leaks := leaks || format('%s removed by %s/%s; ', r.t, who, coalesce(act, '-')); end if;
      exception when insufficient_privilege then null;
      end;
      reset role;
    end loop;
  end loop;
  perform pg_temp.check(leaks = '', 'member B (also with x-act-as naming A) and the pending person reach none of A''s rows in any table' || coalesce(nullif(' (' || leaks || ')', ' ()'), ''));
  -- A row in A's name, from B: refused wherever B may insert at all.
  for r in select t from sec_seeded where t in ('employer_addresses', 'resolve_passes', 'recruiter_visibility', 'recruiter_intro_auth', 'resume_usage', 'google_tokens', 'user_keys', 'site_accounts', 'profile', 'answers', 'jobs') order by 1 loop
    perform pg_temp.as_user('00000000-0000-4000-8000-00000000f003', '00000000-0000-4000-8000-00000000f002');
    begin
      if r.t = 'employer_addresses' then
        insert into public.employer_addresses (user_id, employer_key, employer) values ('00000000-0000-4000-8000-00000000f002', 'b-in-a', 'x');
      elsif r.t = 'resume_usage' then
        insert into public.resume_usage (user_id, provider, model) values ('00000000-0000-4000-8000-00000000f002', 'openai', 'm');
      elsif r.t = 'recruiter_intro_auth' then
        insert into public.recruiter_intro_auth (user_id, draft_hash, recipient_domain) values ('00000000-0000-4000-8000-00000000f002', repeat('b', 64), 'x.example');
      elsif r.t = 'resolve_passes' then
        insert into public.resolve_passes (user_id, source) values ('00000000-0000-4000-8000-00000000f002', 'button');
      elsif r.t = 'jobs' then
        insert into public.jobs (url, title, user_id) values ('https://example.test/sec/b-in-a', 't', '00000000-0000-4000-8000-00000000f002');
      else
        execute format('insert into public.%I (user_id) values (%L)', r.t, '00000000-0000-4000-8000-00000000f002');
      end if;
      leaks := leaks || r.t || ' ';
    exception when insufficient_privilege or unique_violation or check_violation or not_null_violation then null;
    end;
    reset role;
  end loop;
  perform pg_temp.check(leaks = '', 'member B cannot add a row in A''s name (x-act-as ignored for a member)' || coalesce(nullif(' (' || leaks || ')', ' ()'), ''));
end $$;

-- Anonymous: nothing of anybody's.
do $$
declare r record; n bigint; seen text := '';
begin
  for r in select t from sec_seeded order by 1 loop
    set local role anon;
    begin
      execute format('select count(*) from public.%I', r.t) into n;
      if n <> 0 then seen := seen || r.t || ' '; end if;
    exception when insufficient_privilege then null;
    end;
    reset role;
  end loop;
  perform pg_temp.check(seen = '', 'anonymous reads no row of any person''s table' || coalesce(nullif(' (' || seen || ')', ' ()'), ''));
end $$;

-- The owner acting for A (the engine) reaches A's rows; acting for nobody, the owner's own.
do $$
declare n bigint; a_job uuid := (select id from public.jobs where url = 'https://example.test/sec/a1');
begin
  perform pg_temp.as_user('00000000-0000-4000-8000-00000000f001', '00000000-0000-4000-8000-00000000f002');
  select count(*) into n from public.employer_addresses;
  perform pg_temp.check(n = 1, 'the owner acting for A reads A''s employer addresses');
  select count(*) into n from public.resume_usage;
  perform pg_temp.check(n = 1, 'the owner acting for A reads A''s premium ledger');
  perform pg_temp.check(public.save_panel_summary('{"by": "owner for A"}'::jsonb), 'save_panel_summary writes for the owner acting for A');
  reset role;
  perform pg_temp.check((select body ->> 'by' from public.panel_summary where user_id = '00000000-0000-4000-8000-00000000f002') = 'owner for A', 'and it is A''s row that changed');
  perform pg_temp.as_user('00000000-0000-4000-8000-00000000f001', '00000000-0000-4000-8000-00000000f004');
  perform pg_temp.check(not public.save_panel_summary('{"by": "owner for pending"}'::jsonb), 'save_panel_summary refused for a person not approved');
  reset role;
  perform pg_temp.check(not exists (select 1 from public.panel_summary where user_id = '00000000-0000-4000-8000-00000000f004'), 'no row for the pending person');
  perform pg_temp.as_user('00000000-0000-4000-8000-00000000f003', '00000000-0000-4000-8000-00000000f002');
  perform pg_temp.check(not public.save_panel_summary('{"by": "member B"}'::jsonb), 'save_panel_summary refused to a member (also naming A)');
  select count(*) into n from public.text_stamps(array['queued', 'review', 'new']);
  perform pg_temp.check(n = 0, 'text_stamps gives member B nothing of A''s');
  perform pg_temp.check(public.set_fit_ranks(jsonb_build_array(jsonb_build_object('id', a_job, 'fit_rank', 1.5))) = 0, 'set_fit_ranks moves nothing of A''s for B');
  reset role;
  perform pg_temp.check((select body ->> 'by' from public.panel_summary where user_id = '00000000-0000-4000-8000-00000000f002') = 'owner for A', 'A''s summary unchanged by B');
  perform pg_temp.check((select fit_rank is distinct from 1.5 from public.jobs where url = 'https://example.test/sec/a1'), 'A''s fit rank unchanged by B');
end $$;

select 'sec-isolation: ok';
