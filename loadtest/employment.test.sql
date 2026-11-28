-- Employment type (migration 20261129020000) on the production structure.
insert into auth.users (id, email) values ('00000000-0000-4000-8000-000000000001', 'o@example.test'), ('00000000-0000-4000-8000-000000000002', 'm@example.test');
insert into public.search_config (id, user_id, titles) values (1, '00000000-0000-4000-8000-000000000001', array['Cashier']), (1, '00000000-0000-4000-8000-000000000002', array['Cashier']);
insert into public.jobs (url, title, status, skip_reason, employment_type, user_id) values
  ('u/pt', 't', 'skipped', 'employment type: part-time (not among the chosen)', array['part_time'], '00000000-0000-4000-8000-000000000001'),
  ('u/far', 't', 'skipped', '412 mi away (limit 25)', array['part_time'], '00000000-0000-4000-8000-000000000001'),
  ('u/pt-other', 't', 'skipped', 'employment type: part-time (not among the chosen)', array['part_time'], '00000000-0000-4000-8000-000000000002');
do $$ begin
  if (select employment_unknown from public.search_config where user_id = '00000000-0000-4000-8000-000000000001') is not true then raise exception 'FAIL: unknown types not kept by default'; end if;
  if (select employment_types from public.search_config where user_id = '00000000-0000-4000-8000-000000000001') is not null then raise exception 'FAIL: a choice made for the person'; end if;
  begin
    insert into public.jobs (url, title, status, employment_type, user_id) values ('u/bad', 't', 'new', array['gig'], '00000000-0000-4000-8000-000000000001');
    raise exception 'FAIL: an unknown type word was saved';
  exception when check_violation then null;
  end;
end $$;
-- The owner widens their choice: only their posting set aside for its type comes back.
update public.search_config set employment_types = array['full_time','part_time'] where user_id = '00000000-0000-4000-8000-000000000001';
do $$ begin
  if (select status from public.jobs where url = 'u/pt') <> 'new' then raise exception 'FAIL: the newly wanted posting did not come back'; end if;
  if (select status from public.jobs where url = 'u/far') <> 'skipped' then raise exception 'FAIL: a posting set aside for distance came back'; end if;
  if (select status from public.jobs where url = 'u/pt-other') <> 'skipped' then raise exception 'FAIL: another person''s posting came back'; end if;
end $$;
-- A change of anything else brings nothing back.
update public.jobs set status = 'skipped', skip_reason = 'employment type: part-time (not among the chosen)' where url = 'u/pt';
update public.search_config set daily_cap = 300 where user_id = '00000000-0000-4000-8000-000000000001';
do $$ begin
  if (select status from public.jobs where url = 'u/pt') <> 'skipped' then raise exception 'FAIL: an unrelated change brought a posting back'; end if;
end $$;
select 'employment: all checks passed' as result;
