-- ============================================================================
-- Interviews and offers already on file, read again and put right, with the
-- evidence recorded on the move (mailreconcile.mjs --apply,
-- src/lib/mailtransition.ts, docs/completion/fc-mail2.md).
--
-- public.mail_refile(message, category, job, evidence): one inbound message on
-- file that the reader now reads, with high confidence, as an interview
-- invitation or an offer for one application named on firm evidence (its
-- conversation, its requisition number, its title, or the only application
-- at that employer). It is filed as what it is under that application; the
-- trigger sync_job_from_email moves the status by the precedence (offer >
-- interview > rejected > applied); and the job_events row of that move is
-- given its evidence (detail: by, message_id, class, kind, rule, basis, from,
-- to, mail_at, confidence).
--
-- Checked again here, on the rows as they are:
--   - the caller's own message (public.app_uid()), an active member, inbound;
--   - never moved from one application to another;
--   - an interview only for an application that was sent (applied,
--     needs_help); an offer also for one at interview;
--   - never against an application on file as rejected or at an offer above
--     it: those are the person's (held, nothing written);
--   - run again, it changes nothing.
-- Rejections keep their own function (public.mail_reconcile, 20261202150000).
-- Never sends anything, never marks anything sent, never resubmits.
--
-- Additive and idempotent: one function added; no table, column or row
-- changes. mailreconcile.mjs feature-detects it and writes nothing without it.
-- ============================================================================

set lock_timeout = '5s';

create or replace function public.mail_refile(p_message_id text, p_category text, p_job uuid, p_evidence jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := public.app_uid();
  e_id uuid;
  e_job uuid;
  e_cat text;
  e_at timestamptz;
  e_dir text;
  target uuid;
  before_status text;
  after_status text;
  ev_id bigint;
  ev jsonb := coalesce(p_evidence, '{}'::jsonb);
begin
  if me is null or not public.is_active_member() then
    raise exception 'mail_refile: not an active member' using errcode = '42501';
  end if;
  if p_category is null or p_category not in ('interview', 'offer') then
    raise exception 'mail_refile: only an interview or an offer' using errcode = '22023';
  end if;
  if p_job is null then
    return jsonb_build_object('result', 'held: no application');
  end if;

  select x.id, x.job_id, x.category, x.received_at, x.direction
    into e_id, e_job, e_cat, e_at, e_dir
    from public.emails x
   where x.message_id = p_message_id and x.user_id = me
   limit 1;
  if e_id is null then
    return jsonb_build_object('result', 'not found');
  end if;
  if e_dir is distinct from 'in' then
    return jsonb_build_object('result', 'held: not inbound');
  end if;
  -- Never moved from one application to another.
  if e_job is not null and e_job <> p_job then
    return jsonb_build_object('result', 'held: filed under another application');
  end if;
  -- A message on file as the other of the two is not changed from here (an
  -- offer read again as an interview would take the offer back).
  if e_cat in ('interview', 'offer') and e_cat <> p_category then
    return jsonb_build_object('result', 'held: on file as ' || e_cat);
  end if;
  target := p_job;
  select y.status into before_status from public.jobs y where y.id = target and y.user_id = me;
  if before_status is null then
    return jsonb_build_object('result', 'held: application not found');
  end if;

  -- Already so: nothing to do.
  if e_cat = p_category and e_job = target and (before_status = p_category or (p_category = 'interview' and before_status = 'offer')) then
    return jsonb_build_object('result', 'unchanged', 'from', before_status, 'to', before_status);
  end if;
  -- The precedence, before anything is written.
  if before_status = 'rejected' then
    return jsonb_build_object('result', 'held: on file as rejected (for the person)', 'from', before_status);
  end if;
  if p_category = 'interview' and before_status not in ('applied', 'needs_help', 'interview', 'offer') then
    return jsonb_build_object('result', 'held: not an application that was sent', 'from', before_status);
  end if;
  if p_category = 'offer' and before_status not in ('applied', 'needs_help', 'interview', 'offer') then
    return jsonb_build_object('result', 'held: not an application that was sent', 'from', before_status);
  end if;

  update public.emails
     set category = p_category,
         kind = case when p_category = 'offer' then 'offer' else 'interview_invitation' end,
         job_id = target,
         classify_why = left('mailreconcile: ' || coalesce(ev ->> 'rule', ''), 200)
   where id = e_id and user_id = me;

  select y.status into after_status from public.jobs y where y.id = target and y.user_id = me;
  if after_status is distinct from before_status and after_status = p_category then
    select max(je.id) into ev_id from public.job_events je
     where je.job_id = target and je.user_id = me and je.kind = p_category;
    if ev_id is not null then
      update public.job_events
         set detail = coalesce(detail, '{}'::jsonb) || jsonb_build_object(
               'by', 'mailreconcile',
               'message_id', p_message_id,
               'class', left(coalesce(ev ->> 'class', p_category), 40),
               'kind', left(coalesce(ev ->> 'kind', ''), 40),
               'rule', left(coalesce(ev ->> 'rule', ''), 200),
               'basis', left(coalesce(ev ->> 'basis', ''), 20),
               'confidence', left(coalesce(ev ->> 'confidence', ''), 10),
               'from', before_status,
               'to', after_status,
               'mail_at', e_at)
       where id = ev_id;
    end if;
    return jsonb_build_object('result', 'moved', 'from', before_status, 'to', after_status);
  end if;
  return jsonb_build_object('result', 'filed', 'from', before_status, 'to', after_status);
end $$;

revoke all on function public.mail_refile(text, text, uuid, jsonb) from public, anon;
grant execute on function public.mail_refile(text, text, uuid, jsonb) to authenticated, service_role;

notify pgrst, 'reload schema';
