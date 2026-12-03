# asr/life2 tracker (Operation Assurance, 3 Dec 2026; continued by LIFE3, DB prefix life3_, ports 3430-3439)

Agent LIFE, second branch, from main `271a12a`. The owner's decisions of 3 Dec. Status words: built / tested
(isolated) / on main / published / proven in production. **Nothing here is on main.** No production workflow was
started.

| # | Requirement | Acceptance | Status | Evidence |
|---|---|---|---|---|
| 1 | Review band for every member (owner: yes) | the applier's hunk for EXE; Lovable prompt for #26 and its interface, with verification | handed back (increment 1) | `docs/LOVABLE-DEPLOY-ASSURANCE.md` steps 5 and "The held band's switch"; hunk in `docs/completion/asr-life.md` |
| 2a | Audit: every policy and SECURITY DEFINER function that names the owner | each classed "administers" or "reads content" | done | below |
| 2b | The owner's panel session reads 0 rows of a member's private tables, and still approves and revokes | adversarial test, failing before and passing after | tested (isolated) | `loadtest/owner-least-privilege.test.sql`: before, 5 holes; after, 0 rows in 43 tables, 11 of 11 content tries empty or refused, 3 of 3 file writes refused, 9 of 9 administrative steps kept |
| 2b' | The same over the real database API (PostgREST 12.2.3, signed tokens, as the panel's browser client) | fails without the migration, passes with it | tested (isolated) | `loadtest/owner-least-privilege.rest.mjs`, wired into `e2e.yml`: without #29, 2 failures (archive_rows and archive_rows2 hand the owner's token the member's rows); with it: the owner's token reads 0 rows of another person in 42 tables served (1 refused outright), 0 of 4 credential columns (portal password, mail token, AI key, call key), 0 of 4 content columns, changes nothing; the member reads their own and 0 of anybody else, 7 of 7 admin functions refused; the owner approves, revokes, reads the overview and the engine's list |
| 2c | A member reaches no admin function | adversarial test | tested (isolated) | 23 of 23 refused, each for the right reason ("owner only", row level security, or no row) |
| 2d | Every `*.functions.ts` with the server client; the admin routes | audited, with a test that keeps it | tested (isolated) | `src/lib/owner-boundary.test.ts` (5), `src/lib/activeperson.test.ts` |
| 2e | One additive migration | applied twice; the engine works with and without it | tested (isolated) | `supabase/migrations/20261212110000_owner_least_privilege.sql`; `archive.mjs actingFor` (unit 2 checks) |
| 2f | The engine's path documented as the remaining gap | written | done | `docs/ENGINE-CREDENTIALS.md` section 8 |
| 2g | capability-equality and sec-isolation | pass | pass | local, with the migration: both, and trusted-evidence, scan-closure, person-day, booking-steps, removal, sentby, archive, adaptive, the two archive engines, safeguards (all checks) |
| 3 | Retention 30 days with sanitized logs | set by the owner on 3 Dec (not by us: our token gets 403); logs and artifacts sanitized | retention done (owner); sanitization audited, one leak fixed (tested, isolated) | see "Public logs and artifacts" below |
| 4 | One-click saving (server): idempotent, truthful states, compare-and-set, explicit confirm for sensitive and consent items, reconsideration hook | the click's five states proven on the real database API; two tabs at once: exactly one wins | tested (isolated) | `src/lib/oneclick.ts`, `oneclick.server.ts`, `oneclick.functions.ts saveStructuredAnswer`; `oneclick.test.ts` 6/6; `oneclick.e2e.test.ts` 7/7 (local PostgREST 12.2.3, life3_oc), wired into `loadtest/e2e/paneltests.mjs`; seam `src/lib/answersaved.server.ts reconsiderAfterSave` for REC (and the coordinator's `requestPass`) |
| 5 | Questions page server read: A / B / C, counts reconciled (unique questions vs facts vs applications), small, paginated | one call, pages of 50 at most, B reads no posting, item versions match the save's | tested (isolated) | `src/lib/questionspage.ts`, `.server.ts`, `.functions.ts listQuestionsPage`; `questionspage.test.ts` 3/3; e2e: the listed version saves. Grouping seam `groupOf` for REC's `questiongroups.ts` (not on any branch at 03:00 UTC) |
| 6 | Settings and Inbox: server-side performance | oversized responses and sequential reads fixed; client issues as a Lovable prompt | tested (isolated) | Inbox: `src/lib/inbox.server.ts`, `inbox.functions.ts listInbox, openInboxMessage`, `inbox.e2e.test.ts` 3/3; 729,542 bytes a load before vs about 17 KB after (synthetic, 130 messages of 5 KB). Settings: `sensitiveProvenance` reads 8 columns not the whole profile, reads at once; `workAuthState` reads at once; `getCompanySummary` six counts at once |
| 7 | #26 send_review_band, the switch for every approved member | Lovable prompt | prompt ready (migration on main) | hand-back |
| 8 | Regression found by CI: `loadtest/storage-measure.mjs` did not act for the person (run 47020427276: "not acting for this person") | harness acts as archive.mjs does | fixed, passes locally | commit 1fd28be |

