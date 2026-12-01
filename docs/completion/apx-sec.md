# APEX agent SEC: security, resilience and self-recovery

Branch `apx/sec` from main 8c1c978. Inventory area F, and the resilience part of G.
Statuses: built / tested-isolated / on main / published / proven in production. Nothing here is on main or in production yet.

## 1. Deep security audit of main 8c1c978 (1 Dec 2026)

Method: the full current structure (production baseline + every migration >= 20261128060000, incl. 20261205100000_question_key_memo and 20261205120000_application_evidence) built in an isolated Postgres 16 (`apx_sec_iso2`), catalogue queries over every function, table, view, grant and policy; every file under `src/routes/api`; every server function in `src/lib/*.functions.ts`; all 54 workflows; `npm audit --omit=dev` on an isolated copy (/tmp/sec-eval).

| # | Finding | Severity | Status | Evidence |
|---|---|---|---|---|
| A1 | RLS on every person table, by rule and by behaviour (member B, pending, anonymous, x-act-as) | — (holds) | tested-isolated | `loadtest/sec-isolation.test.sql` on the full structure: `sec-isolation: ok` (31 tables seeded; application_evidence by `evidence.test.sql`, which refuses another person's posting and name and reads 0 of another's rows). Every public table has RLS on; views are `security_invoker`. `question_key_memo` (h, k, at) holds no person's data: RLS on, no policy, no grant to anon/authenticated (service role only) |
| A2 | SECURITY DEFINER functions: 69 in public; every one has a pinned search_path (`''` or `public, pg_temp`); none executable by anon except `app_uid()` / `is_active_member()` (identity helpers: null/false for anon) | — (holds) | tested-isolated | catalogue query; the 39 executable by `authenticated` each check `is_app_owner()` or scope to `app_uid()` + `is_active_member()` (read by hand: archive_*, storage_*, schema_*, retention/compact/gc owner-only; text_stamps, reconsider_posting, audit_past_applications, mail_* self-scoped; full_description returns the private text only for the caller's own posting; request_access only for the signed-in caller) |
| A3 | Old baseline tables (jobs, profile, answers, user_keys, members, app_owner, ...) carry Supabase's default table grants to `anon` | Low (defence in depth) | reported, not changed | RLS is on and no policy names anon or PUBLIC, so anon reads 0 rows (A1). A `revoke all ... from anon` migration is possible but touches tables the panel reads; owner/Lovable decision |
| A4 | Every `src/routes/api/public` route: 9 behind the engine key (`engineKeyOk`, sha256 + timingSafeEqual, 401 before any read); 2 public by design (access/request, google/callback) | — (holds) | unit + `src/lib/enginekey.test.ts` | personFor: x-act-as only for an approved member or the owner; x-person by roster place only |
| A5 | Gmail consent: sealed state (HMAC, 20 min) + browser-bound cookie nonce (S2 fix) | — (holds) | read; google.server.ts | Info: the HMAC key is derived from GOOGLE_CLIENT_SECRET; with it unset states would be forgeable, but the code exchange then fails too |
| A6 | **S5: access requests** — address enumeration (409 "already a login"), one global 25/h limit (one caller could close the door), not address-verified | Medium | **partly fixed (built, tested-isolated)**; address verification still blocked | §2 below |
| A7 | **verify.yml (the read-only path) handed `QUICK_STATE_KEY \|\| ENGINE_API_KEY` to branch runs** (DESC_CACHE_KEY). Where QUICK_STATE_KEY is unset, any branch's code got the engine key, which can seal/reseal stored secrets, send outreach mail and read every mailbox through the API routes | Medium-High (insider / development isolation: needs push access) | **fixed** (built, unit) | verify.yml line fenced to main; `wfcheck.mjs`: on the read-only path only APPLYPILOT_EMAIL/PASSWORD may go unfenced (engine, seal and state keys never); unit check proves the old line is now caught |
| A8 | verify.yml gives branch runs the owner's production sign-in (by design: "read-only path"); read-only is enforced in JS (budget.mjs readOnlyRefusal) in the branch's own code, which the branch can change | Medium (design) | reported | Remedy needs a read-only database login (owner decision "scoped least-privilege engine credentials", I-list). Until then: only the coordinator dispatches verify.yml, from main |
| A9 | 16 workflows had no `permissions:` block (the run token takes the repository default, which could not be read: the proxy refuses `actions/permissions`) | Low | **12 fixed** (`contents: read`: adp, boards, feeds, icims, jobposting, major-boards, oracle, outreach, smartrecruiters, successfactors, titles, ukg — none uses the token); 4 left (apply, resolve, summary, tailor use the token for dispatches / run listings) | unit check names the four; continuation: give each its least set (`actions: write` + `contents: read`) through checks |
| A10 | No `pull_request_target` / `workflow_run` triggers; every action pinned to a major; artifacts: sealed bytes + counts (resolve), public business records (natcat/natcold) | — (holds) | read | |
| A11 | resolve.yml `MONITOR_NEAR: NJ`, natcold `--states NJ,NY,PA,GA` name the owner's region in a public file | Low (privacy, AGENTS.md "nothing that says where they live") | reported (another agent's workflow logic) | a state is coarse; move to a repository variable if the owner wants it out |
| A12 | SSRF: `detectAts` follows a careers URL with redirects, no private-address guard | Low | reported | URLs come only from `company_candidates`, written by the owner alone (policy `catalogue_owner`); Workday tenants guarded (S4); discover parts `safeAddressPart` |
| A13 | `cron/sweep` returns an error's first stack frames | Info | reported | engine-key callers only |
| A14 | Dependencies | production: none; dev only: 1 critical (not applicable), 2 moderate | reported, not changed | `npm audit --omit=dev` (fresh resolution, 281 production packages): 0. `bun audit --prod` on the repo's own bun.lock: 0 of 320. `bun audit` with dev tooling: cross-spawn 7.0.6 via eslint (GHSA-ghv9-86vm-4v8m, critical, Windows batch files only: never on these Linux runners or the panel), esbuild <=0.24.2 dev server (moderate, dev server only), minimatch via eslint (moderate, ReDoS in lint globs). No lockfile change: the lock is shared with Lovable's build and node_modules is shared by eight agents; `bun audit fix` within ranges is the one-commit follow-up through checks |
| A15 | Public server function `getPublicPortfolio` (no session) | — (holds) | read | slug `^[a-z0-9]{16,32}$`, switch `pagesOn`, `publicView` re-checks every value (S10) |

