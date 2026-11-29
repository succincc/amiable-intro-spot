-- ============================================================================
-- More kinds of discovery source a person may name (discover.mjs).
--
-- discovery_sources.source_kind said who publishes a feed a person adds:
-- government, association, board, feed, employer_site. Discovery now also
-- reads universities' and hospitals' own postings and staffing firms'
-- public job feeds, and counts each kind apart (what it found, what was
-- additional, whether it may save: discogate.mjs). A person adding such a
-- feed can say so:
--
--   education   a university's or a school's own postings
--   health      a hospital's or a health system's own postings
--   staffing    a staffing firm's feed of the jobs it is filling
--
-- Structure only: the list of words the column takes grows by three. No
-- row, rule, policy, grant or schedule changes; the engine reads a source
-- of an older kind exactly as before, and works without this migration
-- (the new kinds are then simply not offered).
--
-- The check is replaced without rereading the table while it is locked:
-- added unvalidated, then validated on its own.
-- ============================================================================

set lock_timeout = '5s';

alter table public.discovery_sources drop constraint if exists discovery_sources_source_kind_check;
alter table public.discovery_sources add constraint discovery_sources_source_kind_check
  check (source_kind in ('government', 'association', 'board', 'feed', 'employer_site', 'education', 'health', 'staffing')) not valid;
alter table public.discovery_sources validate constraint discovery_sources_source_kind_check;
