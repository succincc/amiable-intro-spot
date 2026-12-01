-- Database-efficiency benchmark (fc/dbeff): a synthetic workload at the
-- production scale Lovable measured on 1 Dec 2026 (about 6.5k queued
-- postings for two people), on the production structure (cmp_tpl2 plus
-- every migration since 20261129110000). Made-up people and employers only
-- (example.test addresses, "Employer NNNN"); deterministic (setseed).
--
--   psql -d <db> -v ON_ERROR_STOP=1 -f loadtest/dbe/seed.sql
--
-- Two people: the owner (4,300 queued) and one approved member (2,200
-- queued; a quarter of them the same postings as the owner's, so the shared
-- catalogue of posting texts holds one copy). Around them, what a working
-- record holds: new and in-review postings, a 30-day pile of set-aside ones
-- (some for a place that could not be read), postings waiting on the
-- person, and applications sent with their events and mailbox replies.
-- Descriptions are built from a vocabulary with requirement and preference
-- sections the ranking reads, 2.5-9 KB each, compressible about as real
-- text is.
begin;
select setseed(0.20261201);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000000d1', 'dbe-owner@example.test'),
  ('00000000-0000-4000-8000-0000000000d2', 'dbe-member@example.test');
insert into public.app_owner (user_id) values ('00000000-0000-4000-8000-0000000000d1');
insert into public.members (user_id, email, full_name, status) values ('00000000-0000-4000-8000-0000000000d2', 'dbe-member@example.test', 'Member Synthetic', 'approved');

insert into public.profile (id, user_id, full_name, email, phone, city, state, country, postal_code, work_authorized, needs_sponsorship, over_18, citizenship, resume_text, autopilot, home_state, tailor_resumes, create_accounts, years_experience, education_level, home_lat, home_lon)
values
  (1, '00000000-0000-4000-8000-0000000000d1', 'Owner Synthetic', 'dbe-owner@example.test', '555-010-0001', 'Edison', 'NJ', 'United States', '08817', true, false, true, 'United States',
   E'Owner Synthetic\ndbe-owner@example.test\n\nEXPERIENCE\nOperations Coordinator - Example Logistics (2019 - present)\n- Scheduled shipments with Excel and SQL reports for inventory planning.\n- Trained six associates in customer service and safety.\nData Analyst - Example Retail (2016 - 2019)\n- Built Python and Tableau dashboards for sales and payroll.\n\nSKILLS\nTools: Excel, SQL, Python, Tableau, QuickBooks, Salesforce\nAreas: inventory, scheduling, customer service, reporting, logistics\n\nEDUCATION\nBachelor of Science, Business Administration, Example University, 2016',
   true, 'NJ', false, false, 8, 'Bachelor', 40.5187, -74.4121),
  (1, '00000000-0000-4000-8000-0000000000d2', 'Member Synthetic', 'dbe-member@example.test', '555-010-0002', 'Newark', 'NJ', 'United States', '07102', true, false, true, 'United States',
   E'Member Synthetic\ndbe-member@example.test\n\nEXPERIENCE\nStore Associate - Example Market (2021 - present)\n- Served customers, ran the register and kept inventory counts.\n- Opened and closed the store; cash handling.\n\nSKILLS\nTools: point of sale, Microsoft Office\nAreas: customer service, cash handling, merchandising\n\nEDUCATION\nHigh School Diploma, Example High School, 2020',
   true, 'NJ', false, false, 3, 'High School', 40.7357, -74.1724);

insert into public.search_config (id, user_id, titles, daily_cap, radius_miles, remote_ok, include_remote, auto_apply_score, include_unknown_location, same_state_only)
values
  (1, '00000000-0000-4000-8000-0000000000d1', array['Operations Coordinator','Data Analyst'], 300, 30, true, true, 7, true, false),
  (1, '00000000-0000-4000-8000-0000000000d2', array['Store Associate','Cashier'], 300, 25, true, true, 6, true, false);

insert into public.experience (user_id, company, title, start_date, end_date, details) values
  ('00000000-0000-4000-8000-0000000000d1', 'Example Logistics', 'Operations Coordinator', '2019-03', null, 'Scheduling, inventory, Excel, SQL reporting, vendor management'),
  ('00000000-0000-4000-8000-0000000000d1', 'Example Retail', 'Data Analyst', '2016-06', '2019-02', 'Python, Tableau, payroll and sales dashboards'),
  ('00000000-0000-4000-8000-0000000000d1', 'Example Shop', 'Sales Associate', '2014-01', '2016-05', 'Customer service, point of sale'),
  ('00000000-0000-4000-8000-0000000000d2', 'Example Market', 'Store Associate', '2021-05', null, 'Customer service, cash handling, merchandising'),
  ('00000000-0000-4000-8000-0000000000d2', 'Example Diner', 'Server', '2020-01', '2021-04', 'Customer service, food safety');