No High or Critical finding remains open in the code read. A7 is fixed; A8 is a design decision the owner holds.

## 2. S5 (F1): what was built without mail or public sign-up

`src/lib/accessgate.server.ts`, `src/routes/api/public/access/request.ts`, migration `20261206150000_access_gate.sql` (my range), `src/lib/accessgate.test.ts` (7 tests).

- **Enumeration-safe**: an address that already has a login gets the same 200, the same words and a reference of the same shape (one that leads nowhere) as a new request. No 409.
- **Per-caller allowance**: 3 an hour, 6 a day, by an HMAC of the caller's address as the edge sets it (`cf-connecting-ip` only: headers a caller can write are not read), keyed with `ACCESS_BUCKET_KEY`, else the service-role key (no key of 16+ characters, or no edge address: no per-caller limit, never a shared bucket); the attempt is written first and then counted, so a burst cannot all read zero; rows kept 48 h; the address is never stored. The global 25/h and the 150-waiting cap stay as the last line. When the per-caller limit is not in force the server logs one line saying so (no caller data).
- **Owner-checked reference**: each request carries an 8-character reference (no 0/O/1/I/L) shown to the requester and stored in `members.request_ref`; the owner approves only after the person, reached by a way the owner already knows, reads it back.
- Feature-detected: without the migration the route works as before (global limit, no stored reference).
- Migration: applied twice cleanly; `access_attempts` has no user_id (not a person table), grants before RLS, nothing to anon or authenticated, service role only.

