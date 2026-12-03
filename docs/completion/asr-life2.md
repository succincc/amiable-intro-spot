# asr/life2 tracker (Operation Assurance, 3 Dec 2026; continued by LIFE3, DB prefix life3_, ports 3430-3439)

Agent LIFE, second branch, from main `271a12a`. The owner's decisions of 3 Dec. Status words: built / tested
(isolated) / on main / published / proven in production. **Nothing here is on main.** No production workflow was
started.

| # | Requirement | Acceptance | Status | Evidence |
|---|---|---|---|---|
| 1 | Review band for every member (owner: yes) | the applier's hunk for EXE; Lovable prompt for #26 and its interface, with verification | handed back (increment 1) | `docs/LOVABLE-DEPLOY-ASSURANCE.md` steps 5 and "The held band's switch"; hunk in `docs/completion/asr-life.md` |
| 2a | Audit: every policy and SECURITY DEFINER function that names the owner | each classed "administers" or "reads content" | done | below |
| 2b | The owner's panel session reads 0 rows of a member's private tables, and still approves and revokes | adversarial test, failing before and passing after | tested (isolated) | `loadtest/owner-least-privilege.test.sql`: before, 5 holes; after, 0 rows in 43 tables, 11 of 11 content tries empty or refused, 3 of 3 file writes refused, 9 of 9 administrative steps kept |
| 2b' | The same over the real database API (PostgREST 12.2.3, signed tokens, as the panel's browser client) | fails without the migration, passes with it | tested (isolated) | `loadtest/owner-least-privilege.rest.mjs`, wired into `e2e.yml`: without #28, 2 failures (archive_rows and archive_rows2 hand the owner's token the member's rows); with it: the owner's token reads 0 rows of another person in 42 tables served (1 refused outright), 0 of 4 credential columns (portal password, mail token, AI key, call key), 0 of 4 content columns, changes nothing; the member reads their own and 0 of anybody else, 7 of 7 admin functions refused; the owner approves, revokes, reads the overview and the engine's list |
| 2c | A member reaches no admin function | adversarial test | tested (isolated) | 23 of 23 refused, each for the right reason ("owner only", row level security, or no row) |
| 2d | Every `*.functions.ts` with the server client; the admin routes | audited, with a test that keeps it | tested (isolated) | `src/lib/owner-boundary.test.ts` (5), `src/lib/activeperson.test.ts` |
| 2e | One additive migration | applied twice; the engine works with and without it | tested (isolated) | `supabase/migrations/20261212110000_owner_least_privilege.sql`; `archive.mjs actingFor` (unit 2 checks) |
| 2f | The engine's path documented as the remaining gap | written | done | `docs/ENGINE-CREDENTIALS.md` section 8 |
| 2g | capability-equality and sec-isolation | pass | pass | local, with the migration: both, and trusted-evidence, scan-closure, person-day, booking-steps, removal, sentby, archive, adaptive, the two archive engines, safeguards (all checks) |
| 3 | Retention: logs through quiet.mjs, artifacts counts only | audited; what is code fixed | see below | |

## 2a. What names the owner, and what it gives (effective structure: every migration on main)

| Object | Gives the owner | Class | State |
|---|---|---|---|
| Row level security on 43 tables of people's rows (`own_rows` and kin) | nothing: "my own rows, and I am active", by `app_uid()` | n/a | the owner's session with no header sees only the owner's rows |
| `app_uid()` honouring `x-act-as` for the owner's login | any person's rows, read and write | **the engine's path** | the remaining gap; closes at the cut-over |
| `members` policies; `engine_members()` | the list of people, approve, revoke, remove | administers | kept |
| `admin_overview()` | one line an account: name, address, state, dates, yes/no facts and counts | administers | kept; the test fails if it ever carries another key or private text |
| `admin_reset_workspace(p_user)` | empties a person's workspace | administers | kept; found: leaves 28 newer tables (step in ENGINE-CREDENTIALS section 8) |
| `archive_rows`, `archive_rows2` | **whole rows (postings, mail, assessments, notes, runs) of any person named** | **read content** | closed by #28: only a caller acting for that person |
| `archive_plan`, `archive_report`, `archive_apply`, `archive_remove`, `archive_record(2)`, `archive_pack_*`, `archive_orphans`, `archive_policy`, `posting_texts_gc`, `compact_postings`, `retention_apply` | counts, sizes, paths, and the removal of rows already filed | privileged operations | kept, the owner's |
| `storage_usage`, `storage_detail`, `storage_report`, `schema_export`, `schema_report` | sizes and structure | infrastructure | kept |
| Storage "app owner manages artifacts" | **read, write, replace, delete every person's uploaded files** | **read and change content** | #28: read only (the engine attaches the file) |
| Storage: the owner reads, writes, removes the archive bucket | every person's archive file | the archive job's path | the remaining gap (ENGINE-CREDENTIALS section 8) |
| `company_candidates`, `employer_places` (owner or engine writes) | the shared catalogue | shared data | kept |
| Views `v_*` | nothing more than the tables: `security_invoker` | n/a | - |

Server functions with the server's client: `members.functions.ts` (remove, decide, sync holds: owner only, by
`is_app_owner` asked as the signed-in person, before the client is touched), `provision.functions.ts` (states
and counts; keys counted, never read), `companies.functions.ts` (the shared catalogue), `visibility.functions.ts`
(a page a person chose to publish), and through `activeperson.server.ts` the calling functions, the scorer and
mail sync (the signed-in, active person's own rows). Admin page: `members`, `admin_overview`,
`admin_reset_workspace`, `decideMember`, `removeMember`, `provisionReport`; nothing else.

## Baseline and regression note

| Change | Before | Tested on | REFIXED | Can it lower sending? |
|---|---|---|---|---|
| `archive_rows(2)` need the caller to act for the person | any session of the owner was handed any person's rows | the SQL tests with and without the migration; the three archive harnesses with and without it; the safeguards harness (all checks) both ways | none | no: the archive job is not part of a round. If #28 were applied before this branch's `archive.mjs` is on main, archiving a member's rows stops with "not acting for this person" (nothing is removed without its file): apply after the merge |
| Owner's login: uploaded files read only | read, write, replace, delete | the SQL test | none | no: the applier only reads the file |
