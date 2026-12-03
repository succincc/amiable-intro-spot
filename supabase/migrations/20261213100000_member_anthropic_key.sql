-- ============================================================================
-- A member's own Anthropic Console key for the optional premium writer
-- (mode D, resumemode.mjs; router airouter.mjs). NEXUS, 3 Dec 2026.
--
-- Anthropic's documented route for a third-party product is the customer's
-- own Developer API key, billed to them (platform.claude.com, "API overview"
-- and "Authentication"); Claude.ai subscription sign-in is not offered to
-- third parties and is never used here (docs/NEXUS-INTELLIGENCE-2026-12-03.md).
--
-- 1. user_keys.anthropic_key: the member's own key, stored sealed (sealed.ts,
--    bound to this column) like openai_key beside it; the existing own-row
--    policies on user_keys apply. The panel never reads it back.
-- 2. resume_usage.provider may also be 'anthropic', so the strict monthly
--    limit is enforced on what that key actually spent.
--
-- Columns and one check only; no row changes; nothing granted to anon.
-- Additive; can be applied twice.
-- ============================================================================

set lock_timeout = '5s';

do $do$
begin
  if to_regclass('public.user_keys') is not null then
    alter table public.user_keys add column if not exists anthropic_key text;
  end if;
  if to_regclass('public.resume_usage') is not null then
    alter table public.resume_usage drop constraint if exists resume_usage_provider_check;
    alter table public.resume_usage add constraint resume_usage_provider_check check (provider in ('openai', 'anthropic'));
  end if;
end
$do$;