**What remains (honest):** the address is still not proven to belong to the requester; someone can file a request in another person's address (the owner's read-back check is what stops that becoming a workspace). If the panel is not behind Cloudflare (no `cf-connecting-ip`), the per-caller limit is off and only the global limit holds (the log line says so; check it after publish). The existing-address path does one stand-in read to even out timing; a members write and the login creation still differ, so a patient timing attacker may still tell them apart (low). Real verification needs a mail path (owner decision I11).

## 3. Resilience (G)

| Case | Covered by | Status |
|---|---|---|
| Browser install fails (Ubuntu mirror "Could not wait for server fd") | every workflow's install now 3 tries with 30/60 s pauses (13 workflows, 16 installs; apply.yml already had it) | built; unit: every install is in the loop, and the loop itself survives 2 failures and fails the step on the 3rd (fake npx) |
| Worker killed mid-round / at Submit | e2e scenarios `killed-mid-submit`, `signal-at-submit` | passed on this branch (e2e 46705550096) |
| Database slow / outage mid-round → exit 75, breaker, canary restore | `loadtest/e2e/outage.mjs` (quiet.mjs exits 75 on a gone database) | passed on this branch (e2e 46705550096) |
| AI provider exhaustion | e2e scenario `ai-quota` | passed on this branch (e2e 46705550096) |
| Scheduler interruption / duplicate requests | `start-stop`, `cap-at-submit` (two rounds at once), loadtest claims at 2/8/16/30 workers, fastlane race | passed (loadtest 46702965844, e2e 46705550096) |
| Failed / partial migration | loadtest "partly migrated production schema" step (twice, documented order) | passed (loadtest 46702965844) |
| G5: a runner's request answered 403 "not a person with a workspace" while the database was down | `src/lib/whofor.server.ts` `nobodyHere`: asks the database once more; 503 + Retry-After when it cannot answer, the 403 only when it can. Seven engine routes (not tick.ts, outside this brief). Callers treat any non-200 the same (sweep.yml: bounded, 3 in a row stops), so nothing else changes | built; `src/lib/whofor.test.ts` (2) |

## 3b. Inventory items (area F, resilience of G)

