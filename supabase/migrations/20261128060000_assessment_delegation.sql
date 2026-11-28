-- Whether an invitation lets anyone but the candidate complete the
-- assessment, kept apart from ai_stance (whether AI tools may be used while
-- the candidate does it). 'not stated' is treated as 'prohibited'.
alter table public.assessments
  add column if not exists delegation text not null default 'not stated'
    check (delegation in ('permitted', 'prohibited', 'not stated'));
