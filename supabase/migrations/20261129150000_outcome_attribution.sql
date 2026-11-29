-- ============================================================================
-- Outcomes, attributable; correspondence, sent once and only when allowed.
--
-- 1. What an application was when it went (job_events.detail on "sent"):
--    the score and the person's bar at that moment, the hiring system, how
--    old the posting was, whether it was in the fast lane, and which resume
--    went (one written for the posting and saved, none saved, or the
--    person's own by their choice). A score is rewritten by a later rescore
--    and a resume by a later write; these are not, so an interview months
--    on can be put against what was actually sent. Nothing is computed
--    that was not on the row at the moment of sending.
--
-- 2. Who cleared a reply to go (emails.reply_by): 'auto' when the engine
--    approved it under the person's auto-reply. A reply approved by the
--    person leaves it empty, as the panel always has. The sender reads it:
--    an automatic approval is sent only while the person's autopilot and
--    auto-reply are both still on (email.server.ts, replyguard.server.ts).
--
-- 3. A follow-up note to an employer is claimed before it is sent
--    (outreach.state 'sending'), one at a time per employer: two calls for
--    the same employer cannot both send, and a send that died halfway stays
--    'sending' and counts as written to, so it is never sent again blind.
--
-- Structure and function bodies only: no existing row changes.
-- ============================================================================

set lock_timeout = '5s';

-- 2. -------------------------------------------------------------------------
alter table public.emails add column if not exists reply_by text;
alter table public.emails drop constraint if exists emails_reply_by_check;
alter table public.emails add constraint emails_reply_by_check check (reply_by is null or reply_by in ('auto', 'person'));

-- 3. -------------------------------------------------------------------------
alter table public.outreach drop constraint if exists outreach_state_check;
alter table public.outreach add constraint outreach_state_check
  check (state in ('sent', 'failed', 'skipped', 'dry', 'sending'));
create unique index if not exists outreach_one_sending
  on public.outreach (user_id, lower(company)) where state = 'sending';

-- 1. -------------------------------------------------------------------------
do $do$
begin
  if to_regclass('public.job_events') is null then
    return;
  end if;
  alter table public.job_events add column if not exists detail jsonb;

  -- 20261129090000's function, with the snapshot on "sent".
  create or replace function public.jobs_record_event()
  returns trigger
  language plpgsql
  security definer
  set search_path = public
  as $f$
  declare
    k text;
    d jsonb;
    bar int;
    own_only boolean;
  begin
    if tg_op = 'INSERT' or new.status is distinct from old.status then
      k := case new.status
        when 'queued' then 'qualified'
        when 'applying' then 'attempted'
        when 'applied' then 'sent'
        when 'needs_help' then 'waiting'
        when 'interview' then 'interview'
        when 'offer' then 'offer'
        when 'rejected' then 'rejected'
      end;
      if k = 'sent' then
        select c.auto_apply_score into bar from public.search_config c where c.user_id = new.user_id;
        select p.tailor_resumes = false into own_only from public.profile p where p.user_id = new.user_id limit 1;
        -- Hours as plain numbers (float8), not numeric: 4824.0 would come back
        -- from an archive file as 4824, and the archive keeps rows byte for byte.
        d := jsonb_strip_nulls(jsonb_build_object(
          'score', new.score,
          'bar', bar,
          'ats', new.ats,
          'source', new.source,
          'apply_mode', new.apply_mode,
          'posted_h', case when new.posted_at is not null then round(extract(epoch from (now() - new.posted_at)) / 3600.0, 1)::float8 end,
          'found_h', case when new.found_at is not null then round(extract(epoch from (now() - new.found_at)) / 3600.0, 1)::float8 end,
          'fast_lane', coalesce(new.posted_at >= now() - interval '48 hours' and new.score >= bar, false),
          'resume', case
            when coalesce(own_only, false) then 'own'
            when new.tailored_resume is not null then 'written'
            else 'none saved'
          end,
          'resume_at', case
            when new.tailored_resume is null or coalesce(own_only, false) then null
            when new.tailored_at is not null and new.tailored_at < now() - interval '30 minutes' then 'ahead'
            else 'at the claim'
          end
        ));
      end if;
      if k is not null then
        insert into public.job_events (user_id, job_id, kind, detail) values (new.user_id, new.id, k, d);
      end if;
    end if;
    if new.submitted_at is not null and (tg_op = 'INSERT' or old.submitted_at is distinct from new.submitted_at) then
      insert into public.job_events (user_id, job_id, kind, at) values (new.user_id, new.id, 'submitting', new.submitted_at);
    end if;
    if new.confirmed_at is not null and (tg_op = 'INSERT' or old.confirmed_at is null) then
      insert into public.job_events (user_id, job_id, kind, at) values (new.user_id, new.id, 'confirmed', new.confirmed_at);
    end if;
    return null;
  end;
  $f$;
  revoke all on function public.jobs_record_event() from public, anon, authenticated;
  -- The trigger itself is 20261129090000's, unchanged: only its function is replaced.
end
$do$;