| Item | Status after this branch | Evidence / next |
|---|---|---|
| F1 (S5) | partly closed: enumeration and per-caller limiting built (tested-isolated); address verification blocked (no mail path; owner I11) | §2; publish 20261206150000 + Lovable prompt |
| F2 (S6) | unchanged: on main; needs the Lovable publish; `SEAL_UNSEAL_KEY` unset (correct) | sealscope.test.ts |
| F3 (S2) | unchanged: on main, needs publish; signed-in check 5 below | |
| F4 (S1/S3/S4/S10) | unchanged; re-read during this audit, holds | A4, A12, A15 |
| F5 (extension loop) | **resolved in code: COMPLETION.md is right, sec.md row 6 is stale.** extension/ and public/applypilot-extension.zip are 1.4.5; `running` is never set true anywhere (START replies "applying runs on ApplyNow's servers" and sets it false), so the old autopilot `loop()` (claim_next_job → applyToJob) cannot start; only START_HAND (the person's own by-hand list) runs | read of extension/background.js and the zip's background.js (0 \`running = true\`). Left: the owner confirms the live site serves the 1.4.5 zip (download from the panel, manifest version) |
| F6 | UI only (Lovable) | |
| F7 (isolation) | strengthened: engine key no longer reaches branch runs through verify.yml; fence rule now reads the branch side of `||` | A7; unit |
| G5 | built (503 when the database is down) | above |
| G1, G15, G16 | unchanged (production confirmation needed) | |
| G3 | not touched (loadtest claims at 30 workers) | |
| G6 (Node 20 actions) | not touched (one commit through checks; other agents edit workflows today) | |

Owner check (no workflow needed): GitHub Settings → Actions → General → Workflow permissions: set "Read repository contents" as the default (A9; the proxy refuses this API to agents).

## 4. CI on this branch

| Run | Commit | Result |
|---|---|---|
| checks 46700199956 | 2db4c25 | success (panel, applier Node 20, applier Node 22, window, fixtures) |
| loadtest 46700217408 (sizes 2) | 2db4c25 | failure in one step: "not in the rollout: 20261206150000_access_gate.sql" (the migration was not yet listed in docs/LOVABLE-ACTIVATION.md); fixed in 09d9277. sec-isolation and removal passed in that run |
| checks 46702960656 | 27f8660 | success (all five jobs; the browser install steps now carry the retry loop) |
| loadtest 46702965844 (sizes 2) | 27f8660 | success: claims at 2/8/16/30 workers "every posting taken exactly once", removal OK (twice), sec-isolation ok (full structure and the partly migrated one, access_gate applied twice in the rollout order) |
| e2e 46705550096 (sizes 2; scenarios ai-quota, killed-mid-submit, signal-at-submit, cap-at-submit, start-stop; outage true) | 27f8660 | success: sizes 2 "no posting sent twice, no person's details on another's"; scenarios 5 of 5 passed (ai-quota: 30 of 30 model calls refused, round exit 0, 0 people in error; signal-at-submit: 3 presses being written when stopped, 0 marked after the stop; cap-at-submit: 0 sent after the cap was lowered; start-stop: 0 sent to stopped people after the stop; killed-mid-submit passed); outage: "every check passed" (the round during the outage suspended at once) |

Local: unit 1180/1180; vitest accessgate (9), whofor (2), enginekey, sync-scripts, scope: passed; tsc clean; engine eslint clean; wfcheck 54 files, 0 problems; sec-isolation on a fresh full structure with the new migration: ok.

## 5. Lovable

### Deep-scan request (paste into Lovable)

> Please run your full (deep) security scan on this project, not only the basic scan, and give me every finding with its severity, the file or database object, and the evidence. In particular check: (1) row-level security on every table in the public schema, including application_evidence, question_key_memo, access_attempts and members; (2) every SECURITY DEFINER function's search_path and who may execute it; (3) every server route under src/routes/api/public and every server function, whether it checks the signed-in user or the x-engine-key header before reading or writing; (4) the sign-up request page (/api/public/access/request): rate limiting and whether it reveals which emails already have a login; (5) the Gmail connection flow (state and cookie on /api/public/google/callback); (6) secrets exposed to the browser bundle or in page responses; (7) default table grants to the anon role. Do not change any code or database object as part of the scan; just report.

### Prompt: show the request reference (after the migration is published)

> On the sign-in page, after a sign-up request is sent, the server's JSON answer now has `message` and `reference` (like "ABCD-2345"). Show `message` instead of the fixed "Sign-up request sent…" notice, and below it show "Your reference: <reference>" in a monospace font, with the line "Keep this; the owner may ask you to read it back." Do not change anything else on the page. On /admin, in the list of pending requests, read `supabase.from("members").select("user_id, request_ref").eq("status", "pending")` (the owner may read members; if the column is missing, show nothing) and show each one's `request_ref` as "ABCD-2345" beside the name, with the hint "Ask the person to read this back before approving." Do not change approval logic.

### Publish request

Migration `20261206150000_access_gate.sql` (additive; new table `access_attempts`, nullable column `members.request_ref`). The route works without it.

### Signed-in UI security checks (owner, on the published panel)

1. Signed out: open /settings, /admin, /dashboard: each sends you to sign-in, and shows no data while loading.
2. As a member (not owner): /admin is refused; the network panel shows no other person's rows in any answer.
3. Sign-up form: a request for an address that already has a login says the same as a new one (no "already a login").
4. Make 4 sign-up requests within an hour from one browser: the 4th says "Requests are not being taken right now".
5. Connect Gmail: works; then copy the Google consent link into another browser and finish there: it must be refused ("not started from your panel").
6. Settings → Gmail and Calling: no token or key value appears in the page or in the network answers (only "connected" / booleans).
7. Recruiter portfolio (if on): the public page shows only chosen fields; a `javascript:` link is not rendered as a link.
8. Sign out, press Back: no private page content is shown from cache.
9. The owner's "act as" (if offered): a member cannot use it (x-act-as is ignored for members).
