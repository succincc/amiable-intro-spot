-- Before migration 140000: two people, postings already holding text.
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000000001', 'owner@example.test'),
  ('00000000-0000-4000-8000-000000000002', 'member@example.test'),
  ('00000000-0000-4000-8000-000000000003', 'other@example.test');
insert into public.app_owner (user_id) values ('00000000-0000-4000-8000-000000000001');
insert into public.members (user_id, email, full_name, status) values
  ('00000000-0000-4000-8000-000000000002', 'member@example.test', 'Member Example', 'approved'),
  ('00000000-0000-4000-8000-000000000003', 'other@example.test', 'Other Example', 'approved');
insert into public.jobs (url, title, status, description, found_at, user_id) values
  ('u/shared', 't', 'queued', 'old text of the shared posting', now() - interval '3 days', '00000000-0000-4000-8000-000000000001'),
  ('u/shared', 't', 'queued', 'newer text of the shared posting', now() - interval '1 day', '00000000-0000-4000-8000-000000000002'),
  ('u/owner-only', 't', 'queued', 'only the owner has this', now(), '00000000-0000-4000-8000-000000000001'),
  ('u/no-found-at', 't', 'queued', 'found when not known', null, '00000000-0000-4000-8000-000000000003');
