-- ============================================================================
-- Assessments: deadlines kept, more kinds told apart, and done when the
-- person says so (src/lib/assessagent.ts, assessagent.server.ts,
-- assessments.functions.ts).
--
--   test_kind          two more kinds, both the person's own whatever is
--                      said: background_check (consent, and identity details
--                      this program never types) and reference_check (their
--                      referees are theirs to name). The database refuses the
--                      agent for them as it does for a recorded video or a
--                      personality questionnaire, and still refuses the agent
--                      for anything without BOTH permissions in writing.
--   final_reminded_at  the reminder three hours before it is due (three days
--                      ahead is early_reminded_at and the last day is
--                      reminded_at, as before)
--   nudges, nudged_at  where the invitation states no deadline: a note that
--                      it is still open, two at most
--   due_from           where due_at came from: stated (the invitation's own
--                      words) or null
--   closed_reason      why one that was not completed stopped being open:
--                      past_due, page_expired, rejected (the application was
--                      turned down), not_needed (the person set it aside)
--   completed_by       may now also be person: they said they did it
--
-- Structure only: no existing row changes.
-- ============================================================================

set lock_timeout = '5s';

alter table public.assessments
  add column if not exists final_reminded_at timestamptz,
  add column if not exists nudges smallint not null default 0,
  add column if not exists nudged_at timestamptz,
  add column if not exists due_from text,
  add column if not exists closed_reason text;

alter table public.assessments drop constraint if exists assessments_test_kind_check;
alter table public.assessments add constraint assessments_test_kind_check
  check (test_kind in ('screening_questionnaire', 'skills_test', 'cognitive', 'personality', 'video_interview', 'coding', 'work_sample', 'written_questions', 'background_check', 'reference_check', 'unknown'));

-- The agent only where the employer expressly permits both, in writing, and
-- never for what is the person's own whatever is said.
alter table public.assessments drop constraint if exists assessments_agent_needs_both;
alter table public.assessments add constraint assessments_agent_needs_both
  check (executor <> 'agent' or (ai_stance = 'permitted' and delegation = 'permitted'
    and test_kind not in ('video_interview', 'personality', 'background_check', 'reference_check')));

alter table public.assessments drop constraint if exists assessments_completed_by_check;
alter table public.assessments add constraint assessments_completed_by_check
  check (completed_by is null or completed_by in ('employer_email', 'provider_email', 'provider_page', 'form_engine', 'person'));

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'assessments_nudges_check') then
    alter table public.assessments add constraint assessments_nudges_check check (nudges between 0 and 2);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'assessments_due_from_check') then
    alter table public.assessments add constraint assessments_due_from_check check (due_from is null or due_from in ('stated'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'assessments_closed_reason_check') then
    alter table public.assessments add constraint assessments_closed_reason_check
      check (closed_reason is null or closed_reason in ('past_due', 'page_expired', 'rejected', 'not_needed'));
  end if;
end $$;

comment on column public.assessments.closed_reason is
  'Why an assessment that was not completed stopped being open: past_due | page_expired | rejected | not_needed.';
