-- ============================================================================
-- Reset a member to the day they were approved (owner, 5 Dec 2026): "a reset
-- button for each member in admin ... wipe everything off the account, all
-- applications data etc, all but their login", so the member goes through the
-- whole onboarding again.
--
-- public.admin_reset_member(p_user): the app owner only, never an owner's own
-- account, only someone on the members list. In one transaction:
--   1. every posting the member applied to, or that may have been sent (a
--      send time, a sent status, a press on record, a send held as
--      uncertain), is remembered for good in posting_seen (why 'archived',
--      which nothing deletes: posting_seen_keep_archived, 20261129070000), so
--      the same vacancy is never applied to twice after the reset;
--   2. every other row of theirs is deleted from every table in public that
--      holds a user_id, each named in the function (unit.mjs fails the build
--      when a table with a user_id is neither named nor kept), except what is
--      kept on purpose:
--        members          the approval itself (the member stays approved)
--        app_owner        never the member's
--        archive_ledger,  the archive's record and its per-application
--        archive_stubs    fingerprints (invisible to the member; the engine's
--                         last look before a submit)
--        site_accounts    employer portal accounts ApplyNow made for them,
--                         so a portal where an account already exists can
--                         still be signed in to (sealed; never shown)
--        posting_seen     only its permanent ('archived') memories stay
--   3. the starting rows are made again exactly as on approval
--      (make_workspace: profile with name and email, search settings,
--      mailbox sync, agent, the shared employer list).
-- The login, and the member's files, are not touched here: the panel's server
-- function (members.functions.ts resetMember) removes the files with the
-- server's key after this succeeds.
--
-- Additive and idempotent (create or replace); grants before use; nothing to
-- anon; no reference to auth.users.
-- ============================================================================
set lock_timeout = '5s';

