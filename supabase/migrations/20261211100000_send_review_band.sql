-- ============================================================================
-- asr/life (2 Dec 2026): "send my held band" as every person's own switch.
--
-- Until now only the owner's middle band (postings scored between the review
-- line and the bar for sending unasked) is sent without a yes: a standing
-- order read from the engine's environment, in the owner's round only. A
-- member's middle band stays held whatever they want.
--
--   search_config.send_review   true   send my held band without asking me
--                               false  hold it for my yes
--                               null   never chosen: exactly as before (the
--                                      owner's standing order still stands;
--                                      a member's band stays held)
--
-- Nothing is set by this migration: nobody's behaviour changes until they
-- choose. The engine (reviewband.mjs) reads the column where it exists and
-- works the same without it. The person's own row only: search_config's
-- existing row level security and grants cover the new column; nothing is
-- granted to anon. No bar, limit, radius or other stored setting is touched.
--
-- Additive and idempotent: applied twice, the same state. A nullable column
-- with no default: no table rewrite.
-- ============================================================================

set lock_timeout = '5s';

alter table public.search_config add column if not exists send_review boolean;

comment on column public.search_config.send_review is
  'The person''s own choice for postings held for a yes (the review band): true sends them unasked, false holds them, null is never chosen (as before the column).';