## 2a. What names the owner, and what it gives (effective structure: every migration on main)

| Object | Gives the owner | Class | State |
|---|---|---|---|
| Row level security on 43 tables of people's rows (`own_rows` and kin) | nothing: "my own rows, and I am active", by `app_uid()` | n/a | the owner's session with no header sees only the owner's rows |
| `app_uid()` honouring `x-act-as` for the owner's login | any person's rows, read and write | **the engine's path** | the remaining gap; closes at the cut-over |
| `members` policies; `engine_members()` | the list of people, approve, revoke, remove | administers | kept |
| `admin_overview()` | one line an account: name, address, state, dates, yes/no facts and counts | administers | kept; the test fails if it ever carries another key or private text |
| `admin_reset_workspace(p_user)` | empties a person's workspace | administers | kept; found: leaves 28 newer tables (step in ENGINE-CREDENTIALS section 8) |
| `archive_rows`, `archive_rows2` | **whole rows (postings, mail, assessments, notes, runs) of any person named** | **read content** | closed by #29: only a caller acting for that person |
| `archive_plan`, `archive_report`, `archive_apply`, `archive_remove`, `archive_record(2)`, `archive_pack_*`, `archive_orphans`, `archive_policy`, `posting_texts_gc`, `compact_postings`, `retention_apply` | counts, sizes, paths, and the removal of rows already filed | privileged operations | kept, the owner's |
| `storage_usage`, `storage_detail`, `storage_report`, `schema_export`, `schema_report` | sizes and structure | infrastructure | kept |
| Storage "app owner manages artifacts" | **read, write, replace, delete every person's uploaded files** | **read and change content** | #29: read only (the engine attaches the file) |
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
| `archive_rows(2)` need the caller to act for the person | any session of the owner was handed any person's rows | the SQL tests with and without the migration; the three archive harnesses with and without it; the safeguards harness (all checks) both ways | none | no: the archive job is not part of a round. If #29 were applied before this branch's `archive.mjs` is on main, archiving a member's rows stops with "not acting for this person" (nothing is removed without its file): apply after the merge |
| Owner's login: uploaded files read only | read, write, replace, delete | the SQL test | none | no: the applier only reads the file |

## Public logs and artifacts (objective 5, 3 Dec)

Retention: set to 30 days by the owner on 3 Dec (repository setting; our token cannot). Artifact steps that ask
for more (natcat, natcold: 90) are capped by that setting.

