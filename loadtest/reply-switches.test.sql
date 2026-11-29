-- The switches for automatic replies (migration 20261129160000) on made-up
-- rows, on the production structure with every migration applied: each
-- person reads and changes only their own; every switch starts off; a kind
-- of reply that is not one of the six is refused; an emptied workspace takes
-- its switches with it. An exception fails the run.
--
--   psql -d <db> -v ON_ERROR_STOP=1 -f loadtest/reply-switches.test.sql

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000000a1', 'owner-rs@example.test'),
  ('00000000-0000-4000-8000-0000000000a2', 'member-rs@example.test'),
  ('00000000-0000-4000-8000-0000000000a3', 'pending-rs@example.test')
on conflict do nothing;
insert into public.members (user_id, email, full_name, status) values
  ('00000000-0000-4000-8000-0000000000a2', 'member-rs@example.test', 'Member Example', 'approved'),
  ('00000000-0000-4000-8000-0000000000a3', 'pending-rs@example.test', 'Pending Example', 'pending')
on conflict do nothing;
insert into public.profile (id, user_id, full_name) values
  (1, '00000000-0000-4000-8000-0000000000a2', 'Member Example')
on conflict do nothing;

-- 1. The person switches one kind on: the row is theirs, the rest stay off.
begin;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000a2';
set local role authenticated;
insert into public.reply_switches (scheduling) values (true);
commit;
do $$ begin
  if (select count(*) from public.reply_switches where user_id = '00000000-0000-4000-8000-0000000000a2' and scheduling and not acknowledge and not verified_facts and not interview_details and not follow_up and not offer_details) <> 1 then
    raise exception 'FAIL: the switch was not the person''s own, or others came on with it';
  end if;
end $$;

-- 2. Another person sees none of it and changes none of it; one not approved sees nothing at all.
insert into public.reply_switches (user_id, acknowledge) values ('00000000-0000-4000-8000-0000000000a1', true) on conflict do nothing;
begin;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000a2';
set local role authenticated;
do $$ begin
  if (select count(*) from public.reply_switches) <> 1 then raise exception 'FAIL: a person saw another''s switches'; end if;
  update public.reply_switches set follow_up = true where user_id = '00000000-0000-4000-8000-0000000000a1';
end $$;
commit;
do $$ begin
  if (select follow_up from public.reply_switches where user_id = '00000000-0000-4000-8000-0000000000a1') then raise exception 'FAIL: a person changed another''s switch'; end if;
end $$;
begin;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000a3';
set local role authenticated;
do $$ begin
  if (select count(*) from public.reply_switches) <> 0 then raise exception 'FAIL: a person not approved saw switches'; end if;
  begin
    insert into public.reply_switches (scheduling) values (true);
    raise exception 'FAIL: a person not approved saved a switch';
  exception when insufficient_privilege then null;
  end;
end $$;
commit;
-- Nobody signed in reads nothing.
begin;
set local role anon;
do $$ begin
  begin
    perform 1 from public.reply_switches;
    raise exception 'FAIL: the switches were readable without signing in';
  exception when insufficient_privilege then null;
  end;
end $$;
commit;

-- 3. Only the six kinds are a reply's kind.
do $$ begin
  begin
    insert into public.emails (user_id, message_id, reply_kind) values ('00000000-0000-4000-8000-0000000000a2', 'rs-bad', 'accept_offer');
    raise exception 'FAIL: a reply kind that is not one of the six was stored';
  exception when check_violation then null;
  end;
end $$;

-- 4. An emptied workspace starts with every automatic reply off.
delete from public.profile where user_id = '00000000-0000-4000-8000-0000000000a2';
do $$ begin
  if exists (select 1 from public.reply_switches where user_id = '00000000-0000-4000-8000-0000000000a2') then raise exception 'FAIL: switches outlived the workspace'; end if;
end $$;

select 'reply switches: all checks passed' as result;
