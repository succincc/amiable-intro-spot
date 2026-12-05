-- ============================================================================
-- Employer accounts, and password recovery through the member's own mailbox,
-- on for every member (owner, 5 Dec 2026: a major bug).
--
-- profile.create_accounts defaulted to false (20261122120000), so every member
-- who never opened Settings had account creation off, and a portal that asks
-- for an account first (Workday: most of the Fortune 500) was left at its
-- sign-in page. profile.account_recovery (20261128070000: "Let ApplyNow reset
-- a job portal password through my own email when the portal already has an
-- account under my email, at most once a week per portal") defaulted to false
-- the same way. The engine (standing.mjs accountsOn, recoveryOn) and the panel
-- (src/lib/standing.ts) no longer take false to mean off: each is on unless the
-- member turned it off, which the Settings switch records as
-- standing_answers.accounts_opt_out / recovery_opt_out. This migration keeps
-- both columns truthful for anyone reading them:
--   * new rows default to true;
--   * existing rows become true, except a member who has turned it off.
-- Additive and idempotent: run twice, the second run changes nothing. No grant,
-- policy or other column changes.
-- ============================================================================
set lock_timeout = '5s';

alter table public.profile alter column create_accounts set default true;

update public.profile
   set create_accounts = true
 where create_accounts is distinct from true
   and not coalesce(standing_answers ? 'accounts_opt_out', false);

alter table public.profile alter column account_recovery set default true;

update public.profile
   set account_recovery = true
 where account_recovery is distinct from true
   and not coalesce(standing_answers ? 'recovery_opt_out', false);
