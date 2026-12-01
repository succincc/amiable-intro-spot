# Lovable: the overnight releases, continued from migration 6 (2 Dec 2026)

This replaces the first version of this document. Lovable applied its first
five migrations (commit `10332de`) and stopped, correctly, at the sixth: the
remaining new-table migrations referenced the managed users table and
enabled row level security before their grants. Those files are rewritten
(below), and one migration is added at the end. Nothing already applied is
changed, replayed or undone.

## 0. Where production is

Applied and mirrored (drizzle 0095–0100). Do not apply these again:

1. `20261203100000_work_availability.sql`
2. `20261203120000_remote_only_choice.sql`
3. `20261203120500_sensitive_facts_unknown.sql`
4. `20261204100000_dbe_fit_ranks.sql`
5. `20261204100500_dbe_indexes.sql`

Never apply `20261201150000_urgent_notices_live.sql` in this rollout. The
owner asks for it separately.

Publish from GitHub main at the commit that contains this version of the
document, or later. Take the migration files from that commit, not from an
earlier copy: six of them changed.

## 1. What changed in the files, and why they now pass Cloud's rules

- **No new table references the managed users table.** Each person-owned
  new table (`panel_summary`, `employer_addresses`, `resolve_passes`,
  `recruiter_visibility`, `recruiter_intro_auth`, `resume_submissions`) now
  has `user_id ... references public.profile (user_id) on delete cascade`.
  - `public.profile` is the application's own table: `user_id` is its
    primary key, with one row per person, made by `ensure_workspace` at
    their first sign-in.
  - Ownership, isolation and removal with the login are unchanged: the
    profile row goes with the login, and these rows go with the profile row.
- **Grants come before row level security.** In every new-table migration
  the `revoke` and `grant` lines for the table now come right after
  `create table` and before `alter table ... enable row level security`.
  - Nothing is granted to `anon`.
  - `authenticated` gets only what the policies use.
- **No other pending migration needed a change.** They add columns,
  functions or constraints to existing tables and touch no reserved schema.

## 2. Twelve migrations, in exactly this order

Apply each file as written. Each can safely be applied twice. This order was
tested from a copy of production's current state (the five above applied).

<!-- remaining:start -->
| # | File | What it is |
|---|---|---|
| 6 | `20261204101000_dbe_panel_summary.sql` | new table `panel_summary` (rewritten) |
| 7 | `20261202150000_mail_outcomes.sql` | functions only |
| 8 | `20261202151500_employer_rootcause.sql` | two columns on `company_candidates` |
| 9 | `20261202160000_discovery_knowledge.sql` | one column on `company_candidates` |
| 10 | `20261203110000_employer_addresses.sql` | new table `employer_addresses` (rewritten) |
| 11 | `20261203110500_employer_places.sql` | new table `employer_places` (grants moved) |
| 12 | `20261203130000_standing_answers.sql` | column on `profile`, new table `resolve_passes` (rewritten) |
| 13 | `20261204150000_mail_refile.sql` | one function |
| 14 | `20261204151000_recruiter_visibility.sql` | two new tables (rewritten) |
| 15 | `20261204110000_mail_catchup_cursor.sql` | two columns on `email_sync` |
| 16 | `20261204130000_resume_submissions.sql` | new table `resume_submissions` (rewritten) |
| 17 | `20261205100000_question_key_memo.sql` | NEW: makes saving an answer fast again (see part 3) |
<!-- remaining:end -->

Fifteen and sixteen carry earlier timestamps than thirteen and fourteen and
are applied after them on purpose.

Seventeen must be last. It keeps results worked out with functions that the
earlier migrations define.

After the last one:

- mirror all twelve into `drizzle/migrations` as before;
- regenerate `src/integrations/supabase/types.ts` from the database, the
  whole file, and keep it;
- check that `node schemacheck.mjs` says 0 errors, 0 behind.

The schema check now reads the generator's newer format (`ComputedFields`
on a table, `Omit<Row, ComputedFields>` as a function's argument), so
`jobs.full_description` is recognised. The one application test that failed
(`sync-scripts.test.ts`) passes once the types are regenerated. Until then it
fails only because `profile.work_availability` is applied but not yet in
`types.ts`.

## 3. Why migration 17 is in this rollout

Every confirmed answer saved makes the database look again at all of the
person's parked postings. With about 450 answers and 245 parked postings
that look now takes about 8 seconds, the most the database allows one
statement, so the save is cancelled.

- Measured in production on 2 Dec: none of the engine's settled answers was
  kept in any round.
- An answer the person saves in the panel runs the same step.

Migration 17 keeps the worked-out forms and sets aside, cheaply, postings
the saved answer cannot affect.

- On a copy of production's size the same look went from about a minute to
  under 1.2 seconds, 0.15 seconds for most saves.
- It decides exactly what the old function decided
  (`loadtest/reconsider-memo.test.sql`).
- It adds one table that nobody but the function can read.

## 4. Interface changes

Unchanged from the release documents. Do each document's interface section
exactly as written, after the migrations and the types. Do not edit any file
in `src/lib`, `src/routes/api`, `supabase/`, `extension/` or any `*.mjs`.

1. **Release B** (`docs/LOVABLE-RELEASE-B.md`): the "When can you work?"
   one-time availability card.
2. **Release C** (`docs/LOVABLE-RELEASE-C.md`): in setup, home city first
   with "Remote only"; title suggestions; the two separate U.S. work
   questions as Yes/No buttons that call `confirmWorkAuthorization`, with
   nothing pre-selected; provenance labels.
3. **Release E** (`docs/LOVABLE-RELEASE-E.md`; Prompt G in
   `docs/UI-OVERHAUL.md` section 18): the Companies panel counts and
   paginated lists ("Showing 1–50 of N").
4. **Release D** (`docs/LOVABLE-RELEASE-D.md`): Resolve All & Resume Applying
   and standing answers; employer addresses; rejections; next step;
   recruiter visibility, off by default.
5. **"Resume sent".** In the application detail drawer (the one that opens
   from a row of the jobs list), add a small "Resume sent" line under the
   status.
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

## 5. Before and after publishing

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
- If a migration is refused, stop there. Report its number and the exact
  message, and apply nothing after it.
- Report separately:
  - the migrations applied, in order, and their mirrors;
  - the types regenerated;
  - each interface change;
  - the test and scan results;
  - that 20261201150000 was left unapplied;
  - the live build marker.
