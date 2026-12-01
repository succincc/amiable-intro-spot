# fc-sec: independent security and privacy review (Workstream 21) and new-user readiness (Workstream 26)

Branch `fc/sec` = `origin/fc/int2` (release D) + `origin/fc/rele` (release E) + `origin/fc/mail2`, merged here for
review (conflicts in forusers.mjs, scope.server.ts, unit.mjs, loadtest.yml resolved by keeping both sides; see the
merge commits). Isolated infrastructure only: local Postgres (`sec_*` databases), PostgREST, the loadtest/e2e stand-ins.
No production row, workflow or endpoint was touched. Statuses: built / tested-isolated / production-verified / blocked /
awaiting-owner.

## Findings

| # | Severity | Finding | Evidence | Status / fix |
|---|----------|---------|----------|--------------|
| S1 | High (money) | Premium resume writer: this month's spend read in ONE request (`limit=5000`), but the database answers at most 1,000 rows: past 1,000 premium calls a month the spend was undercounted and the person's limit could be passed without end. A failed ledger write was ignored (`.catch(() => {})`); a timed-out call and a reply without usage were charged $0. | resumemode.mjs premiumTailor | fixed 51d48b8: `readLedger` pages the month (fails closed if unreadable or > 50 pages); a failed ledger write stops the writer for the run (`LEDGER.broken`); a cut-off call and a reply with no usage are charged the most they could cost. unit block "premium limit (fc-sec)". tested-isolated |
| S2 | Medium | Gmail OAuth state sealed but not bound to the browser: a member could pass the consent address to somebody else and connect THEIR mailbox (gmail.readonly + gmail.send) into the member's workspace. | engine.functions.ts gmailAuthUrl, callback.ts | fixed 7d5435a: 20-min HttpOnly SameSite=Lax cookie on the callback path with a nonce, sealed into the state; callback connects nothing without it; cookie cleared on every answer. Kill switch `GMAIL_STATE_COOKIE=off` (panel env). google-state.test.ts, google-callback.test.ts. tested-isolated. NOTE: the panel must be used on the same origin as APP_URL (applynow.lol); a connect started on a preview domain now fails with "not started from your panel". |
| S3 | Medium | Outgoing mail header injection: `buildRaw` wrote To / Subject / In-Reply-To from the employer's own message verbatim; a line break (an encoded subject decodes to one) adds Bcc/To/body of the sender's choosing to the person's automatic reply. | gmail.server.ts buildRaw | fixed 6134d3e: each header value one line, non-ASCII subject RFC 2047 encoded; attachment message's To/Cc/type/filename likewise. gmail-headers.test.ts. tested-isolated |
| S4 | Low | SSRF from the panel server: discovery built `https://{tenant}.{pod}.myworkdayjobs.com/...` from the person's own `companies` row; a tenant like `evil.example/x#` sent the server's request elsewhere. | discover.server.ts pullOne | fixed 6a0f79e: token/tenant/pod/site must be `[A-Za-z0-9._-]{1,120}`. discover-token.test.ts. tested-isolated |
| S5 | Low | `/api/public/access/request` creates logins with `email_confirm: true` for any address: someone can request access in another person's name; the owner sees an address nobody proved. Also says "There is already a login for that email" (enumeration) and its 25/hour limit is global (anyone can hold sign-ups shut). | access/request.ts | awaiting-owner (product decision: confirm the address before the owner sees it, or show "address not verified" in /admin) |
| S6 | Low | `/api/public/cron/seal` mode `unseal` writes every sealed secret back as plain text for anybody holding ENGINE_API_KEY: database + engine key is enough to undo sealing. | cron/seal.ts | awaiting-owner (suggest: unseal only with a second secret, or remove the mode once sealing is proven) |
| S7 | Low | Emailed codes/links (vcode.ts) trust the From address; a spoofed From from a portal domain without DMARC that lands in the inbox passes the sender check (a wrong code only fails the step; links are held to the portal's domain). | src/lib/vcode.ts fromPortal | open, owner MAIL: also require Gmail's `Authentication-Results` dmarc=pass / spf=pass for the portal's domain |
| S8 | Info | Dependencies: production `bun audit --prod` 0 vulnerabilities (320 packages); npm audit --omit=dev (lock from package.json) 0. Dev only: cross-spawn critical (Windows batch files; eslint), esbuild moderate (dev server), minimatch moderate (eslint): no runtime path. | /tmp copy | reported, no change |
| S10 | Low (needs a member + PUBLIC_PORTFOLIO_PAGES=1) | Public portfolio page returned the stored `published` values as stored; the row is the person's own (RLS), so a link field set to `javascript:`/`data:` or text with markup could reach a public page on the panel's origin. | visibility.ts publicView | fixed c57b175: link fields https only, text without markup, lists of strings. visibility-public.test.ts. tested-isolated |
| S9 | Info | Supabase default grants give `anon` table privileges (incl. TRUNCATE) on the older tables; RLS has no anon policy so PostgREST reads nothing, and PostgREST exposes no TRUNCATE. | role_table_grants | reported, no change |

Reviewed and holding (no finding): RLS on every table and every new table (work_availability columns on profile,
resolve_passes/standing answers, employer_addresses, employer_places (members read, owner adds), resume_usage,
panel_summary, recruiter_visibility, recruiter_intro_auth, company_candidates.discovery (employer data, shared catalogue
by design)); `app_uid()` honours x-act-as only for the owner; every SECURITY DEFINER has a safe search_path (the release
D/E/mail2 ones empty), none open to anon; mail_reconcile / mail_refile / save_panel_summary / text_stamps scoped to
app_uid + is_active_member (owner-only for save_panel_summary); set_fit_ranks is INVOKER under the jobs policy. Every
/api/public route except the Google callback and access request requires ENGINE_API_KEY (hash + timingSafeEqual); every
server function has `requireSupabaseAuth` except getPublicPortfolio (intentional: random 16-32 char slug, env switch,
publicView filter). sealed.ts AES-256-GCM, random 96-bit IV, column bound as AAD; descache/monitor caches sealed with a
secret, file names are digests; no workflow runs on pull_request; artifacts: sealed bins, counts, public catalogue;
session.mjs hands children the access token only (refresh token stays in forusers) and deletes it from the child env.
Prompt injection: posting/page/answer/prose/agent paths fenced with unit tests (17 unit checks + untrusted/reply-fence/
urgent vitests); mail status moves by fixed rules only.

## Tests added
- `loadtest/sec-isolation.test.sql` (+ loadtest.yml step): every policy on a person's table names the caller or the owner;
  a row of member A's in 31 person tables unreachable by member B (also with x-act-as naming A), a pending person,
  anonymous; owner acting for A reaches it; save_panel_summary / text_stamps / set_fit_ranks hold. Negative-checked by hand.
- unit.mjs "premium limit (fc-sec)"; vitest google-state, google-callback (passed-on consent), gmail-headers, discover-token.

## Workstream 26: new-user readiness (isolated stack only)

Stack: local Postgres (cmp_tpl2 + every migration of fc/sec), PostgREST, fullgate/gateway (sign-in), portal.mjs (controlled
employers on loopback), gmailstub.mjs (mail + Google stand-in), modelstub (scripted, not a model), the panel (vite dev of
fc/sec) driven by Playwright. Five fictional candidates (candidates.mjs: Central NJ operations, Northern NJ banking,
Southern NJ healthcare administration, Pennsylvania software (remote only, needs sponsorship later), Florida customer
service), PDF and DOCX resumes, example.test addresses, 555-01xx phones. Gate: 0 requests refused as non-test
(refusedNonTest 0); fence check (real browser) ok; every employer record on loopback; every reply to an example.test
address at the stand-in.

| Run | Result |
|-----|--------|
| mock2.mjs (panel UI: request access -> owner approves in /admin -> sign in -> upload -> titles from resume -> (stand-in) Gmail -> preferences -> confirm -> START -> discovery -> ranking -> assessment -> removal via /admin) | run 3 on f11cd71's tree: 85/85 steps ok, 20 marked MANUAL. Runs 1-2 failed only on harness staleness (fixed 6a0f79e, f11cd71: fit-order migration path; the START rule; discovery's own queued postings in the claim order). Removal: 44 user_id tables -> 0 rows, files 0, login 0, others and owner unchanged, 5/5. |
| mock.mjs (engine: START -> one engine round of forusers apply.mjs -> employer correspondence (interview, rejection, assessment, offer, code) -> mail pipeline -> assessment lane -> STOP -> another round) | run 1 (no standing authorization): 0 of 10 ordinary applications sent: every one "Filled 5 fields ... Stopped before clicking: consent" (release D, formintel termsAuthorized). run 2 (each candidate authorizes the privacy notice once): 10/10 ordinary sent and matched on the employer's own record, 0 duplicates, 0 to the wrong person, 0 human-check or broken pages sent; mail: receipts, interviews, offer, assessment filed; STOP: 3 candidates still present (2 removed by the mail test's removal step), a fresh queued posting each left unopened and unsent by a whole round. exit 0. |