-- The vocabulary the descriptions are made of.
create temporary table v_skill(i int, w text);
insert into v_skill select row_number() over () - 1, w from unnest(array[
  'Excel','SQL','Python','Tableau','QuickBooks','Salesforce','SAP','Oracle','Workday','Jira','AutoCAD','Power BI',
  'inventory','scheduling','customer service','forklift','payroll','logistics','procurement','budgeting','forecasting',
  'merchandising','cash handling','food safety','OSHA','HIPAA','GAAP','Lean','Six Sigma','project management',
  'vendor management','data entry','account reconciliation','supply chain','quality assurance','compliance',
  'recruiting','onboarding','benefits administration','CRM','Java','JavaScript','AWS','Azure','Linux','networking',
  'medical terminology','phlebotomy','CDL','warehouse management','point of sale','Microsoft Office','Google Sheets'
]) w;
create temporary table v_word(i int, w text);
insert into v_word select row_number() over () - 1, w from unnest(string_to_array(
  'team growing fast paced environment support daily operations ensure accuracy coordinate with departments ' ||
  'maintain records prepare reports assist customers resolve issues improve processes communicate clearly ' ||
  'manage priorities deliver results collaborate across functions own outcomes plan weekly schedules track ' ||
  'metrics review documents follow procedures train new staff respond to inquiries monitor performance ' ||
  'identify trends build relationships drive improvements handle confidential information meet deadlines ' ||
  'work independently adapt quickly learn new systems contribute ideas uphold standards represent the company ' ||
  'organize files update databases reconcile accounts verify orders process returns stock shelves greet guests ' ||
  'operate equipment inspect deliveries load trucks count inventory answer phones schedule appointments', ' ')) w;

create temporary table v_town(i int, loc text, remote boolean);
insert into v_town values
  (0,'Edison, NJ',false),(1,'Newark, NJ',false),(2,'New Brunswick, NJ',false),(3,'Jersey City, NJ',false),
  (4,'Princeton, NJ',false),(5,'Trenton, NJ',false),(6,'Hoboken, NJ',false),(7,'Morristown, NJ',false),
  (8,'New York, NY',false),(9,'Philadelphia, PA',false),(10,'Piscataway, NJ',false),(11,'Woodbridge, NJ',false),
  (12,'Remote',true),(13,'Remote - US',true),(14,'United States',true),(15,'Remote, United States',true),
  (16,'Austin, TX',false),(17,'Chicago, IL',false),(18,'Paramus, NJ',false),(19,'Elizabeth, NJ',false);

create or replace function pg_temp.words(n int) returns text language sql volatile as $$
  select string_agg(a.w[1 + floor(random() * cardinality(a.w))::int], ' ')
  from generate_series(1, n), (select array_agg(w order by i) as w from v_word) a
$$;
create or replace function pg_temp.skill() returns text language sql volatile as $$
  select a.w[1 + floor(random() * cardinality(a.w))::int] from (select array_agg(w order by i) as w from v_skill) a
$$;
-- One posting's text: about the role, duties, required and preferred
-- qualifications, benefits and the equal-opportunity paragraph.
create or replace function pg_temp.posting(title text, n int, residency boolean) returns text language plpgsql volatile as $$
declare
  t text;
  k int;
begin
  t := 'About the role' || E'\n' || 'Employer ' || n || ' is hiring a ' || title || '. ' || pg_temp.words(40 + floor(random() * 120)::int) || '.' || E'\n\n';
  t := t || 'Responsibilities' || E'\n';
  for k in 1 .. 5 + floor(random() * 8)::int loop
    t := t || '- ' || initcap(pg_temp.words(8 + floor(random() * 14)::int)) || ' using ' || pg_temp.skill() || '.' || E'\n';
  end loop;
  t := t || E'\n' || 'Requirements' || E'\n';
  for k in 1 .. 3 + floor(random() * 5)::int loop
    t := t || case floor(random() * 5)::int
      when 0 then '- ' || (1 + floor(random() * 7)::int) || '+ years of experience with ' || pg_temp.skill() || '.'
      when 1 then '- Must have experience with ' || pg_temp.skill() || ' and ' || pg_temp.skill() || '.'
      when 2 then '- Bachelor''s degree in business or a related field required.'
      when 3 then '- Proficiency in ' || pg_temp.skill() || ' is required.'
      else '- High school diploma or equivalent; ability to ' || pg_temp.words(6) || '.' end || E'\n';
  end loop;
  t := t || E'\n' || 'Preferred Qualifications' || E'\n';
  for k in 1 .. 2 + floor(random() * 4)::int loop
    t := t || '- Experience with ' || pg_temp.skill() || ' preferred; ' || pg_temp.words(6 + floor(random() * 8)::int) || '.' || E'\n';
  end loop;
  if residency then
    t := t || E'\n' || 'This remote position is open only to residents of the following states: TX, FL, AZ, GA.' || E'\n';
  end if;
  t := t || E'\n' || 'Benefits' || E'\n' || pg_temp.words(30 + floor(random() * 90)::int) || '.' || E'\n\n';
  t := t || 'Employer ' || n || ' is an equal opportunity employer. All qualified applicants will receive consideration for employment without regard to race, color, religion, sex, sexual orientation, gender identity, national origin, disability or protected veteran status. ' || pg_temp.words(60 + floor(random() * 260)::int) || '.';
  return t;
