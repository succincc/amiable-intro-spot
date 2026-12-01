-- Standing answers and the Resolve All pass's record (migration
-- 20261203130000) on made-up rows, on the production structure with every
-- migration applied (the migration applied twice before this runs): the
-- column takes an object only; each person reads and writes only their own
-- pass rows, one a source; a third person reads none; nobody anonymous
-- reads any; an emptied workspace takes them with it. An exception fails
-- the run.
--
--   psql -d <db> -v ON_ERROR_STOP=1 -f loadtest/standing.test.sql

begin;

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000005a1', 's-owner@example.test'),
  ('00000000-0000-4000-8000-0000000005a2', 's-member@example.test'),
  ('00000000-0000-4000-8000-0000000005a3', 's-other@example.test')
on conflict do nothing;
insert into public.app_owner (user_id)
select '00000000-0000-4000-8000-0000000005a1' where not exists (select 1 from public.app_owner);
insert into public.members (user_id, email, full_name, status) values
  ('00000000-0000-4000-8000-0000000005a2', 's-member@example.test', 'Member Example', 'approved'),
  ('00000000-0000-4000-8000-0000000005a3', 's-other@example.test', 'Other Example', 'approved')
on conflict do nothing;
insert into public.profile (id, user_id, full_name, email) values
  (1, '00000000-0000-4000-8000-0000000005a2', 'Member Example', 's-member@example.test'),
  (1, '00000000-0000-4000-8000-0000000005a3', 'Other Example', 's-other@example.test')
on conflict do nothing;

-- 1. The column: an object, or nothing; nothing set for anybody by the migration.
do $$ begin
  if exists (select 1 from public.profile where standing_answers is not null) then
    raise exception 'standing answers were set for somebody by the migration';
  end if;
  begin
    update public.profile set standing_answers = '[1]'::jsonb where user_id = '00000000-0000-4000-8000-0000000005a2';
    raise exception 'a list was taken as standing answers';
  exception when check_violation then null;
  end;
end $$;
update public.profile set standing_answers = '{"drug_screen":{"value":"Yes","at":"2026-12-01T00:00:00Z"}}'::jsonb
 where user_id = '00000000-0000-4000-8000-0000000005a2';

-- 2. Own rows only, one a source.
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000005a2';
insert into public.resolve_passes (source, resolved, released, remaining_count, remaining)
values ('round', 7, 2, 1, '[{"ask":"standing:drug_screen","postings":3}]');
insert into public.resolve_passes (source, resolved, released) values ('button', 9, 4)
on conflict (user_id, source) do update set resolved = excluded.resolved, released = excluded.released;
insert into public.resolve_passes (source, resolved, released) values ('button', 10, 5)
on conflict (user_id, source) do update set resolved = excluded.resolved, released = excluded.released, at = now();
do $$ begin
  if (select count(*) from public.resolve_passes) <> 2 then raise exception 'own pass rows: % not 2', (select count(*) from public.resolve_passes); end if;
  if (select released from public.resolve_passes where source = 'button') <> 5 then raise exception 'the button row was not updated in place'; end if;
  begin
    insert into public.resolve_passes (user_id, source) values ('00000000-0000-4000-8000-0000000005a3', 'round');
    raise exception 'wrote a pass row for somebody else';
  exception when insufficient_privilege or check_violation then null;
  end;
  begin
    insert into public.resolve_passes (source) values ('manual');
    raise exception 'a source that is not round or button was taken';
  exception when check_violation then null;
  end;
  begin
    update public.resolve_passes set released = -1 where source = 'round';
    raise exception 'a negative count was taken';
  exception when check_violation then null;
  end;
end $$;

set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000005a3';
do $$ begin
  if (select count(*) from public.resolve_passes) <> 0 then raise exception 'another person''s pass rows were readable'; end if;
  update public.resolve_passes set released = 99;
  delete from public.resolve_passes;
end $$;
reset role;
do $$ begin
  if (select count(*) from public.resolve_passes where user_id = '00000000-0000-4000-8000-0000000005a2') <> 2 then raise exception 'another person changed or removed this person''s rows'; end if;
  if (select released from public.resolve_passes where user_id = '00000000-0000-4000-8000-0000000005a2' and source = 'button') <> 5 then raise exception 'another person changed a count'; end if;
end $$;

-- 3. Nobody anonymous reads any.
set local role anon;
do $$ begin
  begin
    perform 1 from public.resolve_passes;
    raise exception 'anon read the pass rows';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

-- 4. Removed with the person.
delete from auth.users where id = '00000000-0000-4000-8000-0000000005a2';
do $$ begin
  if exists (select 1 from public.resolve_passes where user_id = '00000000-0000-4000-8000-0000000005a2') then raise exception 'pass rows outlived the person'; end if;
end $$;

select 'standing: ok';
rollback;
