-- The shared description catalogue (migration 140000), on the production
-- structure, after texts.seed.sql. An exception fails the run.
do $$ begin
  if (select count(*) from public.posting_texts) <> 3 then raise exception 'FAIL: backfill kept % entries, not 3', (select count(*) from public.posting_texts); end if;
  if (select description from public.posting_texts where url_hash = public.url_fingerprint('u/shared')) <> 'newer text of the shared posting' then raise exception 'FAIL: backfill did not keep the most recent copy'; end if;
  if (select count(*) from public.jobs where description is null) <> 0 then raise exception 'FAIL: stage 1 changed a posting'; end if;
end $$;

-- A new posting's text goes in; the same address again for a third person adds no entry.
insert into public.jobs (url, title, status, description, user_id) values
  ('u/new', 't', 'new', 'text of a new posting', '00000000-0000-4000-8000-000000000001'),
  ('u/new', 't', 'new', 'text of a new posting', '00000000-0000-4000-8000-000000000003');
-- A reader saving a newer text updates the entry.
update public.jobs set description = 'the employer changed the text' where url = 'u/owner-only';
do $$ begin
  if (select count(*) from public.posting_texts) <> 4 then raise exception 'FAIL: % entries, not 4', (select count(*) from public.posting_texts); end if;
  if (select description from public.posting_texts where url_hash = public.url_fingerprint('u/owner-only')) <> 'the employer changed the text' then raise exception 'FAIL: the newer text did not replace the old'; end if;
end $$;

-- Lean storage cutting a copy does not cut the catalogue's.
select set_config('app.lean_trim', 'on', false);
update public.jobs set description = left(description, 5) where url = 'u/new' and user_id = '00000000-0000-4000-8000-000000000001';
select set_config('app.lean_trim', '', false);
do $$ begin
  if (select description from public.posting_texts where url_hash = public.url_fingerprint('u/new')) <> 'text of a new posting' then raise exception 'FAIL: a cut copy cut the catalogue'; end if;
end $$;

-- A remembered posting that is not saved leaves no text behind.
insert into public.posting_seen (user_id, url_hash, why) values ('00000000-0000-4000-8000-000000000002', public.url_fingerprint('u/far-away'), 'far');
insert into public.jobs (url, title, status, description, user_id) values ('u/far-away', 't', 'new', 'far text', '00000000-0000-4000-8000-000000000002');
do $$ begin
  if exists (select 1 from public.posting_texts where url_hash = public.url_fingerprint('u/far-away')) then raise exception 'FAIL: a posting not saved left its text'; end if;
end $$;

-- full_description: the posting's own text, else the catalogue's.
update public.jobs set description = null where url = 'u/shared' and user_id = '00000000-0000-4000-8000-000000000002';
do $$ begin
  if (select public.full_description(j) from public.jobs j where url = 'u/shared' and user_id = '00000000-0000-4000-8000-000000000002') <> 'newer text of the shared posting' then raise exception 'FAIL: full_description did not fall back to the catalogue'; end if;
  if (select public.full_description(j) from public.jobs j where url = 'u/owner-only') <> 'the employer changed the text' then raise exception 'FAIL: full_description of an own text'; end if;
end $$;

-- Each person reads only the entries of their own postings.
begin;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000002';
set local role authenticated;
do $$ begin
  if exists (select 1 from public.posting_texts where url_hash = public.url_fingerprint('u/owner-only')) then raise exception 'FAIL: a member read the text of a posting only another person has'; end if;
  if not exists (select 1 from public.posting_texts where url_hash = public.url_fingerprint('u/shared')) then raise exception 'FAIL: a member could not read the text of their own posting'; end if;
  if (select public.full_description(j) from public.jobs j where url = 'u/shared') <> 'newer text of the shared posting' then raise exception 'FAIL: full_description as the member'; end if;
end $$;
rollback;
-- A made-up row for an address only another person has gets nothing.
begin;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000002';
set local role authenticated;
do $$
declare fake public.jobs;
begin
  fake.id := gen_random_uuid(); fake.url := 'u/owner-only'; fake.user_id := '00000000-0000-4000-8000-000000000002';
  if public.full_description(fake) is not null then raise exception 'FAIL: a made-up row read another person''s posting text'; end if;
end $$;
rollback;
begin;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000002';
set local role authenticated;
do $$ begin
  insert into public.posting_texts (url_hash, description) values (1, 'planted');
  raise exception 'FAIL: a member wrote to the catalogue';
exception when insufficient_privilege then null;
end $$;
rollback;

select 'texts: all checks passed' as result;