end $$;

-- The postings. kind: q queued, n new, r review, s skipped, h needs_help,
-- a applied (and its outcomes). Person 2's first quarter of queued postings
-- are person 1's own postings (same address, one catalogue text).
create temporary table v_plan(uid uuid, kind text, n int, k int);
insert into v_plan
  select '00000000-0000-4000-8000-0000000000d1'::uuid, 'q', 4300, 0 union all
  select '00000000-0000-4000-8000-0000000000d2', 'q', 2200, 0 union all
  select '00000000-0000-4000-8000-0000000000d1', 'n', 220, 10000 union all
  select '00000000-0000-4000-8000-0000000000d2', 'n', 120, 10000 union all
  select '00000000-0000-4000-8000-0000000000d1', 'r', 260, 20000 union all
  select '00000000-0000-4000-8000-0000000000d2', 'r', 90, 20000 union all
  select '00000000-0000-4000-8000-0000000000d1', 's', 5200, 30000 union all
  select '00000000-0000-4000-8000-0000000000d2', 's', 2600, 30000 union all
  select '00000000-0000-4000-8000-0000000000d1', 'h', 420, 50000 union all
  select '00000000-0000-4000-8000-0000000000d2', 'h', 140, 50000 union all
  select '00000000-0000-4000-8000-0000000000d1', 'a', 300, 60000 union all
  select '00000000-0000-4000-8000-0000000000d2', 'a', 60, 60000;

do $$
declare
  p record;
  i int;
  nn int;
  title text;
  town record;
  status text;
  skip text;
  help text;
  dist int;
  posted timestamptz;
  found timestamptz;
  applied timestamptz;
  addr text;
  resid boolean;
  titles text[] := array['Operations Coordinator','Data Analyst','Store Associate','Cashier','Warehouse Associate','Customer Service Representative','Office Manager','Administrative Assistant','Senior Data Analyst','Inventory Specialist','Shift Supervisor','Payroll Specialist','Logistics Coordinator','Retail Sales Associate','Junior Accountant','Director of Operations'];
  ats text[] := array['workday','greenhouse','lever','ashby','icims','smartrecruiters','successfactors','oracle',null];
