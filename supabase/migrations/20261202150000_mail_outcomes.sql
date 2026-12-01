-- ============================================================================
-- Rejections: a status precedence the database keeps, and a reconciler that
-- records where each change came from (src/lib/mailstatus.ts,
-- rejectaudit.mjs, docs/completion/fc-mail.md).
--
-- STATUS PRECEDENCE: offer > interview > rejected > applied / waiting.
--
--   1. sync_job_from_email (the trigger on emails), as 20261128020000 left
--      it, with one change for a rejection:
--        - never an offer (as before);
--        - an interview only when the rejection is the SAME application's
--          (the mail reader files a rejection under an application only on
--          firm evidence: its conversation, its requisition number, its
--          title, or the only application at that employer) AND it arrived
--          after every interview or offer message of that application and
--          after the application was last moved to interview (job_events):
--          a rejection after interview. Older news changes nothing. Before
--          this, a rejection after an interview was never recorded at all;
--        - an application already rejected is not written again.
--   2. public.mail_reconcile(message, kind, job, rule): one message on file,
--      read again as a rejection (or a withdrawn job, kind position_closed),
--      filed as one under its application (given one only where it had
--      none: never moved from one application to another; with none to give
--      it, filed as a rejection under none, and no status moves), the status
--      moved by the same precedence, and the job_events row of that move
--      given its provenance (detail: by, message_id, kind, rule, from,
--      after_interview, mail_at). The person's own rows only
--      (public.app_uid(), public.is_active_member()). Run again, it changes
--      nothing. Never sends anything and never marks anything sent.
--
-- Additive and idempotent: two functions replaced or added, no table or
-- column changes, no existing row changes. rejectaudit.mjs feature-detects
-- mail_reconcile and writes nothing without it.
-- ============================================================================

set lock_timeout = '5s';

create or replace function public.sync_job_from_email()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  was_job uuid;
  was_cat text;
  last_up timestamptz;
begin
  -- First, down: a mail that used to say "interview" or "offer" about a job
  -- and no longer does (read again as something else, or no longer about
  -- that job) takes the job back with it, unless another mail still says so.
  if tg_op = 'UPDATE' and old.job_id is not null and old.direction = 'in'
     and old.category in ('interview', 'offer')
     and (new.category is distinct from old.category or new.job_id is distinct from old.job_id) then
    was_job := old.job_id;
    was_cat := old.category;
    update public.jobs j
       set status = case
             when was_cat = 'offer' and exists (
               select 1 from public.emails e where e.job_id = was_job and e.direction = 'in' and e.category = 'interview' and e.id <> new.id
             ) then 'interview'
             when exists (
               select 1 from public.emails e where e.job_id = was_job and e.direction = 'in' and e.category = 'rejection' and e.id <> new.id
             ) then 'rejected'
             else 'applied'
           end
     where j.id = was_job and j.status = was_cat
       and not exists (
         select 1 from public.emails e where e.job_id = was_job and e.direction = 'in' and e.category = was_cat and e.id <> new.id
       );
  end if;

  -- A receipt put with a different application (spreadReceipts) takes its
  -- confirmation with it, unless the one it leaves has another.
  if tg_op = 'UPDATE' and old.job_id is not null and new.job_id is distinct from old.job_id
     and old.direction = 'in' and (old.category = 'confirmation' or old.kind = 'acknowledgement') then
    update public.jobs j
       set confirm_state = 'pending', confirmed_at = null
     where j.id = old.job_id and j.confirm_state = 'confirmed'
       and not exists (
         select 1 from public.emails e where e.job_id = old.job_id and e.direction = 'in' and e.id <> new.id
            and (e.category = 'confirmation' or e.kind = 'acknowledgement')
       );
  end if;

  if new.job_id is null or new.direction <> 'in' then
    return new;
  end if;
  if new.category = 'offer' then
    update public.jobs set status = 'offer' where id = new.job_id and user_id = new.user_id;
  elsif new.category = 'interview' then
    update public.jobs set status = 'interview' where id = new.job_id and user_id = new.user_id and status <> 'offer';
  elsif new.category = 'rejection' then
    -- Never an offer; an interview only below; not written again once rejected.
    update public.jobs set status = 'rejected'
     where id = new.job_id and user_id = new.user_id and status not in ('offer', 'interview', 'rejected');
    -- A rejection after interview: this application's, and newer than every
    -- interview or offer message of it and than its last move to interview.
    if new.received_at is not null and exists (
      select 1 from public.jobs j where j.id = new.job_id and j.user_id = new.user_id and j.status = 'interview'
    ) then
      select max(s.x) into last_up from (
        select e.received_at as x from public.emails e
         where e.job_id = new.job_id and e.user_id = new.user_id and e.direction = 'in'
           and e.category in ('interview', 'offer') and e.id <> new.id
        union all
        select ev.at from public.job_events ev
         where ev.job_id = new.job_id and ev.user_id = new.user_id and ev.kind = 'interview'
      ) s;
      if last_up is null or new.received_at > last_up then
        update public.jobs set status = 'rejected'
         where id = new.job_id and user_id = new.user_id and status = 'interview';
      end if;
    end if;
  elsif new.category = 'confirmation' or new.kind = 'acknowledgement' then
    -- A receipt is a receipt whichever category it was filed under.
    update public.jobs
       set status = 'applied', help_reason = null,
           applied_at = coalesce(applied_at, new.received_at, now()), last_error = null
     where id = new.job_id and user_id = new.user_id and status = 'needs_help' and help_reason = 'unconfirmed';
    update public.jobs
       set confirm_state = 'confirmed', confirmed_at = coalesce(confirmed_at, new.received_at, now())
     where id = new.job_id and user_id = new.user_id;
  end if;
  return new;
