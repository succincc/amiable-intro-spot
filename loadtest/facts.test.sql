-- profile.facts_at (migration 20261128110000) on the production structure:
-- bookkeeping writes leave it, a fact moves it, a client cannot set it.
insert into auth.users (id, email) values ('00000000-0000-4000-8000-000000000009', 'p@example.test');
insert into public.profile (id, user_id, full_name, resume_text) values (1, '00000000-0000-4000-8000-000000000009', 'Pat Example', 'cashier');
set session_replication_role = replica;
update public.profile set facts_at = now() - interval '10 days', updated_at = now() - interval '10 days';
set session_replication_role = origin;
update public.profile set health_state = 'ok', health_notified_at = now(), interview_holds = '[]'::jsonb, autopilot = true;
do $$ begin
  if (select facts_at from public.profile) > now() - interval '9 days' then raise exception 'FAIL: bookkeeping moved facts_at'; end if;
  if (select updated_at from public.profile) < now() - interval '1 minute' then raise exception 'FAIL: updated_at should still move'; end if;
end $$;
update public.profile set facts_at = now() - interval '400 days';
do $$ begin
  if (select facts_at from public.profile) < now() - interval '11 days' then raise exception 'FAIL: a client set facts_at'; end if;
end $$;
update public.profile set resume_text = 'cashier, three years';
do $$ begin
  if (select facts_at from public.profile) < now() - interval '1 minute' then raise exception 'FAIL: a new resume did not move facts_at'; end if;
end $$;
set session_replication_role = replica;
update public.profile set facts_at = now() - interval '10 days';
set session_replication_role = origin;
update public.profile set citizenship = 'US citizen';
do $$ begin
  if (select facts_at from public.profile) < now() - interval '1 minute' then raise exception 'FAIL: citizenship did not move facts_at'; end if;
end $$;
select 'facts: all checks passed' as result;