begin
  for p in select * from v_plan loop
    for i in 0 .. p.n - 1 loop
      nn := p.k + i;
      -- Person 2's first 550 queued postings: the owner's own (shared text).
      if p.uid = '00000000-0000-4000-8000-0000000000d2' and p.kind = 'q' and i < 550 then
        addr := 'https://jobs.example.test/p/' || (1 + i * 7);
      else
        addr := 'https://jobs.example.test/p/' || (case when p.uid = '00000000-0000-4000-8000-0000000000d1' then 1 else 2 end) || '-' || nn;
        if p.uid = '00000000-0000-4000-8000-0000000000d1' and p.kind = 'q' then addr := 'https://jobs.example.test/p/' || (1 + i); end if;
      end if;
      title := titles[1 + floor(random() * array_length(titles, 1))::int];
      select * into town from v_town where v_town.i = floor(random() * 20)::int;
      resid := town.remote and random() < 0.08;
      posted := now() - (random() * 45 || ' days')::interval;
      found := posted + (random() * 2 || ' days')::interval;
      if found > now() then found := now() - interval '1 hour'; end if;
      status := case p.kind when 'q' then 'queued' when 'n' then 'new' when 'r' then 'review' when 's' then 'skipped' when 'h' then 'needs_help' else 'applied' end;
      skip := null; help := null; applied := null;
      dist := case when town.remote then null when town.loc like '%, NJ' then 3 + floor(random() * 25)::int else 40 + floor(random() * 900)::int end;
      if p.kind in ('n', 'r') and random() < 0.35 then dist := null; end if;
      if p.kind = 's' then
        found := now() - (random() * 29 || ' days')::interval;
        skip := case floor(random() * 10)::int
          when 0 then 'location could not be placed: ' || town.loc
          when 1 then 'location not placed yet: kept, and tried again when the map is read better'
          when 2 then 'outside NJ: ' || town.loc
          when 3 then dist || ' mi away (limit 30)'
          else 'below the bar' end;
      end if;
      if p.kind = 'h' then help := (array['incomplete','login','captcha','unconfirmed','assessment'])[1 + floor(random() * 5)::int]; end if;
      if p.kind = 'a' then
        applied := now() - (random() * (case when i < 250 then 30 else 120 end) || ' days')::interval;
        posted := applied - (random() * 20 || ' days')::interval;
        found := applied - interval '6 hours';
        status := case when random() < 0.02 then 'interview' when random() < 0.2 then 'rejected' else 'applied' end;
      end if;
      insert into public.jobs (user_id, url, apply_url, title, company, location, remote, description, source, ats, score, status, skip_reason, help_reason,
                               posted_at, found_at, applied_at, submitted_at, distance_miles, salary_min, salary_max, salary_text, employment_type, confirm_state, ats_match)
      values (p.uid, addr, addr || '/apply', title, 'Employer ' || (nn % 1400), town.loc, town.remote,
              pg_temp.posting(title, nn % 1400, resid), (array['greenhouse','lever','workday','indeed-feed','company-site'])[1 + floor(random() * 5)::int],
              ats[1 + floor(random() * 9)::int], 4 + floor(random() * 7)::int, status, skip, help,
              posted, found, applied, applied, dist,
              case when random() < 0.4 then 35000 + floor(random() * 40000)::int end,
              case when random() < 0.4 then 60000 + floor(random() * 60000)::int end,
              null, case when random() < 0.7 then array['full_time'] when random() < 0.5 then array['part_time'] end,
              case when p.kind = 'a' and random() < 0.6 then 'confirmed' end,
              case when p.kind = 'a' then 40 + floor(random() * 60)::int end)
      on conflict (user_id, url) do nothing;
    end loop;
  end loop;
end $$;

-- Sent events carry what the application was (effectiveness.mjs reads them).
update public.job_events e set detail = jsonb_build_object('score', j.score, 'bar', 7, 'resume', 'none saved')
  from public.jobs j where e.job_id = j.id and e.kind = 'sent';

-- Mailbox replies to about half the applications: receipts, rejections, an interview.
insert into public.emails (user_id, message_id, from_addr, subject, received_at, category, job_id, direction)
select j.user_id, 'dbe-' || j.id || '-' || g, 'noreply@employer.example.test', 'Your application', j.applied_at + (g || ' days')::interval,
       case when j.status = 'interview' and g = 2 then 'interview' when j.status = 'rejected' and g = 2 then 'rejection' else 'application_received' end, j.id, 'in'
  from public.jobs j, generate_series(1, 2) g
 where j.status in ('applied','rejected','interview') and abs(hashtext(j.id::text)) % 2 = 0;

-- Apply runs with the resume each application went with.
insert into public.runs (user_id, kind, status, started_at, ended_at, detail)
select u, 'apply', 'done', now() - (g || ' hours')::interval, now() - (g || ' hours')::interval + interval '20 minutes', '{}'::jsonb
  from unnest(array['00000000-0000-4000-8000-0000000000d1'::uuid, '00000000-0000-4000-8000-0000000000d2'::uuid]) u, generate_series(1, 60) g;

-- The places the postings name, already looked up (the shared cache measure.mjs asks first).
insert into public.geo_cache (place, lat, lon, found) values
  ('edison, nj', 40.5187, -74.4121, true), ('newark, nj', 40.7357, -74.1724, true), ('new brunswick, nj', 40.4862, -74.4518, true),
  ('jersey city, nj', 40.7178, -74.0431, true), ('princeton, nj', 40.3573, -74.6672, true), ('trenton, nj', 40.2204, -74.7643, true),
  ('hoboken, nj', 40.7440, -74.0324, true), ('morristown, nj', 40.7968, -74.4815, true), ('new york, ny', 40.7128, -74.0060, true),
  ('philadelphia, pa', 39.9526, -75.1652, true), ('piscataway, nj', 40.5549, -74.4643, true), ('woodbridge, nj', 40.5576, -74.2846, true),
  ('austin, tx', 30.2672, -97.7431, true), ('chicago, il', 41.8781, -87.6298, true), ('paramus, nj', 40.9445, -74.0754, true),
  ('elizabeth, nj', 40.6640, -74.2107, true)
on conflict (place) do nothing;

commit;
analyze;