Sanitization, read from public logs (GitHub API, read only; no workflow started): 29 job logs of 10 production runs
on main (apply fresh, apply timed, mail, resolve, discover, quick, tailor, natcat, measure, oracle; 2 Dec 23:00 to
3 Dec 02:45 UTC), 2.0 MB. Found: 0 e-mail addresses, 0 tokens or keys (JWT, GitHub, Groq, Gemini, OpenAI forms),
0 phone numbers; employers printed as employer-xxxxx 1,100 times; hosts printed: package mirrors, github.com,
127.0.0.1, the project's public SUPABASE_URL and APP_URL (environment lines, public configuration, not secrets).
**One leak:** apply (timed) 47015143821 printed "worked for employer-xxxxx Financial Group before": the rest of an
employer's name after its alias (the form named the employer in more words than its record). Fixed in `quiet.mjs`
(the alias stands for the whole name), unit check added; before/after shown on the same line. The logs already
published keep it until they expire (30 days) or the owner deletes that run's logs.
Artifacts: `monitor-*` (resolve.yml) carry `stats-*.json` (counts) and `found-*.bin` sealed with the repository's
secret (no key: not written). `catalogue-cold` / `catalogue-coldtier` (natcat, natcold) carry the shared employer
catalogue (public directory records: names, domains, states), no person's data; they are employer names in a
public artifact: an owner decision whether to keep publishing them (no change made).

## Defense: integrated security assessment of the combined release (main 070e15f, then 49c47d7; LIFE3, 3 Dec)

Read: every `*.functions.ts` (createServerFn with and without the auth middleware), every route under
`src/routes/api`, every use of the service client, the new pieces on main (Lovable's three-section Questions page
8a7b07e, `requestPass`, `sessionowner.ts bindUser` coalescing, migration 20261212100000), href sinks in the panel.

