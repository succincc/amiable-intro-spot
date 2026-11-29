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
  if not exists (select 1 from pg_constraint where conname = 'assessments_agent_needs_both') then
    alter table public.assessments add constraint assessments_agent_needs_both
      check (executor <> 'agent' or (ai_stance = 'permitted' and delegation = 'permitted' and test_kind not in ('video_interview', 'personality')));
  end if;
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