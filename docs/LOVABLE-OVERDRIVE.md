# Lovable: the overnight releases, in one ordered publish (2 Dec 2026)

Main at or after `cc81c03` holds every server change below. The engine
already runs it and checks for each migration before using it. This document
puts the database and interface work in the one order it must happen.
Do each part in order. Wherever a release document is named, follow it
exactly, and change nothing it does not ask for.

## 0. Before anything

- Publish from GitHub main at `cc81c03` or later.
- Run `node schemacheck.mjs`. It lists exactly the migrations below as "behind".
- Do NOT apply `supabase/migrations/20261201150000_urgent_notices_live.sql`.
  The owner asks for it separately, once the mail accuracy check passes on
  this build.

## 1. Sixteen migrations, in exactly this order

Apply each file as written; each one can safely be applied twice. After the
last one:

- mirror all of them into `drizzle/migrations` as before;
- regenerate `src/integrations/supabase/types.ts`;
- check that `node schemacheck.mjs` says 0 behind.

| # | File | Release |
|---|---|---|
| 1 | `20261203100000_work_availability.sql` | B (`docs/LOVABLE-RELEASE-B.md`) |
| 2 | `20261203120000_remote_only_choice.sql` | C (`docs/LOVABLE-RELEASE-C.md`) |
| 3 | `20261203120500_sensitive_facts_unknown.sql` | C |
| 4 | `20261204100000_dbe_fit_ranks.sql` | E (`docs/LOVABLE-RELEASE-E.md`) |
| 5 | `20261204100500_dbe_indexes.sql` | E |
| 6 | `20261204101000_dbe_panel_summary.sql` | E |
| 7 | `20261202150000_mail_outcomes.sql` | D (`docs/LOVABLE-RELEASE-D.md`) |
| 8 | `20261202151500_employer_rootcause.sql` | D |
| 9 | `20261202160000_discovery_knowledge.sql` | D |
| 10 | `20261203110000_employer_addresses.sql` | D |
| 11 | `20261203110500_employer_places.sql` | D |
| 12 | `20261203130000_standing_answers.sql` | D |
| 13 | `20261204150000_mail_refile.sql` | D |
| 14 | `20261204151000_recruiter_visibility.sql` | D |
| 15 | `20261204110000_mail_catchup_cursor.sql` | Resilience (no interface) |
| 16 | `20261204130000_resume_submissions.sql` | F, the resume sent with each application |

Fifteen and sixteen have earlier timestamps than thirteen and fourteen, but
are applied after them on purpose. Both are additive, can be applied twice,
and touch no table the others change; this order was tested on a copy.

## 2. Interface changes, by release

Do each document's interface section exactly as written. Do not edit any
file in `src/lib`, `src/routes/api`, `supabase/`, `extension/` or any `*.mjs`.

1. **Release B:** the "When can you work?" one-time availability card.
2. **Release C:** in setup, home city first with "Remote only"; title
   suggestions; the two separate U.S. work questions as Yes/No buttons that
   call `confirmWorkAuthorization`, with nothing pre-selected; provenance
   labels.
3. **Release E:** the Companies panel counts and paginated lists
   ("Showing 1–50 of N"). Prompt G is in `docs/UI-OVERHAUL.md` section 18.
4. **Release D:** six changes, all in `docs/LOVABLE-RELEASE-D.md`:
   - Resolve All & Resume Applying and standing answers;
   - employer addresses;
   - rejections;
   - next step;
   - recruiter visibility, off by default.
5. **Release F, "Resume sent".** In the application detail drawer (the one
   that opens from a row of the jobs list), add a small "Resume sent" line
   under the status.
   - Call `resumeSent({ jobId })` from `src/lib/resumesent.functions.ts`
     when the drawer opens.
   - If `recorded` is false, show nothing.
   - Otherwise show the last version's `fileKind` in capitals (PDF / DOCX /
     OWN), and:
     - "made in-house" when `mode` is "smart-inhouse";
     - "written by AI" when it is "smart-written";
     - "your own resume" when it is "original" or `fileKind` is "own";
     - "read back: passed" when `readBackOk` is true.
   - Add a "View" button that opens a read-only, scrollable monospace panel
     with `text`. Hide the button when `text` is null.
6. **Queue watch: "Why postings are not moving".** On the dashboard, add a
   card with this title.
   - Call `getQueueWatch()` from `@/lib/opswatch.functions` (query key
     `['queueWatch']`, refresh every 10 minutes). Make no other queries.
   - If `ready` is false, show `note`.
   - Otherwise show:
     - `watchdog.headline`;
     - a table of `watchdog.by_class`, largest first;
     - `watchdog.switches`;
     - `watchdog.answer_loops.questions` with `byKind`;
     - "as of `watchdog.as_of` (production measurement)".
   - If `owner` is true, add a "Maintenance" list from
     `maintenance.entries`: severity badge, area, cause, affected_people,
     recoverability, and the recommendation in a collapsible.

## 3. Before and after publishing

- Run `bun run build`, the application tests, `node unit.mjs`,
  `node uiwiring.mjs` (0 dangling) and `node schemacheck.mjs` (0 errors,
  0 behind).
- Run the security scan. Publish only with zero findings; otherwise copy the
  exact finding into your summary.
- **Connecting Gmail is now tied to the browser that started it** (a
  security fix, server side only). If connecting Gmail from the live site
  fails with "start again from this browser", say so: setting
  `GMAIL_STATE_COOKIE=off` in the panel's environment turns the check off.
  Do not change any code for it.
- Report separately:
  - the migrations applied, in order, and their mirrors;
  - the types regenerated;
  - each interface change;
  - the test and scan results;
  - that 20261201150000 was left unapplied;
  - the live build marker.