| Area | Finding | Severity | State |
|---|---|---|---|
| requestPass (a save or the button dispatches the resolve pass with the owner's repository token) | any signed-in login, a held or revoked one included, could dispatch; the button had no throttle (only saves did): a script could spend the token's API allowance (runners are bounded by the workflow's concurrency group: one running, one waiting) | medium | **fixed** (fd2d864): active person only (asked of the database as the person), none while the last pass is on its way, at most one a minute per person per server instance; 3 tests |
| requestPass, residual | the "on its way" check reads the person's own `resolve_passes` row, which their session may update | low | open: a column grant (requested_at written only by the server) needs a migration; the per-instance limiter and the concurrency group bound it meanwhile |
| sessionowner.ts bindUser / loadReview coalescing | keyed by `context.userId` from verified claims (`getClaims`), never from the caller; a load is shared only by the same verified person, and nothing is kept after it ends | none found | kept |
| Server functions without the auth middleware | one: `getPublicPortfolio` (public by design: a page the person published, slug of 16 to 32 characters, `publicView` fields only) | none | kept |
| Service client in server functions | `members` and `provision` check `is_app_owner` as the person first; `calling` and `engine` go through `serverClientFor` (active person, `forUser`); `companies` reads the shared catalogue only | none found | kept |
| API routes | every engine route checks `x-engine-key` (`engineKeyOk`); `access/request` is the rate-limited public door; `google/callback` binds the OAuth state to the browser that started it | none found | kept |
| Employer address columns (20261212100000) | provenance written by a trigger from status; `user_confirmed` only from status `confirmed`; invoker, empty search path, revoked from public/anon/authenticated; own_rows policies unchanged; https-only source_url | none found | kept |
| Questions page (8a7b07e) | interface only; it calls existing own-session functions | none found | kept |
| Untrusted posting and mail content in the panel | React 19.2.8 blocks `javascript:` URLs in `href`; posting links go through `httpOnly` in journey.ts; mail bodies rendered as text; no `dangerouslySetInnerHTML` outside the chart library's static CSS | none found | kept |
| Public logs | "worked for employer-xxxxx Financial Group": the rest of a name after its alias (run 47015143821) | medium (public) | **fixed** (quiet.mjs + unit check); the published log stays until it expires (30 days) or the owner deletes that run's logs |
| Owner least privilege | the owner's ordinary session read members' archived rows and could change their uploaded files | high | **fixed** by #29 (tested: SQL and real PostgREST, fails without it) |
| Employer address discovery (EXE, main 49c47d7): outbound reads of OpenStreetMap and employer sites | addresses come from untrusted text (an OSM record's website tag anyone can edit, page links, redirects) and were fetched as given with redirects followed: a record or page could send the runner to 169.254.169.254, 127.0.0.1 or an internal name (SSRF; the answer is parsed for an address and its URL kept as evidence) | medium | **fixed** (3cb7990, publichost.mjs): public sites by name only, every redirect checked by hand; unit 2 checks, employerbench 6/6 unchanged |
| Employer page text as instructions | employerfind/employerprep/employerresearch use no model; addresses are taken from JSON-LD, og tags and address patterns; the Nominatim host is fixed | none found | kept |
| DISC title synonyms (titlesyn) and feeds for every member | titlesyn is pure; feeds reads each member's titles with x-act-as naming them (the engine's path) and adds only employer names to the shared catalogue; member titles are not printed | none found | kept |

## Autonomy audit (read only; 3 Dec)

Evidence: `node autonomy.mjs` on this branch: 32 steps in 9 stages, 18 need nobody, 9 the person's once, 5 theirs
each time; 0 done by the extension; 0 problems. The clock: watch.yml every 10 minutes (cron plus backfill) calls
`/api/public/cron/tick` and starts each workflow of its `jobs_list` when due.

| Subsystem | Trigger | Runs with the website closed | Defect |
|---|---|---|---|
| Discovery | discover.yml (clock, 2 h), sweep.yml (clock, 4 h; own cron paused by the 1 Dec database-load hold), feeds (12 h), boards (4 h), major-boards (6 h), usajobs (12 h), natcat (6 h), crawl (24 h), nearby (72 h) | yes: GitHub Actions on the clock | sweep's own cron paused (the clock covers it) |
| Qualification (scoring) | measure.yml (clock, 2 h; own cron 3 h), sweep `score` | yes | none |
| Tailoring | tailor.yml (clock, 1 h; own cron 3 h) | yes | none |
| Apply | apply.yml (clock, 1 h, as_scheduled; own cron 3 h), quick.yml (clock, 1 h), ATS lanes (oracle, successfactors, icims, adp, ukg, smartrecruiters, jobposting) | yes; only for people with START on (forusers.mjs reads `profile.autopilot`) | none |
| Question resolution | answers.yml (clock, 6 h, pass), resolve.yml (clock, 6 h); a save in the panel starts a pass at once (requestPass) | yes (6 h at most); faster only when a save is made | a save starts a pass only where the panel has GITHUB_TOKEN and GITHUB_REPO set (not verifiable from here) |
| Employer accounts | inside apply rounds (passwords.mjs, sealed), the person's switch | yes | none |
| Gmail sync | tick turn `mail` (claim every 25 min, watch every 10 min); mail.yml (hourly cron, clock 2 h) asks the same route | yes, every 25 to 35 min (the scheduler drops some watch runs; backfill restarts it) | none |
| Verification codes, links, receipts | `/api/public/email/verify-code`, `verify-link` from apply rounds; receipts in the tick's mail turn | yes | none |
| Follow-ups | tick mail turn (replyplan.server.ts), outreach.yml (clock, 6 h, mode=send; OUTREACH_SEND_KEY unset by decision, so dry), summary.yml (12:07 UTC) | yes | sending stays off by owner decision |
| Assessments | invitations recorded and reminded in the tick's mail turn (assessagent.server.ts); taking one: assess.yml by hand only | recording yes; taking: off by design (rules) | none |
| Interview scheduling | tick mail turn (calendar.server.ts, booked counts) | yes, once the person marked their windows | none |
| Calling (where enabled) | tick turn `calls` (every 25 min), off unless switched on | yes | none |
| Recovery | watch.yml restarts what has not run (job table, backfill), tick `health` (every 25 min) emails the owner when something stopped; stuck.yml, holdfail.yml by hand | yes | none |
