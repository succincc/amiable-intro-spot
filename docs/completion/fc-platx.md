# Platform expansion and employer-history enrichment (fc/platx) — completion tracker

Branch `fc/platx` from fc/int 619b09d, with `origin/fc/plat` (agent P: ADP
pacing, Paylocity's own-address block) merged in, then fc/int d469595 merged
again. Status words: implemented / tested (synthetic) / rehearsed in
production / research / not done. Production evidence is public Actions logs,
counts only, employers as employer-xxxxx, no street address anywhere.

Runs (all dispatched on fc/platx, read-only or `submit=false`; the last production one started 01:42 UTC, before the coordinator's production hold of ~02:10 UTC; since then only isolated runs: a throwaway Postgres and mock employers, nothing that signs in to production):

| Run | Workflow | What |
|---|---|---|
| 46548678006 | icims.yml (`apply=false`, no iCIMS host) | platxprobe part 1: systems counted from the catalogue; ADP myjobs requests by shape; iCIMS in a browser |
| 46549485028 | icims.yml | platxprobe part 2: ADP myjobs list asked again for its next page; iCIMS by plain request; Dayforce/Avature/Cornerstone by shape |
| 46551702681 | icims.yml | platxprobe part 3: an ADP myjobs posting's page by its reqId; Dayforce's page data |
| 46552272806 | icims.yml | adpmyjobs.mjs in production, report only (and platxprobe part 3 again) |
| 46551627621 | apply.yml `ats=paylocity max_jobs=3 submit=false quick=true` | Paylocity rehearsal 1 (enrichment on; showed production's work-history ids) |
| 46553066423 | apply.yml, same inputs | Paylocity rehearsal 2, with production's work-history ids recognised |
| 46554966494, 46555431299 | icims.yml `probe=ukg` | ukgprobe: UKG's candidate sign-in, sign-up and reset pages by shape (no form sent) |
| 46565445033 | loadtest.yml (isolated) | 25e0060: **success** |
| 46565442140 | e2e.yml `with_migrations=true` (isolated; every migration since the baseline applied first, both employer migrations among them) | 25e0060: **success** (03:01–03:21 UTC): every migration from 20261128060000 on, both employer migrations among them, applied on the production structure (rebuild from the baseline) before the round; 2, 5, 10, 20 and 30 people at once, every ordinary posting sent once (0 twice, 0 with another person's details, 0 without a resume); two rounds at once; board routes; a whole round with no extension; the assessment lane |

## Hiring systems in the catalogue (production, 1 Dec 00:52 UTC)

978 employers carry a resolver note "runs on X" (company_candidates.note;
platxprobe, run 46548678006, counts only): successfactors 157, icims 142,
adp 131, oracle 129, ukg 77, paylocity 37, eightfold 31, taleo 31, dayforce 30,
applitrack 20, paycom 19, avature 14, cornerstone 14, radancy 12, jobvite 12,
bamboohr 11, jibe 11, brassring 11, jazzhr 11, neogov 9, phenom 7, isolved 7,
paradox 6, teamtailor 6, pinpoint 5, rippling 5, usajobs 4, paycor 3,
applicantpro 3, recruitee 3, breezy 3, and 13 systems at 1–2 each. ADP myjobs
addresses in notes: 25.

## Per system: four stages, kept apart

Recognition is never counted as an application adapter. "Production" means a
public run on real sites; "synthetic" means selftest/unit only.

| System | Employers | 1 Recognition | 2 Vacancy extraction | 3 Application compatibility | 4 Submission success |
|---|---|---|---|---|---|
| Paylocity | 37 | yes (production) | yes: boards.mjs, 23 of 23 boards, 290 postings (production, P) | visitor form without account (production probe, P); home address block fixed (production rehearsal 46543365658, P); previous employers' address blocks: typed only from confirmed/resolved data (synthetic, 5 selftests); rehearsals 46551627621 and 46553066423: see below | none in production (0 sent; rehearsals never press Submit); synthetic: 4 forms sent |
| ADP Workforce Now | ~106 of 131 | yes | yes: adp.mjs, 83 read / 0 refused (production, P) | ends at ADP's sign-in or an emailed code that never arrives (production, P): the person's | 0 |
| ADP myjobs | 25 | yes | **new: adpmyjobs.mjs** — the page's own list request (`job-requisitions/apply-custom-filters`, no cookie) asked again by `$skip`: next page answered (production research, 46549485028); a posting's page by its reqId draws the posting (46551702681); reader in production (46552272806, report only): 25 employers, 22 sites, lists seen on 18 (4 pages made no list request), 117 further pages asked, **1,256 postings read**, 89 wanted by title, 59 fresh, 36 fresh and in reach; 0 saved | a posting's page shows "Sign in" and "Apply"; the site has one-time-code sign-in on (`isOtpLoginEnabled`). Apply not pressed: application path not verified; treated as the person's (ADP sign-in) | 0; after decision 4: queued by default when shipped, each with its route (see decisions below); none queued yet (hold) |
| UKG | 77 | yes | yes: ukg.mjs, 54 boards read (production, P) | a signed-in board only (production, P). Account flow researched (Auth0 sign-in shared by every board, bot detection configured), rebuilt and certified synthetically behind `UKG_ACCOUNTS`, which stays off: see the UKG section | 0 in production; synthetic: 2 applications sent after sign-up/sign-in (written as their own endings) |
| iCIMS | 142 | yes | portal search pages: **not readable from a runner** — 3 of 3 in a browser and 6 of 6 plain requests (sitemap, search, intro) answered 405 "confirm you are human" (production research, 46548678006/46549485028). Postings still arrive from employers' own JobPosting pages (44 found, COVERAGE.md) | existing `icimsDoor` email step (synthetic 1 sent; production 6 tried, 0 sent); no guest apply reachable without passing the human check: not built | 0 in production |
| Dayforce | 30 | yes | research: the site is a Next.js page (550 KB) with page data; no JobPosting, no list found in it by shape (46551702681). Not built | not looked at | 0 |
| Paycom | 19 | yes | no "way in" address in the notes to probe. Not built | not looked at | 0 |
| Avature / Cornerstone | 14 / 14 | yes | Avature: careers page with 45 posting links by plain request (research); Cornerstone: script-drawn shell. Not built | not looked at | 0 |
| SuccessFactors / Oracle / Eightfold | 157 / 129 / 31 | yes | yes (existing readers) | existing (tier 3) | production numbers in COVERAGE.md; no change here |

## Employer-history enrichment (Part 5)

| # | Item | Status | Evidence |
|---|---|---|---|
| 1 | The person's work history, as they gave it (settings roles with location, resume roles), nothing added | implemented, tested (synthetic) | `employerhistory.mjs rolesFrom`; unit |
| 2 | The employer's published addresses: the employer's own site (home/contact/contact-us/locations/about, robots.txt kept to), schema.org JSON-LD Organization/LocalBusiness/Place → PostalAddress, full US street addresses only (PO box, foreign, non-street lines, broken JSON dropped); site from the catalogue, never a hiring system's host | implemented, tested (synthetic) | `addressesFromHtml`, `findPublished`, apply.mjs `employerSite`/`employerPage`; unit |
| 2b | Overture places (CDLA-Permissive) read at runtime on the runner as a second source | not done | owner decision below |
| 3 | Exact branch only when the person's own town settles it (one published location in that town) → `resolved` | implemented, tested (synthetic) | `resolveBranch`; unit; selftest "exact branch … is typed" PASS |
| 4 | Otherwise asked once, the candidate locations offered (review item like listReview's) | implemented, tested (synthetic) | `rowFor`/`reviewItem`; selftest "ambiguous branch … never typed … waits with the reason" PASS; server functions + vitest |
| 5 | Saved privately per person (RLS own rows, active members, cascades from auth.users) and reused | implemented (migration written, not applied) | `supabase/migrations/20261203110000_employer_addresses.sql` |
| 5a | Feature detection: table missing → every previous-employer address stays the person's | implemented, tested (synthetic) | selftest "address table not there yet" PASS; rehearsals 46551627621, 46553066423 (logged "the private address table is not there yet") |
| 5b | Paylocity work-history address blocks filled only from confirmed/resolved rows; never the home address; never a guess; Country left as drawn; State chosen only by its exact line | implemented, tested (synthetic), rehearsed in production (see below) | paylocity.mjs `historyBlockOf`/`addressKind`/`fillBox`, apply.mjs hook; selftests 5 of 5 PASS |
| 5c | Workday, Oracle, SuccessFactors, iCIMS work-history address fields | not done: no production form of theirs seen asking it; `addressFor` is the shared lookup a hook there would call | — |
| 6 | Stop note names the reason ("A previous employer's street address is the person's to confirm (employer-xxxxx: …)") | implemented, tested (synthetic) | selftest asked/guess cases check the note |
| 7 | Review UI server functions `getEmployerAddresses`, `answerEmployerAddress` | implemented, tested (vitest 7/7) | `src/lib/employer-addresses.functions.ts`, `employeraddresses.server.ts`, `.test.ts` |

What may be typed: a row the person confirmed (an offered location chosen, or
their own address typed and checked for shape) or a row resolved from their
own town. Never an asked or declined row, never an employer their history
does not name, never the home address, never a town other than theirs; with
two confirmed branches of one employer, only the one the form's own block
names.

### Rehearsal (production, `submit=false`)

**Rehearsal 1 — 46551627621 (043a996's parent, 01:13–01:21 UTC).** 3 Paylocity
postings tried, 0 sent (rehearsal: Submit never pressed), 3 needs_help/incomplete
(employer-9c1da, employer-d7233 and one more). Each stopped on exactly 2 kinds of
required item left: the work-history entries' **Address Line 1** and **State**
(P's run 46543365658 stopped on 6 work-history address items; the home block now
fills: Address Line 1 typed and kept, State already chosen, Country left as
drawn). Filled 29, 55 and 58 fields.

What it showed (ids with digits as #, logged by this branch): production's
work-history address boxes are `public-candidate-work-history-address-#-{country,
address-#, city, county, us-state, zip}`, plus education address blocks; the
home block's city/zip/line 2 are `public-site-address-*`. None of them sat beside
an employer box my first reader recognised, so **the general filler handled them
and tried to type the person's home street (an 18-letter answer) and home state
(10 letters) into previous employers' blocks**; both were refused by the widgets,
and its City/Zip boxes may have taken the home city/zip. Nothing was sent, but
that is the guess the owner forbids. Fixed in 043a996: every
`public-candidate-work-history-address-<n>-*` box is a previous employer's block
(the employer read from the same entry's employer box), filled only from a
confirmed or resolved address; education/reference address boxes are never
given the home address; the selftest fixture now uses production's ids.
The private table is not applied in production, so the rehearsal logged
"the private address table is not there yet" and enrichment did not run.

**Rehearsal 2 — 46553066423 (043a996, 01:24–01:28 UTC).** verdict: "0 sent of 2
tried (a rehearsal: nothing is ever sent)", both needs_help/incomplete
(employer-9c1da, two postings). Every work-history entry was recognised by
production's ids, with its employer read from the same entry
(`workHistory.companyName.#`; the entry's other boxes: position,
responsibilities, start/end date, reason for leaving, currently working here).
The private table is not applied, so the engine fell back as designed:
**39 previous-employer address boxes left for the person, 0 typed, 0 attempts
to type the home address** (rehearsal 1 had them), Country left as the page drew
it, education address boxes left as they were. Stop note, as the person and
the review read it: "A previous employer's street address is the person's to
confirm (employer-3e364: no confirmed address on file yet; employer-f96cf: no
confirmed address on file yet). Filled 9 fields, but 12 required items are
still empty …" (the other: 8 filled, 10 empty). The required items left are
exactly the work-history entries' Address Line 1, City, State and Zip.

Filled from confirmed data in production: nothing yet (no confirmed address
exists until the migration is applied and the person answers). Synthetic:
the confirmed and the exactly-resolved address are typed into production's
id shape and the application is sent once (selftests).

What waits for the person: each previous employer's street address (their
history holds 4 roles; the form asked 3 entries), one confirmation each, after
which every Paylocity application reuses it. The County box (seen on 2 of the
entries) is named as an address box in 76c2239, after this rehearsal; here it
was already left empty for the person.

## UKG accounts (owner decision 5: investigate; enable only after certification)

Status: **researched in production (read-only); built and certified
synthetically; OFF** (`UKG_ACCOUNTS` unset everywhere; no real account made).

What the boards show a visitor (ukgprobe.mjs, icims.yml `probe=ukg`, runs
46554966494 and 46555431299; 93 UKG postings on file across 63 boards; 3 boards
looked at; links followed, every non-GET request aborted in the browser,
nothing typed):

- The posting offers only "Sign In" (and a third party's "Apply With
  LinkedIn"); a Cloudflare Turnstile mark is on the posting page itself.
- "Sign In" leads off the board to **one shared sign-in host for all three
  boards**: an Auth0 Universal Login tenant (`/u/login`, its public
  OpenID configuration on the same host). Sign-in: email + password,
  "Sign in", "Sign up", "Create or reset your password", "Continue with
  Google". Sign-up: email + password, "Continue", "Continue with Google".
  Reset: email, "Continue".
- **Every one of the three pages (sign-in, sign-up, reset) carries the
  identity service's human-check machinery**: marks of reCAPTCHA, hCaptcha,
  Arkose Labs, Cloudflare Turnstile, Friendly Captcha and Auth0's own
  captcha (auth0-v2). Where they come from (46555431299): **only the
  page's own inline code** (one inline script naming every provider); on
  first view no challenge is drawn (0 captcha frames or widgets, 0 challenge
  boxes, 0 captcha scripts loaded by address). That is Auth0 bot detection
  configured on the tenant: risk-based, so a challenge can be drawn after
  Continue on any attempt. Whether it fires on a submitted sign-up cannot be
  known without submitting one, which is the owner's to approve.
- No password rule and no "verify your email" wording on the first screen;
  the earlier production logs (27 Nov, now expired) and the code's own
  comments show a registration step on the board after sign-up
  (`/AuthCode/Register`: first name, last name, terms).

Is account creation a supported candidate flow? Yes in kind: UKG's own
documentation identifies candidate job-board accounts by email address
("Candidate Email Addresses in Recruiting and in UKG Pro", library.ukg.com;
UKG's developer reference requires a unique email per candidate), and the
board's sign-up is email + password on UKG's identity tenant. The candidate
help pages themselves could not be read from here (library.ukg.com is not
reachable from this sandbox).

Why the accounts made earlier did not persist (two boards, eight tries,
27 Nov): the logs are gone (Actions keeps 53 apply runs, oldest 30 Nov), so
this is inferred, not proven. The sign-up is on a tenant with bot detection
configured; the old flow logged "human checks loaded on its sign-up" and
went on regardless, did not handle an emailed **code** (it waited only for a
link), and read success from the board's next page. A sign-up silently
refused by risk-based bot detection, or left at an unentered code, leaves
exactly what was seen: no account, no mail, the sign-in refused. The one
identity host shared by every UKG board also means the second board's
sign-up meets "the user already exists" for the same email, which the flow
then treats as a recovery case.

Built (all behind `UKG_ACCOUNTS=1`, which stays off; `ukgflow.mjs`, apply.mjs
`ukgAccount`):

| Rule | Status |
|---|---|
| `UKG_ACCOUNTS=1` is the only switch: a hand-started `ats=ukg` lane no longer turns account-making on by itself (it did: `ATS_ONLY === "ukg"`) | implemented, tested (unit) |
| Never in a rehearsal (`submit=false`), never without the person's `create_accounts` | implemented, tested (unit) |
| A human check on the sign-in, sign-up, code or registration screen stops the flow before anything is typed (help_reason `captcha`): a captcha frame, widget, challenge box or captcha script loaded by address, or the screen's own words; the provider names inside the identity page's inline code alone do not stop it (on the real pages they are always there) | implemented, tested (synthetic) |
| A locked/blocked account stops: no reset, no new sign-up, no retry | implemented, tested (synthetic) |
| An emailed code read only from the person's own connected mailbox (existing verify-code path, `since` the sign-up), typed once; a refused or missing code stops | implemented, tested (synthetic) |
| Never a third party's or single-sign-on button (Google/LinkedIn/Microsoft/Apple/SSO), even when it reads "Continue …" | implemented, tested (synthetic, unit) |
| A password generated for each board alone (20 characters, never the person's own), saved sealed in `site_accounts` before it is sent | existing, tested (synthetic: the board got a 16+ character password that is not the person's, saved active) |

Selftests (`SELFTEST_ONLY="ukg account"`; `slow`, run by name):
6 of 6 PASS — sign-up with the emailed code and the board's
registration, then the application sent once; sign-in with the saved account,
sent once; a wrong code (typed once, stops); a locked account (no reset, no
new sign-up, stops); a human check on the sign-in (nothing typed, `captcha`);
switched off (nothing typed, no account). They are written as their own endings (`expect`), so
UKG stays "2 working reader" in COVERAGE.md: the path is not proven in
production.

Security review of the flow:

- Credentials: per-board generated passwords (`generatePassword`, 20
  characters), registered as secrets so no log prints them, sealed at rest
  where SEAL_KEY is set (`sealed.mjs`, existing) in `site_accounts` (own rows, RLS); the person's own
  ApplyNow password is never used for UKG (unlike `portalPassword`, which
  the owner allowed for other portals).
- The emailed code is read through the panel's verify-code endpoint with the
  engine key, from the person's own connected mailbox only, filtered by the
  sign-in host and the time the sign-up was sent, never printed, used once
  (`USED_CODES`).
- Human checks: none is ever solved, clicked or waited out; any mark on the
  screen stops the flow. No stealth, no proxy, no solving service.
- Shared identity: one UKG identity host serves every board, so one account
  per person per email is what UKG holds; the board key in `site_accounts`
  is that host. A leaked UKG password exposes that UKG identity only.
- Account recovery stays behind the person's own switch (`account_recovery`)
  and `UKG_RESET=1`, at most once a week a board (unchanged).
- Abuse limits: one attempt per posting per run (`UKG_SIGNED`), postings at
  UKG one at a time; a stop is recorded and the employer rests (existing).
- Residual risk: Auth0 bot detection is risk-based, so a challenge can appear
  on any attempt; when it does, the posting is the person's. Terms of use of
  each employer's board are the employer's and UKG's; automated account
  creation on them has not been reviewed by counsel.

What production certification would need (owner to approve first; not done):

1. The owner's go-ahead to create **one** real account for the owner (not a
   member) on **one** UKG board, with `UKG_ACCOUNTS=1` set for that single
   hand-started run, `submit=false`, `max_jobs=1`. Creating the account is a
   real-world action on a real employer's site even in a rehearsal; this
   branch never does it.
2. Watch, in that run's log: whether a human check is drawn at sign-up (then
   UKG accounts stay the person's, permanently); whether the emailed code
   arrives in the connected mailbox and is accepted; whether the board's
   registration completes and the posting then offers Apply; whether a
   second board signs in with the same account.
3. Only if all of that holds: the coordinator asks the owner before
   `UKG_ACCOUNTS` is turned on for anyone.

## The owner's decisions after the first hand-back (02:33 UTC), built under the production hold

Nothing below has touched production: the hold (522 from the database since
02:02 UTC) is in force; everything is code and synthetic certification.

| # | Decision | Status | Evidence |
|---|---|---|---|
| 1 | Migration and Lovable UI approved | `20261203110000_employer_addresses.sql` is now **byte-identical to the file already integrated on fc/int2** (`git diff origin/fc/int2` empty for it); the shared cache (decision 3) moved to its own migration **`20261203110500_employer_places.sql`**, so one version number never carries two contents. `src/lib/employeraddresses.server.ts` names 20261203110000 (unchanged). Lovable prompt: intro and "resolved" note for decision 2; Overture attribution line for decision 3 | both applied twice to scratch Postgres 16 (on the loadtest shim and stand-in schema); e2e with every migration on fc/platx (below) |
| 2 | Resolve automatically wherever the person's verified role information establishes the workplace; ask only when ambiguous | implemented, tested (synthetic): resolved from (1) an address the person gave for the role, (2) a branch their role text names (the location's own schema.org name, or its street), (3) the only verified location in the role's town, (4) a single-location employer. Tightened in 25e0060 so none of these can guess: the town alone never "names" a branch (two in the town: asked); a name inside another location's longer name is not settled unless the person's words carry the longer one; a branch named in another state than the person's is not resolved; "single-location" only where the employer's own site and Overture agree on the one address, neither knows another, and the person gave the role's state (Overture is searched in the role's state; a site's single JSON-LD address is often the head office: asked). Asked for two branches with nothing naming one, a single location in another town, nothing published. Never the home address, never an employer missing from the history | unit (decision 2 checks, 3 new) |
| 3 | Overture as a secondary source, cross-referenced, cached permanently | implemented, tested (synthetic): `employerplaces.py` reads Overture places at runtime on the runner (DuckDB httpfs, latest release, CDLA-Permissive-2.0 checked against Overture's attribution page as natcold.py does; attribution stored with every Overture-sourced row); `crossReference`: both agree → verified; employer's site alone → verified only when complete (street, town, state, ZIP) and read now; Overture alone → offered, never resolved; a conflict in the role's town → the site wins only complete and current, else asked. Cached permanently in **`employer_places`** (own migration 20261203110500: employer facts, no person's id; active members read; **only the engine's own login adds** (`is_app_owner()`: the owner's, which every runner signs in with, whoever's round it is), so no member's panel session can plant an address in another person's application; nobody but the service changes or removes; Overture rows must carry licence and attribution; Overture alone can never be `verified`). `employerprep.mjs` runs before the "other"/Paylocity lane (apply.yml step, 8 minutes at most, continue-on-error, nothing until the migration exists); in a round, the cache is read first, then the employer's own site | unit (cross-reference, prep helpers); the reader against a local GeoParquet stand-in (OVERTURE_SRC): the employer's two places found, a look-alike name, a PO box and an out-of-state place left out; both migrations applied twice on scratch Postgres 16 (owner's login adds, a member's and a stranger's adds refused, update/delete refused for everyone, an Overture row without attribution or an Overture-only `verified` row refused, a non-member reads 0, anon refused) |
| 4 | Queue eligible ADP myjobs postings with their route; keep researching | implemented, tested (unit): `ADP_MYJOBS_SAVE` on unless "0" (takes effect when it ships, with APPLY=true); each posting's route (`myjobsRoute`): an application off ADP on a hiring system the engine applies on, read from the apply address's **own host** (25e0060: a system's name in a query or a look-alike host is not; iCIMS is not actionable, its portals answer a runner with a human check) → queued as actionable; ADP's own Apply (the person's ADP sign-in, emailed code) or no online application → straight to the person's apply-yourself list (needs_help / apply_yourself, boardroute.mjs's hand-off) with the reason. Research prepared, not run (hold): platxprobe part 4 (`icims.yml probe=platx4`) opens one posting's ADP Apply with every non-GET request refused, records what it asks (a sign-in, a code, a guest form). From public sources (search results): ADP's own authorised route for applications is its Marketplace partner API, "Job Applications V2 API Guide for ADP Recruiting Management" (the developer portal PDF is protected; a partner app each employer must consent to), which itself says a candidate "may be asked to log on to the Client's Career Site and complete the application process"; ADP's Recruiting Management fact sheet names social sign-on for candidates (never pressed here). No public, self-service guest-apply route was found: the ADP sign-in stays the person's | unit |
| 5 | iCIMS: official feeds and authorised routes, research only | From iCIMS's own developer documentation (search results; the pages themselves are outside this sandbox's network): (1) **Standard XML Feed for Job Boards**: iCIMS compiles its customers' jobs into one standard XML feed, delivered to **approved job boards** three times a day by its Job Feed Service; vendors must authenticate with OAuth 2.0; each customer can have it switched off per board or per career site. (2) **Job Portal API**: "exposes all posted job details" for a specific iCIMS client, "available for vendors" (Profiles API for a job's detail); access is through iCIMS's partner program with per-customer credentials, no self-service key (a secondary source says so; iCIMS's own partner-application page not readable here). (3) No self-service public jobs API or RSS for portals found. Portal pages and sitemap.xml answer a runner with a human check (our probes: 405). Authorised routes, in order: (a) employers' own career pages carrying JobPosting JSON-LD that link to iCIMS postings (already read by jobposting.mjs; 44 found); (b) iCIMS's own "Career Sites" front end (formerly Jibe), whose public list sysread.mjs already reads (catalogue: 11 employers "runs on jibe"); (c) the partner feed or Job Portal API, which need the owner to apply to iCIMS as a partner, each employer able to opt out (a business step: owner decision 7 below); (d) nothing that passes the portal's human check. Applying: no authorised automated application route was found; an iCIMS posting stays the person's where the portal shows a human check. Job boards (Indeed, LinkedIn and the like) are never automated | research (documentation and public sources) |
| 6 | One controlled UKG account test, prepared, not run | implemented, tested (synthetic); the exact run below | selftest "the owner's controlled test" |

**The controlled UKG test, exactly** (run only after "production hold
lifted" and when the coordinator says the release order has reached it):

- Dispatch `ukg.yml` on the shipping branch with `account_test=true` (its
  other inputs left as they are). Not apply.yml: its ten inputs are GitHub's
  limit for a dispatch.
- The step runs `apply.mjs` for the owner alone (no forusers, so no member
  is ever run; `ukgflow.mjs` also refuses any round with `AP_ACT_AS`), with
  `ATS_ONLY=ukg`, `MAX_JOBS=1`, `DRY_RUN=true`, `UKG_ACCOUNTS=1`,
  `UKG_ACCOUNT_TEST=1`, the owner's `APP_URL`/`ENGINE_API_KEY` (mailbox) and
  `SEAL_KEY`.
- On the one UKG posting it reaches: Sign In → (a human check: stop) → Sign
  up with the owner's email and a 20-character password generated for UKG
  alone (never the owner's own), saved sealed before it is sent → the code
  UKG emails, read from the owner's own connected mailbox, typed once (a
  refused or missing code: stop) → the board's registration (first and last
  name, terms) → a **fresh browser** signs in again with the saved account
  only (no reset, no new sign-up) → the stored password read back raw and
  checked sealed. One account a run at most. No application is filled or
  sent; the posting goes back as a rehearsal's does.
- It prints one line: `ukg account test: {"account_created", "stopped",
  "emailed_code_read", "signed_in_again_on_a_second_visit",
  "password_sealed_in_site_accounts", "human_check_met", "submitted": false}`
  (booleans and a reason only).
- Prerequisite to check first: `SEAL_KEY` set in the repository's secrets;
  without it the password is stored unsealed and the record says so.

## Migration

`supabase/migrations/20261203110000_employer_addresses.sql` (identical to
fc/int2's) and `supabase/migrations/20261203110500_employer_places.sql` (the
shared cache, decision 3; see the decisions table). employer_addresses: one table,
additive and idempotent (`create table if not exists`, policies dropped and
re-created), `set lock_timeout`. `user_id` defaults to `public.app_uid()` and
references `auth.users` on delete cascade (the member purge removes the login,
so the rows go with it). RLS: select/insert/update/delete own rows only and
`public.is_active_member()`. Revoked from public and anon; granted to
authenticated and service_role. No functions, no EXECUTE, no temp tables.
Checks: state codes, ZIP shape, a typed row (`resolved`/`confirmed`) must have
street, city and state; `options` an array; unique (user, employer, town).

## Lovable prompt (review/confirmation UI)

Paste into Lovable as one message:

```text
Add an "Employer addresses" card to the Questions page (src/routes/_authenticated/review.tsx), below the existing <ReviewCard mode="questions" />. Put the card in a new component, src/components/mission-control/employer-addresses-card.tsx. Do not change any file in src/lib.

Data (server functions that already exist; import them, do not rewrite them):
- import { getEmployerAddresses, answerEmployerAddress } from "@/lib/employer-addresses.functions";
- getEmployerAddresses() returns { available: boolean, waiting: number, items: Array<{ id: string, employer: string, role_title: string | null, role_city: string | null, role_state: string | null, status: "asked" | "resolved" | "confirmed" | "declined", reason: string | null, options: Array<{ id: string, street: string, city: string, state: string, zip: string, source: string }>, current: { street: string, street2: string | null, city: string, state: string, zip: string | null, source: string | null } | null }> }.
- answerEmployerAddress({ data: { id, choose: optionId } }) or ({ data: { id, own: { street, street2, city, state, zip } } }) or ({ data: { id, decline: true } }) returns { ok: boolean, error?: string }.
Load with TanStack Query (queryKey ["employer-addresses"]); after a successful answer, invalidate that key. Show the returned error text inline under the item when ok is false.

What the card shows:
- Title "Employer addresses". One line under it: "Some applications ask for each previous employer's street address. ApplyNow types only an address you confirm here, or one your own work history establishes: an address you gave for the role, a branch you named, the employer's only location in your town, or the employer's only location. Nothing is guessed."
- If available is false: show "This turns on once the owner enables employer addresses." and nothing else.
- If items is empty: "Nothing to confirm yet. Employers from your work history appear here when an application asks for their address."
- If waiting > 0, a small badge "N waiting" next to the title.
- One row per item, waiting ("asked") ones first, as the server already orders them. Row header: employer name, then role_title and "role_city, role_state" in muted text when present.
  - status "asked": show reason in muted text. Show options as a radio list, each line "street, city, state zip" with a small muted tag "from the employer's website" when source is "employer_site" or "public map record" when source is "business_record". When any option shown has source "business_record", put one muted line under the options: "Map records: © Overture Maps Foundation, CDLA-Permissive-2.0 (overturemaps.org)." Below the options, an "Enter it myself" choice that reveals five inputs: Street (required), Suite/unit (optional), City (required), State (2-letter select of US states, required), ZIP (required, 5 digits). Buttons: "Confirm" (disabled until a choice is made or the own-address fields are filled) and a quiet text button "Don't give an address" (sends decline). If there are no options, show only the own-address inputs and the two buttons.
  - status "resolved": show the current address with the muted note "Established from your work history and the employer's published addresses." and two buttons: "Looks right" (sends own with the same values, so it becomes confirmed) and "Change" (reveals the own-address inputs prefilled).
  - status "confirmed": show the current address with a check icon and "Confirmed"; a "Change" text button reveals the prefilled own-address inputs.
  - status "declined": muted "You chose not to give one; applications that require it wait for you." with a "Give an address" text button revealing the inputs and options.
- Never prefill a street from anything except the item's own options or current address. Never auto-select an option.
- Accessible: radio group with a legend naming the employer, labels on every input, buttons with clear text, works on a phone (stack inputs vertically under 640px). Use the existing card, button, input, radio-group and badge components from src/components/ui, matching the look of ReviewCard.
```

## Checkpoint, 1 Dec 03:50 UTC (owner's hard checkpoint; production hold on)

Live in production: **none** of decisions 1–6 (nothing dispatched against
production since 01:42 UTC). Per item:

| # | Item | Implemented | Certified (isolated) | Unfinished / next |
|---|---|---|---|---|
| 1 | Migration + Lovable UI | `20261203110000_employer_addresses.sql` (identical to fc/int2's), `20261203110500_employer_places.sql`; server functions; Lovable prompt (above) | scratch Postgres 16: both applied twice, RLS (own rows; cache: members read, only the engine's login adds, nobody changes/removes, Overture attribution and "Overture alone never verified" enforced); vitest 7/7; schemacheck 0 errors; e2e with every migration (46565442140) | coordinator applies both after the hold, in order; Lovable prompt pasted; types.ts regenerated |
| 2 | Resolve without needless confirmation | `resolveBranch`/`branchNamed`/`resolveVerified` (given address, named branch, only verified location in the role's town, single-location by two agreeing sources in the person's state); asked otherwise | unit (decision 2 checks); Paylocity selftests 9/9 (confirmed typed, exact branch typed, ambiguous never typed, never a guess, table missing) | production rehearsal with the migrations applied (needs a slot). Branch names are read from settings roles (location, title, details) and the resume's latest role by name, not from the resume's full text |
| 3 | Overture secondary source, cross-reference, permanent cache | `employerplaces.py` (runtime read, licence checked, attribution per row), `crossReference`, `employerprep.mjs`, apply.yml prep step | unit; the reader re-run against a local GeoParquet stand-in (~03:03 UTC, Overture-shaped columns): the employer's 2 places found, a look-alike name, a PO box and an out-of-state place left out | first real Overture read happens in the first round after the migrations (needs a slot); apply.yml step to go through agent Z |
| 4 | ADP myjobs queued with route | `ADP_MYJOBS_SAVE` default on; `myjobsRoute` by host; person's routes to apply-yourself with the reason | unit (routes, 2 checks) | first saving run is the scheduled adp.yml after shipping; platxprobe part 4 (ADP's Apply, read-only) needs a slot |
| 5 | iCIMS research | research written (decisions table) | — (research) | owner decision 7 (partner program) |
| 6 | Controlled UKG account test | ukg.yml `account_test=true` step, `ukgAccountsAllowed` test mode, `ukgTestRecord` | UKG selftests 9 of 9 (sign-up with the emailed code, sign-in, wrong code, locked, human check, switched off, the controlled test), unit (ukgflow) | run by the coordinator after the hold, in the owner's release order; check `SEAL_KEY` first |

Production slots requested (none taken): (a) after the two migrations, one
Paylocity rehearsal (`apply.yml ats=paylocity max_jobs=3 submit=false
quick=true`, one job) to see the prep step and resolved addresses typed;
(b) platxprobe part 4 (`icims.yml probe=platx4`, one job, read-only);
(c) the UKG controlled test (decision 6).

## Tests (local, this branch)

- At this checkpoint (head 624a196 and later; tracker-only commits after): `node unit.mjs` all 869 passed; `SELFTEST_ONLY="paylocity: "` 9 of 9 PASS; `SELFTEST_ONLY="ukg"` 9 of 9 PASS (the 2 existing UKG cases, 6 account cases, the owner's controlled test); eslint (engine config) clean on every touched .mjs; vitest employeraddresses 7/7; schemacheck 0 errors; loadtest.yml 46565445033 success and e2e.yml `with_migrations=true` 46565442140 success (both 25e0060; the later commits change only the single-location rule, its unit check and this tracker).
- Earlier (X's hand-back): `node unit.mjs`: all 861 passed (fc/int d469595 alone: 843; + P's fc/plat checks; + 18 here: employer history ×9, paylocity address kinds and work-history entries, platxprobe, adpmyjobs, ukgflow ×4, ukgprobe). One check outside my block changed: the coverage check's UKG row now counts 8 selftest forms that end with the person (was 2), because the UKG account fixtures are written as their own endings.
- `APPLY_SELFTEST=1 SELFTEST_ONLY="paylocity: "`: 10 of 10 PASS (P's 5; new: confirmed typed; exact branch typed; ambiguous asked and never typed; never a guess; table not there yet), the work-history fixture on production's ids.
- `APPLY_SELFTEST=1 SELFTEST_ONLY="ukg account"`: 6 of 6 PASS (sign-up + emailed code + registration; sign-in; wrong code; locked; human check; switched off); with the two existing UKG cases (`SELFTEST_ONLY="ukg"`): 8 of 8 PASS.
- The full default selftest gate, locally: 61 PASS and 0 failures before the local 45-minute limit stopped the process (the case it was on when stopped, Paylocity's "second address block", ended "browser has been closed" by the stop; it passes in the targeted Paylocity run). Not re-run to the end for time.
- vitest `src/lib/employeraddresses.test.ts`: 7 of 7.
- Migration applied twice to a scratch Postgres 16 (idempotent); RLS checked: own rows only, another person sees 0 and changes 0, anon refused, a typed row without a street refused, rows gone with the login.
- `node schemacheck.mjs`: 0 errors (employer_addresses "behind" in the generated types.ts, as every new table is until types are regenerated).
- eslint: engine config clean on every touched .mjs; app config clean on the three new `src/lib` files; `tsc --noEmit` reports nothing in them.
- `node coverage.mjs write`: Paylocity selftest 4 sent / 5 ending with the person; UKG stays "2 working reader".

## Owner decisions

Decisions 1–6 of 02:33 UTC are built (table above). What remains the owner's,
or the coordinator's, after the hold:

1. Apply, in the release order, `20261203110000_employer_addresses.sql` (as on fc/int2) **then** `20261203110500_employer_places.sql`, and give Lovable the prompt above. Until both exist, every previous employer's address stays the person's (rehearsal 2) and the prep step does nothing.
2. The controlled UKG account test (decision 6): the coordinator dispatches `ukg.yml` with `account_test=true` on the shipping branch once the hold lifts and the release order reaches it; check `SEAL_KEY` is set first.
3. ADP myjobs (decision 4) is on by default once shipped: the scheduled `adp.yml` run (APPLY true) then saves fresh, in-reach postings, the actionable ones queued and the rest on each person's apply-yourself list. Set `ADP_MYJOBS_SAVE=0` in the step to hold it back.
4. Workflow ownership: this branch adds one step to apply.yml ("Previous employers' addresses (before the round)", continue-on-error, 8 minutes at most, before Apply; not the gate) and the `account_test` input/step to ukg.yml. Agent Z (fc/resilience) owns workflow orchestration: the coordinator should take that step through Z's apply.yml when integrating.
5. New (decision 5 research): whether to apply to iCIMS's partner program for the Standard XML Feed / Job Portal API (a business step with iCIMS; each employer may opt out). Without it, iCIMS postings keep coming from employers' own JobPosting pages and iCIMS Career Sites lists, and applying stays the person's where a human check stands.
