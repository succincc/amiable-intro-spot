-- What discovery knows about each employer on the shared list
-- (resolve.mjs, discoknow.mjs): the method that worked, the recognised
-- system, the verified careers page, the posting cadence, how an
-- application could be sent, the failure (category, stage, confidence,
-- how many times in a row), how fresh the source is, the next action and
-- its date, the discovery methods it was judged with (for reconsideration
-- when a new one is added) and whether it is gone for good.
--
-- Additive and idempotent: one nullable column, nothing rewritten, no
-- function, no policy change: the table's existing policies (catalogue_read,
-- catalogue_owner) cover the column, and nothing is opened to anon. The
-- code asks for the column and falls back to the note text until it is here.
alter table public.company_candidates add column if not exists discovery jsonb;

comment on column public.company_candidates.discovery is
  'Discovery knowledge (discoknow.mjs): method, system, page, cadence, submit, fail {cat, stage, conf, n}, fresh, next {action, at}, tried (methods bitmask), sys (systems fingerprint), perm. Written by resolve.mjs; never in logs or artifacts.';