Interventions a new person would need from somebody (unexpected; each a defect):

| # | Intervention | Count (5 people) | Owner / item |
|---|--------------|------------------|--------------|
| R1 | Home city/state (or remote only) written for START and for discovery: the setup steps never ask it; START is refused without it (Florida, who added none, stays stopped) | 5 (+1 harness step for discovery) | Lovable: ask it in Employment preferences (prompt below) |
| R2 | The two U.S. work questions are START preconditions but the panel has no buttons for them (written with confirmWorkAuthorization's own calls) | 5 | Lovable (prompt below) |
| R3 | Standing authorization for the employer's candidate privacy notice: without it every application whose form has that box is held (0/10 sent); nothing in the setup asks it | 5 (1 each; resolveall releases the held postings once given) | Lovable + INT: ask privacy_notice / site_terms / accuracy_attestation once in "Confirm your information" (getStanding/setStanding exist) |
| R4 | A clear rejection left unplaced (inbox only; the application stays "applied") where two applications at what the matcher reads as one employer share the title (fixture employers differ only by a number; one was an unconfirmed human-check press) | 4 | MAIL (mailstatus.ts placeDecisive): consider placing on the one application that was sent and confirmed when the other was never confirmed; by design today (never a guess) |
| — | Expected, not defects: Gmail consent (SIMULATED here), human-check postings (5, handed to the person, never sent), broken page (5, no_form) | 15 | — |

Unexpected interventions: 19 for 5 people (3.8 each), all in setup (R1-R3) except R4.

Not exercised here (said plainly): free tailoring (the seeded candidates have tailoring off and no model key: the general
resume went, 4 a round); answers came from the record without a model ("question settled by the record, no model": 3);
profile intelligence as candidate knowledge (4 verified, 3 derived, 3 unknown per person). Engine round: outbound 0
requests off the posting's sites, 0 database sign-ins in the children (session.mjs handoff), 3 default facts held for the
person's confirmation as designed.

### Lovable prompts (UI is Lovable's; not changed here)
1. "In the setup's Employment preferences step, ask 'Where do you live?' (city and state, saved as Settings' home city saves it) with a 'Remote only' choice (search_config.remote_only = true). START already requires one of them; show it there so nobody reaches START without it."
2. "In 'Confirm your information', show the two U.S. questions START requires ('Are you currently authorized to work in the United States?' and 'Will you now or in the future require employer sponsorship…?') as Yes/No buttons that call confirmWorkAuthorization; never pre-select an answer."
3. "In 'Confirm your information', list the three one-time authorizations from getStanding (privacy_notice, site_terms, accuracy_attestation) with their exact labels as Yes/No, saved with setStanding; nothing pre-selected; say that without them applications whose form has such a box wait for the person."

## Certification (fc/sec)
- Local: `node unit.mjs` 1062/1062; `npx tsc --noEmit -p .` 0; engine eslint 0; vitest touched (google-state,
  google-callback, gmail-headers, discover-token, visibility-public, visibility, enginekey, sealed, scope, sync-scripts and
  every gmail.server/testfence test file) all pass; sec-isolation.test.sql ok locally and negative-checked.
- GitHub: checks 46590109151 success (6a0f79e), 46592325963 success (f11cd71); loadtest 46590112423 success (6a0f79e,
  sec-isolation step 22 ok lines), 46594033271 success (6568efd); e2e with_migrations=true 46592322363 success (f11cd71).
- security-review skill could not diff this worktree (it reads origin/HEAD in the session's directory); the diff was
  reviewed by hand.