create or replace function public.admin_reset_member(p_user uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  n bigint;
  cleared bigint := 0;
  remembered bigint := 0;
begin
  if not coalesce(public.is_app_owner(), false) then
    raise exception 'owner only' using errcode = '42501';
  end if;
  if p_user is null or not exists (select 1 from public.members m where m.user_id = p_user) then
    raise exception 'not a member' using errcode = '22023';
  end if;
  if exists (select 1 from public.app_owner o where o.user_id = p_user) then
    raise exception 'an owner is never reset' using errcode = '42501';
  end if;

  -- 1. Never applied to twice: every posting sent, or perhaps sent, remembered for good.
  if to_regclass('public.jobs') is not null and to_regclass('public.posting_seen') is not null then
    insert into public.posting_seen (user_id, url_hash, why)
    select distinct j.user_id, public.url_fingerprint(j.url), 'archived'
    from public.jobs j
    where j.user_id = p_user
      and coalesce(j.url, '') <> ''
      and (j.applied_at is not null
           or j.status in ('applied', 'interview', 'offer', 'rejected')
           or coalesce(j.help_reason, '') in ('unconfirmed', 'interrupted')
           or (to_jsonb(j) ->> 'submitted_at') is not null
           or (to_jsonb(j) ->> 'send_hold') is not null)
    on conflict (user_id, url_hash) do update set why = 'archived';
    get diagnostics remembered = row_count;
  end if;

  -- 2. Every other row of the member's. Each table named (no statement is put together at run time); a table not
  -- yet on this database is passed over. Kept on purpose: members, app_owner, archive_ledger, archive_stubs,
  -- site_accounts, and posting_seen's permanent memories. unit.mjs holds this list against every table with a
  -- user_id in the schema and the migrations: a new one fails the build until it is named here or kept.
  if to_regclass('public.agent') is not null then delete from public.agent where user_id = p_user; get diagnostics n = row_count; cleared := cleared + n; end if;
  if to_regclass('public.answer_picks') is not null then delete from public.answer_picks where user_id = p_user; get diagnostics n = row_count; cleared := cleared + n; end if;
  if to_regclass('public.answers') is not null then delete from public.answers where user_id = p_user; get diagnostics n = row_count; cleared := cleared + n; end if;
  if to_regclass('public.application_evidence') is not null then delete from public.application_evidence where user_id = p_user; get diagnostics n = row_count; cleared := cleared + n; end if;
  if to_regclass('public.assessments') is not null then delete from public.assessments where user_id = p_user; get diagnostics n = row_count; cleared := cleared + n; end if;
  if to_regclass('public.board_routes') is not null then delete from public.board_routes where user_id = p_user; get diagnostics n = row_count; cleared := cleared + n; end if;
  if to_regclass('public.board_search_log') is not null then delete from public.board_search_log where user_id = p_user; get diagnostics n = row_count; cleared := cleared + n; end if;
  if to_regclass('public.booking_requests') is not null then delete from public.booking_requests where user_id = p_user; get diagnostics n = row_count; cleared := cleared + n; end if;
  if to_regclass('public.call_keys') is not null then delete from public.call_keys where user_id = p_user; get diagnostics n = row_count; cleared := cleared + n; end if;
  if to_regclass('public.candidate_knowledge') is not null then delete from public.candidate_knowledge where user_id = p_user; get diagnostics n = row_count; cleared := cleared + n; end if;
  if to_regclass('public.communication_actions') is not null then delete from public.communication_actions where user_id = p_user; get diagnostics n = row_count; cleared := cleared + n; end if;
  if to_regclass('public.company_candidates') is not null then delete from public.company_candidates where user_id = p_user; get diagnostics n = row_count; cleared := cleared + n; end if;
  if to_regclass('public.discovery_rounds') is not null then delete from public.discovery_rounds where user_id = p_user; get diagnostics n = row_count; cleared := cleared + n; end if;
  if to_regclass('public.discovery_sources') is not null then delete from public.discovery_sources where user_id = p_user; get diagnostics n = row_count; cleared := cleared + n; end if;
  if to_regclass('public.discovery_sweeps') is not null then delete from public.discovery_sweeps where user_id = p_user; get diagnostics n = row_count; cleared := cleared + n; end if;
  if to_regclass('public.email_sync') is not null then delete from public.email_sync where user_id = p_user; get diagnostics n = row_count; cleared := cleared + n; end if;
  if to_regclass('public.emails') is not null then delete from public.emails where user_id = p_user; get diagnostics n = row_count; cleared := cleared + n; end if;
  if to_regclass('public.employer_addresses') is not null then delete from public.employer_addresses where user_id = p_user; get diagnostics n = row_count; cleared := cleared + n; end if;
  if to_regclass('public.experience') is not null then delete from public.experience where user_id = p_user; get diagnostics n = row_count; cleared := cleared + n; end if;
  if to_regclass('public.external_account_connections') is not null then delete from public.external_account_connections where user_id = p_user; get diagnostics n = row_count; cleared := cleared + n; end if;
  if to_regclass('public.google_tokens') is not null then delete from public.google_tokens where user_id = p_user; get diagnostics n = row_count; cleared := cleared + n; end if;
  if to_regclass('public.job_events') is not null then delete from public.job_events where user_id = p_user; get diagnostics n = row_count; cleared := cleared + n; end if;
  if to_regclass('public.member_setup') is not null then delete from public.member_setup where user_id = p_user; get diagnostics n = row_count; cleared := cleared + n; end if;
  if to_regclass('public.notice_prefs') is not null then delete from public.notice_prefs where user_id = p_user; get diagnostics n = row_count; cleared := cleared + n; end if;
  if to_regclass('public.outreach') is not null then delete from public.outreach where user_id = p_user; get diagnostics n = row_count; cleared := cleared + n; end if;
  if to_regclass('public.panel_summary') is not null then delete from public.panel_summary where user_id = p_user; get diagnostics n = row_count; cleared := cleared + n; end if;
  if to_regclass('public.past_application_audit') is not null then delete from public.past_application_audit where user_id = p_user; get diagnostics n = row_count; cleared := cleared + n; end if;
  if to_regclass('public.posting_reconsiderations') is not null then delete from public.posting_reconsiderations where user_id = p_user; get diagnostics n = row_count; cleared := cleared + n; end if;
  if to_regclass('public.recruiter_intro_auth') is not null then delete from public.recruiter_intro_auth where user_id = p_user; get diagnostics n = row_count; cleared := cleared + n; end if;
  if to_regclass('public.recruiter_visibility') is not null then delete from public.recruiter_visibility where user_id = p_user; get diagnostics n = row_count; cleared := cleared + n; end if;
  if to_regclass('public.reply_switches') is not null then delete from public.reply_switches where user_id = p_user; get diagnostics n = row_count; cleared := cleared + n; end if;
  if to_regclass('public.resolve_passes') is not null then delete from public.resolve_passes where user_id = p_user; get diagnostics n = row_count; cleared := cleared + n; end if;
  if to_regclass('public.resume_submissions') is not null then delete from public.resume_submissions where user_id = p_user; get diagnostics n = row_count; cleared := cleared + n; end if;
  if to_regclass('public.resume_usage') is not null then delete from public.resume_usage where user_id = p_user; get diagnostics n = row_count; cleared := cleared + n; end if;
  if to_regclass('public.review_marks') is not null then delete from public.review_marks where user_id = p_user; get diagnostics n = row_count; cleared := cleared + n; end if;
  if to_regclass('public.runs') is not null then delete from public.runs where user_id = p_user; get diagnostics n = row_count; cleared := cleared + n; end if;
  if to_regclass('public.scheduling_prefs') is not null then delete from public.scheduling_prefs where user_id = p_user; get diagnostics n = row_count; cleared := cleared + n; end if;
  if to_regclass('public.search_config') is not null then delete from public.search_config where user_id = p_user; get diagnostics n = row_count; cleared := cleared + n; end if;
  if to_regclass('public.support_reports') is not null then delete from public.support_reports where user_id = p_user; get diagnostics n = row_count; cleared := cleared + n; end if;
  if to_regclass('public.urgent_notices') is not null then delete from public.urgent_notices where user_id = p_user; get diagnostics n = row_count; cleared := cleared + n; end if;
  if to_regclass('public.user_keys') is not null then delete from public.user_keys where user_id = p_user; get diagnostics n = row_count; cleared := cleared + n; end if;
  if to_regclass('public.jobs') is not null then delete from public.jobs where user_id = p_user; get diagnostics n = row_count; cleared := cleared + n; end if;
  if to_regclass('public.companies') is not null then delete from public.companies where user_id = p_user; get diagnostics n = row_count; cleared := cleared + n; end if;
  if to_regclass('public.profile') is not null then delete from public.profile where user_id = p_user; get diagnostics n = row_count; cleared := cleared + n; end if;
  -- What was remembered only for a while goes; the permanent memories stay (the trigger keeps them).
  if to_regclass('public.posting_seen') is not null then
    delete from public.posting_seen where user_id = p_user and why <> 'archived';
  end if;

  -- 3. As on the day of approval.
  perform public.make_workspace(p_user);

  return jsonb_build_object('remembered', remembered, 'cleared', cleared);
end;
$$;

revoke all on function public.admin_reset_member(uuid) from public, anon;
grant execute on function public.admin_reset_member(uuid) to authenticated;

-- The older reset (20261127070000, the panel's "full reset") cleared sixteen tables and left the onboarding
-- progress, so the person was never taken through onboarding again, and it forgot what had been sent. Anything still
-- calling it gets the whole reset.
create or replace function public.admin_reset_workspace(p_user uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.admin_reset_member(p_user);
  return 'emptied';
end;
$$;
revoke all on function public.admin_reset_workspace(uuid) from public, anon;
grant execute on function public.admin_reset_workspace(uuid) to authenticated;

notify pgrst, 'reload schema';
