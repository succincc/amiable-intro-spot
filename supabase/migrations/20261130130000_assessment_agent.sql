-- ============================================================================
-- The assessment agent (src/lib/assessagent.ts, assessagent.server.ts).
--
-- Each assessment record gains what the agent decided and why:
--
--   provider_key        the provider in this program's own words (hirevue,
--                       shl, criteria, ...), null when none is known
--   test_kind           screening_questionnaire, skills_test, cognitive,
--                       personality, video_interview, coding, work_sample,
--                       written_questions or unknown
--   permission_evidence where each statement on AI assistance and on
--                       delegated completion was read (the invitation or the
--                       provider's candidate page), its stance, a hash of
--                       the quoted words and the words themselves, for the
--                       person alone (own_rows). Never printed in a log.
--   executor            who completes it: the person (the default), the
--                       existing form engine (a factual screening
--                       questionnaire only), or the agent (only where the
--                       employer expressly permits BOTH AI assistance and
--                       delegated completion; the database refuses it
--                       otherwise)
--   executor_reason     why, as a short code
--   brief               the preparation brief for the person
--   queued_job_id       the form engine's job for a factual questionnaire:
--                       its submission evidence is that job's
--   page_checked_at / page_status   the last reading of the candidate page
--   early_reminded_at   the reminder three days before it is due
--   completed_by        what showed it done
--   submission          the form engine's submission evidence (times only)
--   resumed_at          when the application waiting on it was put back in
--                       the queue
--   source              email (an invitation) or portal (an application
--                       stopped at the employer's own assessment step)
--
-- And the call setup gains the jurisdiction its disclosures follow, and the
-- version of the assistant's instructions last sent to the voice service.
-- Structure only: no existing row changes.
-- ============================================================================

set lock_timeout = '5s';

alter table public.assessments
  add column if not exists provider_key text,
  add column if not exists test_kind text not null default 'unknown',
  add column if not exists permission_evidence jsonb not null default '[]'::jsonb,
  add column if not exists executor text not null default 'person',
  add column if not exists executor_reason text,
  add column if not exists brief jsonb,
  add column if not exists queued_job_id uuid references public.jobs(id) on delete set null,
  add column if not exists page_checked_at timestamptz,
  add column if not exists page_status text,
  add column if not exists early_reminded_at timestamptz,
  add column if not exists completed_by text,
  add column if not exists submission jsonb,
  add column if not exists resumed_at timestamptz,
  add column if not exists source text not null default 'email';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'assessments_test_kind_check') then
    alter table public.assessments add constraint assessments_test_kind_check
      check (test_kind in ('screening_questionnaire', 'skills_test', 'cognitive', 'personality', 'video_interview', 'coding', 'work_sample', 'written_questions', 'unknown'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'assessments_executor_check') then
    alter table public.assessments add constraint assessments_executor_check
      check (executor in ('person', 'form_engine', 'agent'));
  end if;
  -- The agent only where the employer expressly permits both, in writing,
  -- and never for what measures the person themselves (a recorded video of
  -- them, or a questionnaire about their own temperament).
  if not exists (select 1 from pg_constraint where conname = 'assessments_agent_needs_both') then
    alter table public.assessments add constraint assessments_agent_needs_both
      check (executor <> 'agent' or (ai_stance = 'permitted' and delegation = 'permitted' and test_kind not in ('video_interview', 'personality')));
  end if;
  -- The form engine only for a factual screening questionnaire that nothing
  -- in writing keeps to the person.
  if not exists (select 1 from pg_constraint where conname = 'assessments_form_engine_factual') then
    alter table public.assessments add constraint assessments_form_engine_factual
      check (executor <> 'form_engine' or (test_kind = 'screening_questionnaire' and ai_stance <> 'prohibited' and delegation <> 'prohibited'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'assessments_source_check') then
    alter table public.assessments add constraint assessments_source_check
      check (source in ('email', 'portal'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'assessments_completed_by_check') then
    alter table public.assessments add constraint assessments_completed_by_check
      check (completed_by is null or completed_by in ('employer_email', 'provider_email', 'provider_page', 'form_engine'));
  end if;
end $$;

create index if not exists idx_assessments_queued_job on public.assessments (queued_job_id) where queued_job_id is not null;

comment on column public.assessments.executor is
  'person (default) | form_engine (a factual screening questionnaire, through the application form engine and its gates) | agent (only where the employer expressly permits both AI assistance and delegated completion; refused by assessments_agent_needs_both otherwise).';
comment on column public.assessments.permission_evidence is
  'Each statement read on AI assistance or delegated completion: {about, stance, where, host, hash, quote, at}. The person''s own (own_rows); never printed in a log.';

alter table public.call_keys
  add column if not exists call_jurisdiction text,
  add column if not exists agent_version text;

comment on column public.call_keys.call_jurisdiction is
  'Where calls are placed from and to, as the person set it up (a US state code such as CA, or US). Unset is treated as the strictest: every party told the call is recorded.';
