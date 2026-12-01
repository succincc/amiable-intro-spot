# Lovable: release E, database efficiency and the Companies panel (2 Dec 2026)

One prompt. Release E (`fc/rele` = main + `fc/dbeff`) is on main (fa04cbe,
marker 910844a, holdfail.yml 74cb4b1). Its engine works without its
migrations (each is feature-detected); this publish adds them and the
Companies panel that reads the cached counts. Do the four parts in order.
If release D is published in the same session, apply E's three migrations
first: their timestamps come before D's last two (20261204150000,
20261204151000), and every file applies in timestamp order.

## 1. Three migrations: apply, mirror, regenerate the types

Apply exactly these three files, as written, in this order. Each one can
safely be applied twice (certified on a copy of the production structure
with every migration through 20261204151000 replayed in order, then again
from 20261203100000: 0 failures; `schemacheck` 0 errors, 0 behind).

1. `supabase/migrations/20261204100000_dbe_fit_ranks.sql`
   - `text_stamps(text[], boolean, uuid)`: SECURITY DEFINER with an empty
     search_path, `app_uid()` and `is_active_member()`, the caller's own
     rows only, 1,000 a page.
   - `set_fit_ranks(jsonb)`: SECURITY INVOKER, so it runs under the jobs
     table's own policy (plus `user_id = app_uid()`), only queued and
     unpressed postings, at most 5,000 at once. It replaces 1,600 single
     ranking updates with one call; the claim's safeguards are untouched.
2. `supabase/migrations/20261204100500_dbe_indexes.sql`
   - Three indexes on `jobs` (`if not exists`, `lock_timeout 5s`; each
     built in milliseconds at production size).
3. `supabase/migrations/20261204101000_dbe_panel_summary.sql`
   - The table `panel_summary` (one cached row of panel counts per person,
     removed with the login) and `save_panel_summary(jsonb)` (DEFINER, owner
     only, at most 64 KB). Members read only their own row.

Do NOT apply `supabase/migrations/20261201150000_urgent_notices_live.sql`.

Then mirror the three into `drizzle/migrations` and regenerate
`src/integrations/supabase/types.ts`; `node schemacheck.mjs` must say
"0 errors, 0 behind" (`panel_summary`).

## 2. Publish the server changes (do not edit any of them)

- `src/lib/companies.functions.ts`: `getCompanySummary()`,
  `listCompanies(...)`, `listFailedEmployers(...)` (owner only).
- `src/lib/companylist.ts` (`showingLine`), `src/lib/scope.server.ts`
  (`panel_summary` among the person's own tables).

## 3. One interface change: the Companies panel counts and lists

Follow `docs/UI-OVERHAUL.md` section 18 exactly ("Prompt G"):

- In `settings-controls.tsx` `CompaniesBlock`: remove the
  `supabase.from("companies").select("*").order("name")` query and every
  count taken from a list's length. Call `getCompanySummary` (query key
  `["company-summary"]`) for the title `companies (N)` with N =
  `mine.employer_records` formatted with thousands separators, and one line
  under it: 'monitored N · hiring N · eligible vacancies N · applications
  submitted N', then a muted line 'as of <relative time> · <mine.source>'.
  For the owner only (`catalogue` not null) add a 'Catalogue' card with the
  rows of the table in section 18, each with its source label and time.
- List companies with `listCompanies` (query key `["companies", q, filter,
  page]`): 50 a page, a search box (debounced 300 ms; back to page 1 on
  change), filter chips All / Monitored / Hiring / Paused / Errors, Previous
  and Next buttons (keep the cursors of the pages already seen in component
  state; the first page's cursor is null; Next is disabled when `next` is
  null), and under the list 'Showing A–B of T' from `showingLine` in
  `@/lib/companylist`, with A = 1 + 50 × the page index and T the `total`
  the first page returned (kept while paging). Keep every row control as it
  is (enable box, remove); after any change invalidate `["companies"]` and
  `["company-summary"]`.
- In `large-employer-import.tsx`: replace the failed list query with
  `listFailedEmployers` (owner only; query key `["failed-candidates", q,
  status, failureClass, page]`): the same paging, search and 'Showing' line,
  a Failed / Pending toggle, and a class dropdown filled from the keys of
  `getCompanySummary().catalogue.failed_by_class.stored` (hidden when there
  are none, or when the reply's `classFilter` is 'unavailable'). Header
  'Failed employers' followed by the 'Showing' line, never the list's length.
  Each row: name, `failure_class` (or 'not classified yet'), the note in
  muted text, when it was last checked. Keep the counts in the import's
  header from `v_candidate_stats`.

Change no file outside `src/components` and `src/routes/_authenticated`.

## 4. Before and after publishing

- Run `bun run build`, the application tests, `node unit.mjs`,
  `node uiwiring.mjs` (0 dangling) and `node schemacheck.mjs` (0 errors,
  0 behind).
- Run the security scan. Publish only with zero findings; otherwise copy
  the exact finding into your summary.
- Publish from GitHub main at the commit that contains this file, or later.
- Report separately: the three migrations applied and mirrored (and
  20261201150000 left unapplied); the types regenerated; the build, test
  and scan results; that the Companies title shows the summary's count (not
  a list length) and the list pages 50 at a time with the 'Showing' line.
