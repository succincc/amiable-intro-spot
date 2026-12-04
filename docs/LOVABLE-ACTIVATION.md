# Lovable: after OVERDRIVE (2 Dec 2026)

Production has every OVERDRIVE migration (the five, then 6–17, Lovable's
`905411f`). This adds one migration and no interface change.

## 1. One migration

Apply as written. It can safely be applied twice.

<!-- next:start -->
| # | File | What it is |
|---|---|---|
| 18 | `20261205120000_application_evidence.sql` | new table `application_evidence`: what each application form held when Submit was pressed |
| 19 | `20261206140000_daily_cap_optional.sql` | (apx/perf) the daily cap becomes optional: no column default, rows at the old default 50 set to no personal limit, every other value kept; `begin_submit` recreated with only the cap logic changed (a number refuses as before; no limit goes on; an operational runaway circuit of 600 presses an hour for everyone) |
| 20 | `20261206150000_access_gate.sql` | (apx/sec, S5) new table `access_attempts` (requests to join by keyed address hash, service role only) and column `members.request_ref` (the reference the owner checks with the person); the sign-up route works without it |
| 21 | `20261207100000_advisor_search_paths.sql` | (brk/sec, database advisor) pins `search_path = ''` on twelve fully schema-qualified SQL functions (`alter function ... set search_path` only: no body, right or owner changes; each statement runs only where the function exists); see `docs/SECURITY-ADVISORIES.md` |
| 22 | `20261208120000_booking_transitions.sql` | (security warning lov_finding_77fdff5770e402a1) `booking_requests_guard` copied exactly, plus one check: a booking request moves one step at a time (requested -> holding -> confirming -> booked or uncertain; stopped, cancelled or expired before the press). No table, policy or grant change |
| 23 | `20261208110000_engine_identity.sql` | (fin/eng, scoped engine credentials step 1) new table `engine_identity` (non-person engine logins; EMPTY as created; service role only, no rule, grants before row level security, no reference to the managed users table); `app_uid()` and `is_active_member()` each gain one `or` branch that needs a row in that list (a listed engine may act for an approved member or the owner as a person, never with owner rights); new `is_engine()`, `engine_owner()`, `engine_members()`; `catalogue_owner`, `engine_adds`, `save_panel_summary` and `storage_report` also accept a listed engine. With the list empty every answer is as before (40 of 40 identity answers identical; `loadtest/engine-identity.test.sql`); see `docs/ENGINE-CREDENTIALS.md` |
| 24 | `20261209100000_trusted_evidence.sql` | (cl/sec, deep scan C2/C3 and the retained booking warning; needs #23 first) new `ap_trusted_writer()` (a direct database session, the service role, the owner's login or a listed engine; never a member's own API session); BEFORE guards `trg_zz_emails_trusted`, `trg_zz_jobs_trusted`, `trg_zz_evidence_trusted`, `trg_zz_booking_trusted` keep confirmations, outcomes, send records, evidence and booking steps to trusted writers, every manual control of the panel kept; `trg_sync_job_from_email` re-created with `WHEN (ap_trusted_writer())`; `route_scored_job` routes only postings waiting on their score. No table, column, policy or row change. Publish the panel code (Gmail sync on the server client) before applying; see `docs/completion/cl-sec.md` |
| 25 | `20261210100000_person_day.sql` | (ren/sys) "today" is the person's own day: new `person_day_start()` (midnight in `scheduling_prefs.timezone` where the person set one the database knows, else America/New_York; caller's rights, fixed search path, signed in only) and `applications_today()` copied exactly with only the start of the day changed. No table, row, policy or grant to anon; `begin_submit` and `claim_next_job` untouched (their limit still holds in the UTC day as well). Independent of #23 and #24; the engine works the same without it |
| 26 | `20261211100000_send_review_band.sql` | (asr/life) one nullable column, `search_config.send_review` (the person's own choice for postings held for a yes: true sends them unasked, false holds them, null is never chosen and is exactly as before). No default, nothing set, no table rewrite, no function, policy or grant changed; the row's existing row level security covers it. Independent of #23 to #25. The engine reads it only once its applier hunk is merged (`docs/completion/asr-life.md`); until then it changes nothing |
| 27 | `20261211110000_scan_closure.sql` | (asr/life, deep scan of 0949b97; needs #24) a posting's score, its reason, time and rank are written by a trusted writer only (`jobs_score_trusted_guard`, trigger `trg_zz_jobs_score_trusted`), and `route_scored_job` routes only for one; a member's own session records no assessment and changes only its own word on one, done by the person or not needed (`assessments_trusted_guard`, trigger `trg_zz_assessments_trusted`); three restrictive insert policies named `trusted_insert` (mail, submission evidence, assessments) say as row level security what #24's triggers enforce. No table, column or row changes. **Publish the panel first** (its scorer and calling functions moved to the server for an active person) |
| 28 | `20261212100000_employer_address_evidence.sql` | (asr/rec2, owner's decision 3 Dec) five nullable columns on `employer_addresses` (`source_url`, `provenance`, `verified_at`, `evidence`, `research_method`), four checks, and one trigger (`trg_employer_address_provenance`, function `employer_address_provenance`, invoker, empty search path) that writes a row's provenance from its status: `user_confirmed` only where the person confirmed, `user_entered` for their own words, `researched` for what the engine verified, none on an asked or declined row. Rows written before are given theirs; `reason` is untouched. No table rewrite, no policy changed, nothing to anon; grants restated before row level security. Independent of #23 to #27. The engine feels for the columns and runs without this migration as before. Test: `loadtest/employer-address-evidence.test.sql` (22 checks, after `sec-isolation.test.sql`, the migration applied twice). |
| 29 | `20261212110000_owner_least_privilege.sql` | (asr/life2, the owner's decision: equal functionality, not equal authority) `archive_rows` and `archive_rows2` (bodies copied exactly, one condition added) hand a person's rows only to a caller acting for that person (`app_uid() = p_user`): the owner's ordinary session, which never sends `x-act-as`, is handed no member's rows; still the owner's only (the engine login moves with the whole archive path at the cut-over). Storage policy "app owner manages artifacts" (read, write, replace and delete every person's uploaded files) is replaced by the read-only "app owner reads artifacts". No table, column or row changes. **After the engine code that sends the header from the archive job is on main** (`archive.mjs actingFor`) |
| 30 | `20261213100000_member_anthropic_key.sql` | (NEXUS 2, owner-approved) one sealed column `user_keys.anthropic_key` (own-row RLS as `openai_key`) and `resume_usage.provider` may be 'anthropic'. APPLIED by Lovable 884a882a |
| 31 | `20261213120000_ai_consent_shared_intel.sql` | (NEXUS 3) `profile.ai_workloads` (empty default) and `resume_usage.workload`; service-role-only `shared_intel` with RLS on and no member policy; definer functions `shared_intel_note` / `shared_intel_get` (search_path '', membership checked, revoked from anon). APPLIED by Lovable 11833b4d |
| 32 | `20261213140000_member_setup.sql` | (gen/roles, Genesis) new table `member_setup` (one row per person: search mode, Eligible Roles catalog, onboarding progress, introduction seen); own rows only, nothing to anon; the engine does not read it, and every server function answers "not set up" without it |
| 33 | `20261213140500_support_reports.sql` | (GENESIS GEN-PANEL) Beta "Report a Problem": new table `support_reports` (references `profile(user_id)` on delete cascade, never the managed users table; grants before row level security; a member inserts open reports and reads their own, the owner reads all and sets the status; nothing to anon; no function) and a private storage bucket `support` (a member's own folder; the owner reads). Additive, idempotent (applied twice). Nothing in the engine reads it. Test: `loadtest/support-reports.test.sql`; see `docs/genesis/panel.md` |
| 34 | `20261213141500_assess_never_show.sql` | (cert/assess, Certification) "Never show me assessments": `profile.assess_never_show` (boolean, default false), `jobs.assess_reopened_at` and `assessments.reopened_at` (timestamptz). Additive, idempotent; existing own-row security and grants cover the columns; nothing to anon. Applied by Lovable 3 Dec 2026 (3e3296b4) |
| 35 | `20261214100000_external_account_connections.sql` | (Vanguard, reconciled) new table `external_account_connections`: a member's connection to a job platform through the platform's own authorization (none issued yet). References `profile(user_id)`, never the managed users table; members read non-secret columns of their own rows only; the sealed tokens are unreadable to members; writes by the trusted server only (trigger), and application submission can never be enabled. Supersedes the never-applied drafts drizzle 0130/0131. Test: `loadtest/vanguard-tables.test.sql` |
| 36 | `20261214100500_communication_actions.sql` | (Vanguard, reconciled) new table `communication_actions`: the communication record Phone 2.0 and the representative keep per application (reservations before a send or a callback, outcomes, event log), unique per (job, kind, key). Own rows only, nothing to anon, references `profile(user_id)` and `jobs(id)`. Replaces writes to `job_events` that the database refused. Test: `loadtest/vanguard-tables.test.sql` |
| 37 | `20261215100000_submitted_resume_files.sql` | (acc/viewer) HELD: apply only with the owner's approval. One INSERT-only storage policy, "engine keeps submitted resume files": the owner's login or a listed engine (needs #23), acting for a person through x-act-as, may add a file to bucket `artifacts` only at `u/<that person>/sent/<one of their own applications>/<sha256>.<pdf\|docx>`; no update or delete policy, so a kept file is never replaced or removed by the engine; no table, column, function or grant; nothing to anon. Before it is applied the engine's upload is refused, counted, and nothing else changes; the panel says the file was not kept and shows the text as today. Proven by `loadtest/submitted-resume-files.test.sql` (fails without it) |
<!-- next:end -->

What the table holds and who can reach it:

- One row per press: every visible field of the form by its label and
  value, open-ended answers included.
- Passwords, files, hidden fields and social security, date of birth, bank
  or card fields are never kept.
- Only the person can read their own rows and add to them. Nobody can change
  or remove a row through the API.
- Rows are removed with the posting and with the person.
- It references `public.profile`, not the managed users table, and its
  grants come before row level security, as Cloud requires.

Then:

- mirror it into `drizzle/migrations`;
- regenerate `src/integrations/supabase/types.ts`, the whole file, and
  keep it;
- check that `node schemacheck.mjs` says 0 errors, 0 behind.

## 2. Publish

- Run `bun run build`, the application tests, `node unit.mjs`,
  `node uiwiring.mjs` and `node schemacheck.mjs`.
- Run the security scan. Publish only with zero findings.
- Report the migration and its mirror, the types, the results, and the
  live build marker.

Never apply `20261201150000_urgent_notices_live.sql`.

## 3. Panel environment (no code)

`SEAL_UNSEAL_KEY` is a new, optional secret. Leave it unset.

- With it unset, the panel refuses the one mode that turns every stored
  secret back into plain text.
- Every ordinary use of stored credentials is unaffected.
- The owner sets it, in both the panel environment and GitHub's secrets,
  only for the time a way back is actually wanted.
