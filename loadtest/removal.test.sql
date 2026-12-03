-- Removing a person (src/lib/members.functions.ts removeMember) on made-up
-- rows, on the production structure (cmp_tpl2 + every migration from
-- 20261129110000). removeMember deletes the login (auth.users), which
-- cascades through every table whose user_id references it, directly or
-- through the person's own public.profile row; the tables whose
-- user_id has no such reference (MEMBER_LEFTOVER_TABLES in
-- src/lib/memberremoval.ts) are emptied of that person by removeMember
-- itself. An exception fails the run.
--
-- o: owner, a: the person removed, b: another person, who keeps everything.
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000000001', 'owner@example.test'),
  ('00000000-0000-4000-8000-00000000000a', 'a@example.test'),
  ('00000000-0000-4000-8000-00000000000b', 'b@example.test');
insert into public.app_owner (user_id) values ('00000000-0000-4000-8000-000000000001');
insert into public.members (user_id, email, full_name, status) values
  ('00000000-0000-4000-8000-00000000000a', 'a@example.test', 'Person A', 'approved'),
  ('00000000-0000-4000-8000-00000000000b', 'b@example.test', 'Person B', 'approved');

-- Each of a and b: a posting, its event, an assessment, a seen posting.
do $$
declare
  u uuid;
  j uuid;
begin
  foreach u in array array['00000000-0000-4000-8000-00000000000a'::uuid, '00000000-0000-4000-8000-00000000000b'::uuid] loop
    insert into public.jobs (user_id, url, title, company, status) values (u, 'https://example.test/' || u, 'Role', 'Employer', 'queued') returning id into j;
    insert into public.job_events (user_id, job_id, kind) values (u, j, 'attempted');
    insert into public.assessments (user_id, job_id, message_id) values (u, j, 'm-' || u);
    insert into public.posting_seen (user_id, url_hash, why) values (u, 42, 'far');
    -- The tables that hang from the person's own profile row (Lovable Cloud: a new
    -- table does not reference the managed users table): a row in each, where it exists.
    insert into public.profile (id, user_id, full_name) values (1, u, 'Person') on conflict (user_id) do nothing;
    if to_regclass('public.panel_summary') is not null then insert into public.panel_summary (user_id) values (u); end if;
    if to_regclass('public.resolve_passes') is not null then insert into public.resolve_passes (user_id, source) values (u, 'button'); end if;
    if to_regclass('public.recruiter_visibility') is not null then insert into public.recruiter_visibility (user_id) values (u); end if;
    if to_regclass('public.member_setup') is not null then insert into public.member_setup (user_id, search_mode) values (u, 'both'); end if;
    if to_regclass('public.recruiter_intro_auth') is not null then insert into public.recruiter_intro_auth (user_id, draft_hash, recipient_domain) values (u, repeat('a', 64), 'example.test'); end if;
    if to_regclass('public.employer_addresses') is not null then insert into public.employer_addresses (user_id, employer_key, employer) values (u, 'example freight', 'Example Freight'); end if;
    if to_regclass('public.support_reports') is not null then insert into public.support_reports (user_id, description) values (u, 'Example report'); end if;
    if to_regclass('public.resume_submissions') is not null then insert into public.resume_submissions (user_id, job_id, text_sha256, mode) values (u, j, repeat('b', 64), 'original'); end if;
  end loop;
end $$;

-- What a person's rows are, table by table: every public table with a user_id.
create function pg_temp.rows_of(p uuid) returns table (tbl text, n bigint) language plpgsql as $$
declare t text;
begin
  for t in select c.table_name from information_schema.columns c join information_schema.tables x using (table_schema, table_name)
           where c.table_schema = 'public' and c.column_name = 'user_id' and x.table_type = 'BASE TABLE' order by 1 loop
    tbl := t;
    execute format('select count(*) from public.%I where user_id = $1', t) into n using p;
    if n > 0 then return next; end if;
  end loop;
end $$;

-- 1. The schema: every table with a user_id either goes with the login, or
--    is one removeMember empties by name (keep in step with memberremoval.ts).
do $$
declare missing text;
begin
  select string_agg(c.table_name, ', ' order by c.table_name) into missing
  from information_schema.columns c join information_schema.tables x using (table_schema, table_name)
  where c.table_schema = 'public' and c.column_name = 'user_id' and x.table_type = 'BASE TABLE'
    and c.table_name not in ('app_owner', 'assessments', 'job_events', 'posting_seen')
    and not exists (
      select 1 from pg_constraint k join pg_attribute a on a.attrelid = k.conrelid and a.attnum = any (k.conkey)
      where k.contype = 'f' and k.conrelid = format('public.%I', c.table_name)::regclass and a.attname = 'user_id'
        and k.confdeltype = 'c'
        and (k.confrelid = 'auth.users'::regclass
             -- or through the person's own profile row, which itself goes with the login
             or (k.confrelid = 'public.profile'::regclass and exists (
                   select 1 from pg_constraint pk join pg_attribute pa on pa.attrelid = pk.conrelid and pa.attnum = any (pk.conkey)
                   where pk.contype = 'f' and pk.conrelid = 'public.profile'::regclass and pa.attname = 'user_id'
                     and pk.confrelid = 'auth.users'::regclass and pk.confdeltype = 'c'))));
  if missing is not null then raise exception 'FAIL: user_id not removed with the login and not emptied by removeMember: %', missing; end if;
end $$;

-- 2. The login deleted (what auth.admin.deleteUser does): what is left of a
--    is exactly the leftover tables, and b keeps all of theirs.
do $$
declare
  before_b bigint;
  left_a text;
begin
  select sum(n) into before_b from pg_temp.rows_of('00000000-0000-4000-8000-00000000000b');
  delete from auth.users where id = '00000000-0000-4000-8000-00000000000a';
  select string_agg(tbl, ',' order by tbl) into left_a from pg_temp.rows_of('00000000-0000-4000-8000-00000000000a');
  if coalesce(left_a, '') <> 'assessments,job_events,posting_seen' then
    raise exception 'FAIL: after the login went, a still has rows in: %', left_a;
  end if;
  raise notice 'login deleted: the person''s rows left behind by the cascade: %', left_a;
  if (select sum(n) from pg_temp.rows_of('00000000-0000-4000-8000-00000000000b')) <> before_b then raise exception 'FAIL: b touched by the cascade'; end if;
  perform set_config('t.before_b', before_b::text, false);
end $$;

-- 3. removeMember's own clean-up (the same three deletes, by user_id): nothing
--    of a is left anywhere; b is untouched; the owner too.
delete from public.assessments where user_id = '00000000-0000-4000-8000-00000000000a';
delete from public.job_events where user_id = '00000000-0000-4000-8000-00000000000a';
delete from public.posting_seen where user_id = '00000000-0000-4000-8000-00000000000a';
do $$
begin
  if exists (select 1 from pg_temp.rows_of('00000000-0000-4000-8000-00000000000a')) then raise exception 'FAIL: a still has rows'; end if;
  if exists (select 1 from public.members where user_id = '00000000-0000-4000-8000-00000000000a') then raise exception 'FAIL: a still listed'; end if;
  if (select sum(n) from pg_temp.rows_of('00000000-0000-4000-8000-00000000000b'))::text <> current_setting('t.before_b') then raise exception 'FAIL: b touched'; end if;
  if not exists (select 1 from public.app_owner where user_id = '00000000-0000-4000-8000-000000000001') then raise exception 'FAIL: owner touched'; end if;
  raise notice 'removal: OK (nothing of the person left; the other person and the owner untouched)';
end $$;
