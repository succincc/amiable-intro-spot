-- cert/assess: "Never show me assessments."
--
-- A member's own switch, OFF by default. When ON, ApplyNow completes the
-- questionnaires and forms it can from the verified record, and an
-- application whose employer requires a test the member must take personally
-- (cognitive, skills, coding, personality, video, proctored) is quietly set
-- aside (jobs.skip_reason 'set aside: personal assessment required') instead
-- of asking the member. Set-aside applications stay reopenable.
--
-- Additive and idempotent. The tables' existing row-level security (own rows)
-- and grants cover the new columns; nothing is granted to anon.

alter table public.profile add column if not exists assess_never_show boolean not null default false;

comment on column public.profile.assess_never_show is
  'cert/assess: never show the member an assessment; personal-assessment applications are set aside, reopenable';

-- The member reopened a set-aside application or invitation: never set aside again
-- (a dedicated mark, so no later engine write of last_error or executor_reason can undo it).
alter table public.jobs add column if not exists assess_reopened_at timestamptz;
alter table public.assessments add column if not exists reopened_at timestamptz;
