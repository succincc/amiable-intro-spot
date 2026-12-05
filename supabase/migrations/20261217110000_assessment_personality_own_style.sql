-- Owner, 5 Dec 2026 (a Traitify questionnaire: "this should be easily answerable"): a personality questionnaire may
-- be completed by ApplyNow (executor 'agent'), answered only from the member's own work style (their "Me / Not Me"
-- answers in onboarding or Profile; workstyle.mjs), where the employer forbade neither AI nor anyone else completing
-- it. The employer's stance stays as it was read ("not stated" is never written as "permitted"). A video interview, a
-- background check and a reference check stay the member's, whatever is said.
--
-- Additive and idempotent: the check only widens (every row it accepted before, it accepts now).
set lock_timeout = '5s';

alter table public.assessments drop constraint if exists assessments_agent_needs_both;
alter table public.assessments add constraint assessments_agent_needs_both
  check (executor <> 'agent' or (
    test_kind not in ('video_interview', 'background_check', 'reference_check')
    and (
      (ai_stance = 'permitted' and delegation = 'permitted' and test_kind <> 'personality')
      or (test_kind in ('work_sample', 'written_questions', 'personality')
          and ai_stance is distinct from 'prohibited' and delegation is distinct from 'prohibited')
    )
  ));
