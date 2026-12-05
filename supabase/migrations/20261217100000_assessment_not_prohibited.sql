-- Owner, 5 Dec 2026: an assessment is completed for the member unless it says AI or anyone else may not be used.
-- A written exercise or a work sample may now be recorded as completed by ApplyNow (executor 'agent') where the
-- employer forbade neither AI nor anyone else completing it, with the employer's stance kept as it was read
-- ("not stated" stays "not stated"; it is never written as "permitted"). Everything else is as before: both
-- permissions in writing for any other kind, and never a video interview, a personality assessment, a background
-- check or a reference check.
--
-- Additive and idempotent: the check only widens (every row it accepted before, it accepts now).
set lock_timeout = '5s';

alter table public.assessments drop constraint if exists assessments_agent_needs_both;
alter table public.assessments add constraint assessments_agent_needs_both
  check (executor <> 'agent' or (
    test_kind not in ('video_interview', 'personality', 'background_check', 'reference_check')
    and (
      (ai_stance = 'permitted' and delegation = 'permitted')
      or (test_kind in ('work_sample', 'written_questions')
          and ai_stance is distinct from 'prohibited' and delegation is distinct from 'prohibited')
    )
  ));
