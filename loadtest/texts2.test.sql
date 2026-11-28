-- Stage 2 (supabase/pending/20261129010000), after texts.test.sql's data.
-- Read as the server, as the engine's server side does (the per-person path is texts.test.sql's).
select set_config('request.jwt.claim.role', 'service_role', false);
do $$ begin
  if exists (select 1 from public.jobs where status not in ('applied','interview','offer','rejected') and description is not null
             and exists (select 1 from public.posting_texts t where t.url_hash = public.url_fingerprint(jobs.url) and t.description = jobs.description))
    then raise exception 'FAIL: a second copy was kept'; end if;
  if exists (select 1 from public.jobs j where public.full_description(j) is null
             and exists (select 1 from public.posting_texts t where t.url_hash = public.url_fingerprint(j.url)))
    then raise exception 'FAIL: a posting lost its text'; end if;
end $$;
-- A new posting keeps no copy; the catalogue has its text.
insert into public.jobs (url, title, status, description, user_id) values ('u/stage2', 't', 'queued', 'stage two text', '00000000-0000-4000-8000-000000000001');
do $$ begin
  if (select description from public.jobs where url = 'u/stage2') is not null then raise exception 'FAIL: a new posting kept its own copy'; end if;
  if (select public.full_description(j) from public.jobs j where url = 'u/stage2') <> 'stage two text' then raise exception 'FAIL: full_description of a new posting'; end if;
end $$;
-- Sent: the copy is taken then, and stays when the employer's text changes.
update public.jobs set status = 'applied', applied_at = now() where url = 'u/stage2';
update public.jobs set description = 'the employer edited it' where url = 'u/owner-only';
do $$ begin
  if (select description from public.jobs where url = 'u/stage2') <> 'stage two text' then raise exception 'FAIL: the sent posting did not keep its text'; end if;
end $$;
insert into public.jobs (url, title, status, description, user_id) values ('u/stage2', 't', 'queued', 'a later reading', '00000000-0000-4000-8000-000000000003');
do $$ begin
  if (select description from public.jobs where url = 'u/stage2' and status = 'applied') <> 'stage two text' then raise exception 'FAIL: a later reading changed what was applied to'; end if;
  if (select description from public.posting_texts where url_hash = public.url_fingerprint('u/stage2')) <> 'a later reading' then raise exception 'FAIL: the catalogue did not follow the later reading'; end if;
end $$;
select 'texts stage 2: all checks passed' as result;
