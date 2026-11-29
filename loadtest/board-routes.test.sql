-- The route kept for each job board posting (migration 20261130110000) on
-- made-up rows, on the production structure with every migration applied:
-- each person reads and writes only their own; a hand-off always carries its
-- record and nothing else does; a direct route always says how; a board
-- that is not one of the five is refused (Glassdoor is the fifth, since
-- migration 20261130200500); a posting removed takes its route with it. An
-- exception fails the run.
--
--   psql -d <db> -v ON_ERROR_STOP=1 -f loadtest/board-routes.test.sql

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000000b1', 'owner-br@example.test'),
  ('00000000-0000-4000-8000-0000000000b2', 'member-br@example.test'),
  ('00000000-0000-4000-8000-0000000000b3', 'pending-br@example.test')
on conflict do nothing;
insert into public.members (user_id, email, full_name, status) values
  ('00000000-0000-4000-8000-0000000000b2', 'member-br@example.test', 'Member Example', 'approved'),
  ('00000000-0000-4000-8000-0000000000b3', 'pending-br@example.test', 'Pending Example', 'pending')
on conflict do nothing;
insert into public.jobs (id, user_id, url, title, company, status, ats) values
  ('00000000-0000-4000-8000-00000000b001', '00000000-0000-4000-8000-0000000000b2', 'https://www.linkedin.com/jobs/view/1000000001/', 'Shift Lead', 'Acme Example', 'queued', 'linkedin'),
  ('00000000-0000-4000-8000-00000000b002', '00000000-0000-4000-8000-0000000000b2', 'https://boards.greenhouse.io/acmeexample/jobs/2', 'Shift Lead', 'Acme Example', 'queued', 'greenhouse'),
  ('00000000-0000-4000-8000-00000000b003', '00000000-0000-4000-8000-0000000000b1', 'https://www.indeed.com/viewjob?jk=abc0000003', 'Clerk', 'Example Co', 'queued', 'indeed')
on conflict do nothing;

-- 1. The person keeps a hand-off and a direct route of their own.
begin;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000b2';
set local role authenticated;
insert into public.board_routes (job_id, board, route, handoff)
  values ('00000000-0000-4000-8000-00000000b001', 'linkedin', 'handoff', '{"open_url":"https://www.linkedin.com/jobs/view/1000000001/","ready":[],"to_answer":[]}');
update public.board_routes set route = 'direct', via = 'employer_posting', direct_job_id = '00000000-0000-4000-8000-00000000b002', handoff = null
  where job_id = '00000000-0000-4000-8000-00000000b001';
update public.board_routes set opened_at = now() where job_id = '00000000-0000-4000-8000-00000000b001';
commit;
do $$ begin
  if (select count(*) from public.board_routes where user_id = '00000000-0000-4000-8000-0000000000b2' and route = 'direct' and direct_job_id = '00000000-0000-4000-8000-00000000b002') <> 1 then
    raise exception 'FAIL: the route was not the person''s own';
  end if;
end $$;

-- 2. The shape: a hand-off without its record, a record on a direct route, a
--    direct route that says nothing of how, a sixth board: each refused.
do $$ begin
  begin
    insert into public.board_routes (user_id, job_id, board, route) values ('00000000-0000-4000-8000-0000000000b1', '00000000-0000-4000-8000-00000000b003', 'indeed', 'handoff');
    raise exception 'FAIL: a hand-off was kept without its record';
  exception when check_violation then null;
  end;
  begin
    insert into public.board_routes (user_id, job_id, board, route, via, handoff) values ('00000000-0000-4000-8000-0000000000b1', '00000000-0000-4000-8000-00000000b003', 'indeed', 'direct', 'apply_url', '{}');
    raise exception 'FAIL: a direct route carried a hand-off record';
  exception when check_violation then null;
  end;
  begin
    insert into public.board_routes (user_id, job_id, board, route) values ('00000000-0000-4000-8000-0000000000b1', '00000000-0000-4000-8000-00000000b003', 'indeed', 'direct');
    raise exception 'FAIL: a direct route said nothing of how';
  exception when check_violation then null;
  end;
  begin
    insert into public.board_routes (user_id, job_id, board, route, reason) values ('00000000-0000-4000-8000-0000000000b1', '00000000-0000-4000-8000-00000000b003', 'craigslist', 'pending', 'x');
    raise exception 'FAIL: a board not among the five was kept';
  exception when check_violation then null;
  end;
end $$;
insert into public.board_routes (user_id, job_id, board, route, reason) values ('00000000-0000-4000-8000-0000000000b1', '00000000-0000-4000-8000-00000000b003', 'indeed', 'pending', 'made-up');

-- 3. Another person sees none of it and changes none of it; one not
--    approved, or nobody signed in, sees nothing at all.
begin;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000b2';
set local role authenticated;
do $$ begin
  if (select count(*) from public.board_routes) <> 1 then raise exception 'FAIL: a person saw another''s routes'; end if;
  update public.board_routes set route = 'handoff', handoff = '{}' where user_id = '00000000-0000-4000-8000-0000000000b1';
end $$;
commit;
do $$ begin
  if (select route from public.board_routes where user_id = '00000000-0000-4000-8000-0000000000b1') <> 'pending' then raise exception 'FAIL: a person changed another''s route'; end if;
end $$;
begin;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000b3';
set local role authenticated;
do $$ begin
  if (select count(*) from public.board_routes) <> 0 then raise exception 'FAIL: a person not approved saw routes'; end if;
end $$;
commit;
begin;
set local role anon;
do $$ begin
  begin
    perform count(*) from public.board_routes;
    raise exception 'FAIL: nobody signed in read the routes';
  exception when insufficient_privilege then null;
  end;
end $$;
commit;

-- 4. A posting removed takes its route with it; the employer posting a
--    route pointed to, removed, leaves the route saying it was direct.
delete from public.jobs where id = '00000000-0000-4000-8000-00000000b002';
do $$ begin
  if (select direct_job_id from public.board_routes where job_id = '00000000-0000-4000-8000-00000000b001') is not null then raise exception 'FAIL: a removed employer posting left its id on a route'; end if;
end $$;
delete from public.jobs where id = '00000000-0000-4000-8000-00000000b001';
do $$ begin
  if exists (select 1 from public.board_routes where job_id = '00000000-0000-4000-8000-00000000b001') then raise exception 'FAIL: a removed posting left its route'; end if;
end $$;

select 'board routes: all checks passed' as result;