end $$;
-- The trigger itself is 20261128010000's, unchanged: only its function is replaced.

create or replace function public.mail_reconcile(p_message_id text, p_kind text, p_job uuid default null, p_rule text default null)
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
  e_kind text;
  e_at timestamptz;
  e_dir text;
  target uuid;
  before_status text;
  after_status text;
  last_up timestamptz;
  refiled boolean := false;
  ev_id bigint;
begin
  if me is null or not public.is_active_member() then
    raise exception 'mail_reconcile: not an active member' using errcode = '42501';
  end if;
  if p_kind is null or p_kind not in ('rejection', 'position_closed') then
    raise exception 'mail_reconcile: only a rejection or a withdrawn job' using errcode = '22023';
  end if;

  select x.id, x.job_id, x.category, x.kind, x.received_at, x.direction
    into e_id, e_job, e_cat, e_kind, e_at, e_dir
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
  if e_job is not null and p_job is not null and p_job <> e_job then
    return jsonb_build_object('result', 'held: filed under another application');
  end if;
  target := coalesce(e_job, p_job);
  -- With no application to give it: filed as what it is, so the inbox shows
  -- it under rejections; with no application, no status moves.
  if target is null then
    if e_cat is distinct from 'rejection' or e_kind is distinct from p_kind then
      update public.emails
         set category = 'rejection', kind = p_kind,
             classify_why = left(coalesce(nullif(p_rule, ''), 'rejectaudit'), 200)
       where id = e_id and user_id = me and job_id is null;
      return jsonb_build_object('result', 'filed: no application');
    end if;
    return jsonb_build_object('result', 'unchanged');
  end if;
  select y.status into before_status from public.jobs y where y.id = target and y.user_id = me;
  if before_status is null then
    return jsonb_build_object('result', 'held: application not found');
  end if;

  -- Filed as what it is (the trigger above moves the status by the precedence).
  if e_cat is distinct from 'rejection' or e_kind is distinct from p_kind or e_job is null then
    update public.emails
       set category = 'rejection', kind = p_kind, job_id = target,
           classify_why = left(coalesce(nullif(p_rule, ''), 'rejectaudit'), 200)
     where id = e_id and user_id = me;
    refiled := true;
  end if;

  -- The same precedence, checked again on the rows as they are now.
  select y.status into after_status from public.jobs y where y.id = target and y.user_id = me;
  if after_status in ('applied', 'needs_help') then
    update public.jobs set status = 'rejected' where id = target and user_id = me and status in ('applied', 'needs_help');
  elsif after_status = 'interview' and e_at is not null then
    select max(s.x) into last_up from (
      select e.received_at as x from public.emails e
       where e.job_id = target and e.user_id = me and e.direction = 'in'
         and e.category in ('interview', 'offer') and e.id <> e_id
      union all
      select ev.at from public.job_events ev
       where ev.job_id = target and ev.user_id = me and ev.kind = 'interview'
    ) s;
    if last_up is null or e_at > last_up then
      update public.jobs set status = 'rejected' where id = target and user_id = me and status = 'interview';
    end if;
  end if;
  select y.status into after_status from public.jobs y where y.id = target and y.user_id = me;

  -- The move's own event row, given where it came from.
  if after_status = 'rejected' and before_status is distinct from 'rejected' then
    select max(ev.id) into ev_id from public.job_events ev
     where ev.job_id = target and ev.user_id = me and ev.kind = 'rejected';
    if ev_id is not null then
      update public.job_events
         set detail = coalesce(detail, '{}'::jsonb) || jsonb_build_object(
               'by', 'rejectaudit', 'message_id', p_message_id, 'kind', p_kind,
               'rule', left(coalesce(p_rule, ''), 200), 'from', before_status,
               'after_interview', before_status = 'interview', 'mail_at', e_at)
       where id = ev_id;
    end if;
    return jsonb_build_object('result', 'moved', 'from', before_status, 'to', after_status);
  end if;
  return jsonb_build_object('result', case when refiled then 'filed' else 'unchanged' end, 'from', before_status, 'to', after_status);
end $$;
revoke all on function public.mail_reconcile(text, text, uuid, text) from public, anon;
grant execute on function public.mail_reconcile(text, text, uuid, text) to authenticated, service_role;

notify pgrst, 'reload schema';
