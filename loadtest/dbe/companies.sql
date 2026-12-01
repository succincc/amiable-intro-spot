-- The Companies panel at the size of the live one (fc/dbeff, Workstream 22):
-- 1,861 resolved, 3,763 failed, 438 pending, some skipped candidates on the
-- shared list, and each person's own employer list past the 1,000-row cut
-- (2,400 for the owner, 1,150 for the member). Made-up employers only.
begin;
select setseed(0.4242);
insert into public.company_candidates (name, careers_url, status, ats, token, resolved_url, note, checked_at, user_id)
select 'Employer ' || lpad(g::text, 5, '0') || case when g % 97 = 0 then ', "Inc" (NJ)' else '' end,
       'https://employer' || g || '.example.test/careers',
       s.status,
       case when s.status = 'ok' then (array['greenhouse','lever','workday','icims'])[1 + g % 4] end,
       case when s.status = 'ok' then 'tok' || g end,
       case when s.status = 'ok' and g % 5 <> 0 then 'https://employer' || g || '.example.test/jobs' end,
       case s.status
         when 'failed' then (array['the careers site refused the visit (net::ERR_NAME_NOT_RESOLVED)', 'the careers site refused the visit (HTTP 403)', 'no application system recognised', 'the page did not finish loading', 'the careers site refused the visit (net::ERR_CONNECTION_RESET)'])[1 + g % 5]
         else null end,
       case when s.status = 'pending' and g % 3 = 0 then null else now() - (g % 30) * interval '1 day' end,
       '00000000-0000-4000-8000-0000000000d1'
  from generate_series(1, 6100) g
  cross join lateral (select case when g <= 1861 then 'ok' when g <= 1861 + 3763 then 'failed' when g <= 1861 + 3763 + 438 then 'pending' else 'skipped' end as status) s;
insert into public.companies (name, ats, token, enabled, job_count, last_error, user_id)
select 'Employer ' || lpad(g::text, 5, '0'), 'greenhouse', 'tok' || g, g % 7 <> 0, case when g % 3 = 0 then 0 else g % 40 end,
       case when g % 50 = 0 then 'board answered 404' end, u.id
  from (values ('00000000-0000-4000-8000-0000000000d1'::uuid, 2400), ('00000000-0000-4000-8000-0000000000d2'::uuid, 1150)) u(id, n)
  cross join lateral generate_series(1, u.n) g;
commit;
