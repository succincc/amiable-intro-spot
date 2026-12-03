# The major job boards: what a third party may do for a candidate

LinkedIn, Indeed, ZipRecruiter, Monster and Glassdoor, as of **29 Nov 2026**
(second reading; the first was earlier the same day). This page records
what each board officially offers on the candidate side, what it permits a
program acting for a candidate, and what this program therefore does. The
code that holds to it is `boardroute.mjs` (the rules, pure), `boardpass.mjs`
(the routing pass), `boardtenant.mjs` (the employer's own list, asked),
`boardreport.mjs` (the measure), `zipmcp.mjs` (ZipRecruiter's own search),
the guard in `apply.mjs` (`boardGate`, `handOff`, `boardSignInWrite`) and in
the extension (`onBoard`, `tabOnBoard`).

Two things are kept apart on this page, in the code and in every report,
and are never to be read as one another:

- **Submission on a board** (pressing a board's own Easy Apply, Indeed
  Apply, 1-Click Apply or Monster Apply for a person, or signing in to a
  person's board account): **not supported on any board**, by each board's
  terms and by construction. There is no code in this repository that opens,
  reads, fills or presses a board's page, and none that stores a board
  sign-in (`boardroute.mjs` `BOARD_SUBMISSION`).
- **Integrations that work** (`BOARD_INTEGRATIONS`): one. ZipRecruiter's own
  read-only search for assistants, used to learn which employers are hiring.
  It is a search and cannot become a way of applying.

**How this was researched.** Web search and page reads on 29 Nov 2026. This
build machine could not open the boards' own hosts (the network allows no
board host: `docs.indeed.com`, `www.ziprecruiter.com` and
`api.ziprecruiter.com` did not resolve), so a board's own page is cited as
the search engine indexed it, with its address. Marks used below:
*(read)* a page opened and read from here; *(indexed)* an official page as
a search engine reported its text; *(third party)* somebody else's account
of it; *(carried)* from the first reading, not looked at again. Every "not
permitted" is also the safe reading where a page was not read in full:
nothing here depends on a permission that was not found.

## The answer in one table

| Board | Candidate search a third party may use | Apply for the candidate | Candidate OAuth for us | Board account / page automation | What this program does |
| --- | --- | --- | --- | --- | --- |
| LinkedIn | None | Not permitted | None offered | Forbidden | Employer route where it can be found; otherwise hand-off |
| Indeed | None for us (its connector is for platforms Indeed picks; today, Claude's) | Not permitted (no apply tool exists) | None offered to us | Forbidden | Employer route where it can be found; otherwise hand-off |
| ZipRecruiter | Yes: its own connector, read-only, no account | Not permitted (no apply tool exists) | None needed, none offered | Forbidden | Read-only search (two switches, both off by default) to learn employers; employer route; otherwise hand-off |
| Monster | None (partner and employer APIs only) | Not permitted | None offered | Not permitted | Employer route where it can be found; otherwise hand-off |
| Glassdoor | None | Not permitted (its applications are Indeed's) | None offered | Forbidden | Employer route where it can be found; otherwise hand-off |

## Status per platform: native integration vs employer-direct alternative (3 Dec 2026)

Two different things, kept in separate columns and never added together.
**Native integration** is anything this program reads from, or does on,
the board itself. **Employer-direct alternative** reaches the *same
employers'* openings on the employers' own sites and hiring systems,
without the board: it is not an integration with the board, finds only
employers that publish their own openings, and is never counted as the
board's coverage. Status words: built / tested (isolated) / on main / on in
production / proven in production.

| Platform | Native integration: what exists | Native: status | Employer-direct alternative: what exists | Alternative: status |
|---|---|---|---|---|
| Indeed | **None.** No candidate API or connector a third party may use; Indeed's own connector is for platforms Indeed selects (owner option below, not applied for). No account, page, search or Indeed Apply automation | None built; not permitted | (a) A board posting that reaches a person (alert, pasted link) is routed to the employer's own application where one can be found (`boardroute.mjs`: redirect, the employer's own feed, the employer's public list). (b) The employers themselves are read on their own sites and hiring systems, independent of any board: the ATS readers (`quick.mjs`, `adp.mjs`, `ukg.mjs`, `icims.mjs`, `oracle.mjs`, `successfactors.mjs`, `boards.mjs`, `smartrecruiters.mjs`), `discover.mjs` employer sites and `jobposting.mjs`, now with `empdirect.mjs` (embedded hiring-system widgets routed to those readers, microdata, the employer's own careers link, each posting's own application route: asr/d2) | (a) on main; its wider reading (`BOARD_WIDER`, `BOARD_TENANT_LOOKUP`) off (switches table below). (b) the ATS readers and discover are proven in production (they save postings every day); `empdirect.mjs` is tested (isolated) only (docs/DISCOVERY.md, "Employer-direct"). None of it is "Indeed coverage" |
| LinkedIn | **None.** No candidate API; signing in, reading LinkedIn pages and Easy Apply are forbidden by its terms | None built; not permitted | The same (a) and (b) as Indeed | As Indeed |
| ZipRecruiter | **Read-only search** through ZipRecruiter's published assistant endpoint (`zipmcp.mjs`, tool `search_jobs`, no account, no key): employers' names only, for the resolver. No apply tool exists; nothing is applied on ZipRecruiter | Built, on main, **off in production** ("ziprecruiter: no key set or switched off, skipped", `feeds.yml` 47008182854): needs the repository variable `ZIPRECRUITER=on` and the person's own source tick (docs/FEEDS-ENABLE.md). GitHub's runners were refused (HTTP 403) on both tries in Nov; not tried since | The same (a) and (b) as Indeed | As Indeed |
| Monster | **None.** Its APIs are for partners and employers only | None built; not permitted | The same (a) and (b) as Indeed | As Indeed |

What the alternative cannot do: a posting that exists only on the board
(the employer publishes it nowhere else, or only through the board's own
apply) is not found by it, and is handed to the person to apply
themselves. How many board postings reach the employer's own application
was measured on 50 postings in November (section "Reaching the employer
more often": 9 to 26 of 50, depending on the switches); not measured in
production since.

## LinkedIn

- **Candidate API or connector:** none. LinkedIn's job APIs are partner
  products for ATSs and employers: the Job Posting API posts jobs for
  customers, and Apply Connect ("candidates apply on LinkedIn and the
  application is sent into the ATS") is "restricted to those developers
  approved by LinkedIn" *(carried)*
  <https://learn.microsoft.com/en-us/linkedin/talent/apply-connect>,
  <https://learn.microsoft.com/en-us/linkedin/talent/job-postings/api/overview>,
  <https://developer.linkedin.com/docs/lts/easy-apply>.
- **New since the first reading: LinkedIn now has an official connector,
  and it is the employer's.** "LinkedIn Hiring Pro", made by LinkedIn, is in
  Claude's connector directory (added October 2026). It "helps eligible
  LinkedIn members draft and post one free job from Claude"; sign-in
  required; "It does not create paid or promoted jobs, edit or close
  existing jobs, or manage applicants." Nothing in it searches jobs for a
  candidate or applies to one *(read, 29 Nov 2026)*
  <https://claude.com/connectors/linkedin-hiring-pro>. Every "LinkedIn MCP"
  that searches or applies for a job seeker is a community project driving
  the person's own signed-in browser session, against the User Agreement
  *(third party, several)*.
- **Automation terms:** the User Agreement section 8.2 forbids using "bots
  or other unauthorized automated methods" to access the Services or act on
  them, and scraping; LinkedIn's help pages say it does not permit
  "third-party software or browser extensions that scrape, modify the
  appearance of, or automate activity on LinkedIn's website" *(carried;
  8.2 not read verbatim)*
  <https://www.linkedin.com/help/linkedin/answer/a1341387>.
- **Easy Apply:** hosted by LinkedIn and delivered to the employer's ATS by
  Apply Connect. There is no employer application to go to: the only way to
  apply is the person, on LinkedIn.
- **Direct employer destination:** a posting without Easy Apply has an
  "Apply" that redirects off LinkedIn to the employer's site. That address is
  on LinkedIn's page, which we may not read; we use it only where it already
  reached us (an address on the posting, or a redirect we hold that carries
  it).
- **Permitted for us:** nothing on LinkedIn itself. The employer's own
  application, found elsewhere, is ordinary employer applying.

## Indeed

- **Its connector (MCP server).** In beta, "subject to Indeed's Terms of
  Service and Privacy Policy and any third-party terms that apply to the
  general use of any third-party AI or LLM model that interacts with
  Indeed's MCP server"; a remote server over Streamable HTTP that "follows
  the MCP Standard Protocol, but is available only for Claude Connector"
  *(indexed, 29 Nov 2026)* <https://docs.indeed.com/mcp>. Claude's
  directory lists it as made by Indeed, sign-in required, added November
  2025, with two tools, `search_jobs` and `get_job_details` *(read,
  29 Nov 2026)* <https://claude.com/connectors/indeed>; Indeed's own page
  is reported to name four (Job Search, Job Detail, Get Resume, Get Company
  Data), with OAuth scopes that all read and none that write, at
  `https://mcp.indeed.com/claude/mcp`, last updated 8 Jul 2026 *(third
  party)*. **No apply tool exists** in either list: a result carries a link
  and the person applies on Indeed.
- **The terms' own clause.** Indeed "may, at our sole discretion, offer you
  the ability to connect your Indeed Account to third-party AI platforms
  ('Permitted AI Connector')"; any Permitted AI Connector "is in Beta"; use
  through one "must strictly comply with the Terms"; connecting authorises
  Indeed "to share your account data and User Content with such third-party
  AI platform" *(indexed, 29 Nov 2026)* <https://www.indeed.com/legal>
  (the United States page as indexed says last updated 7 Jul 2026; regional
  editions 17 Jul and 29 Sep 2026).
- **Automation terms:** the terms forbid using "any automated system (bots,
  scrapers, spiders, AI or Agentic AI) to access, data-mine, or submit
  content to the Site, in bulk or otherwise, without Indeed's express written
  permission" *(carried)*, and "use of any automation, scripting, or bots to
  automate the Indeed Apply process outside of Indeed's official vendors and
  tooling is prohibited" *(third party record of the clause)*.
- **Indeed Apply:** an integration an ATS, employer or Indeed-approved
  third party builds under a signed Developer Agreement *(carried)*
  <https://docs.indeed.com/indeed-apply/ats>. Not a candidate's tool; a
  program may not press it for a person.
- **Permitted for us:** nothing on Indeed itself. We are not a permitted
  platform, so its OAuth is not ours to offer.

### Owner option: becoming a platform Indeed permits (not applied for)

What it would take, as far as anything published says. **No programme for
this is published**: no page found describes an "MCP partner" application,
criteria or a request form for an AI platform *(search, 29 Nov 2026)*.

1. **It is Indeed's decision, platform by platform** ("at our sole
   discretion"). Today the one platform is Claude's connector directory; a
   generic client is reported to be refused although the transport is
   ordinary *(third party)*. There is nothing to configure on our side that
   makes ApplyNow one.
2. **The route would be a partnership with Indeed**, not a sign-up: Indeed's
   other APIs go through a Developer Agreement, an application registered in
   its Partner Console and Indeed's approval, and its tiered partner
   programme is for ATS vendors *(third party)*. An approach would be to
   Indeed's partnerships team, as a product acting for job seekers with
   their consent.
3. **What Indeed would reasonably ask for**: a legal entity and named
   contact; its terms and data-protection addendum signed; each person's own
   Indeed sign-in and consent through Indeed's OAuth (never a password or
   cookies held by us); a security and privacy review; use only as its
   documentation permits.
4. **What it would give, as the connector stands**: search and reading of
   listings, employer information and the person's own Indeed resume, with a
   link to each job. **Not applying**: no apply tool exists, and "Indeed
   Apply" stays an employer and ATS integration. So even granted, it would
   add a source of postings, each still routed as below.
5. **Cost**: none stated. Nothing here is started or paid for.

Until Indeed permits this platform in writing, the code stays as it is: no
Indeed sign-in, no Indeed page, no Indeed tool. A person who wants Indeed's
connector can use it themselves in an assistant Indeed permits; that is
theirs, not ours.

## ZipRecruiter

- **Candidate connector:** made by ZipRecruiter Inc.; "Sign-in: Not
  required"; one tool, `search_jobs`; "Find live jobs on ZipRecruiter
  without leaving Claude", by title, company or location, narrowed by pay,
  distance, remote or hybrid, employment type and date posted; after
  reading a listing, "jump to ZipRecruiter to apply"; added May 2026
  *(read, 29 Nov 2026)* <https://claude.com/connectors/ziprecruiter>.
  ZipRecruiter's own pages give the endpoint
  `https://api.ziprecruiter.com/mcp` (streamable HTTP), say the HTTP
  transport needs no end-user OAuth, and name `search_jobs` as the tool
  *(indexed, 29 Nov 2026)*
  <https://www.ziprecruiter.com/partner/documentation/mcp-connector/>,
  <https://api.ziprecruiter.com/mcp/docs>. Up to five results a call and an
  `offset` of 0 to 5, United States and Canada *(third party; the
  documentation page is drawn by script and was not readable)*. Its public
  launch in Claude was announced 9 Jun 2026 *(carried)*
  <https://www.businesswire.com/news/home/20260609041933/en/>.
- **Does any documented application capability exist now? No.** One tool,
  a search. No apply tool, no account, no OAuth, no candidate authorisation
  of any kind in any listing read on 29 Nov 2026; applying is finished on
  ZipRecruiter by the person. A job card's "Apply" is reported to open the
  listing with an undocumented `auto_apply=1` *(third party)*: a link for
  the person in their own browser, not a tool, and not used here.
- **The tool list is not assumed.** `zipmcp.mjs` asks the endpoint what it
  offers on every run and calls only a tool whose name says search and that
  does not declare itself as changing anything (`searchTool`); a tool that
  applies, saves or signs in is never called, whatever the endpoint comes to
  offer. The run's log says how many tools were offered and whether the one
  read with is a search.
- **No terms specific to the connector were found.** ZipRecruiter's general
  Terms of Use forbid copying or scraping the site by automated means and
  robots beyond human request rates *(carried; not read verbatim)*
  <https://www.ziprecruiter.com/terms>. The connector is its own published
  door for programs; nothing else of ZipRecruiter's is asked.
- **Partner Integration Toolkit:** Jobs, Questions and Apply Webhook APIs
  for ATSs *(carried)* <https://www.ziprecruiter.com/partner/documentation/>.
  Employer side; not ours.
- **Permitted for us:** the read-only search, to learn which employers are
  hiring for the person's titles near them; each employer is then resolved
  to its own careers site (`feeds.mjs` -> `resolve.mjs`). Nothing is applied
  to on ZipRecruiter and no ZipRecruiter page is opened.

### The search path, its switches, and a refusal

Runs for a person only when **both** are on, and both are off by default:

- the person's own: `ziprecruiter` among `search_config.sources` (the
  column's default does not include it; the panel labels it "ZipRecruiter
  search (read-only, no account): finds which employers are hiring; ApplyNow
  never applies on ZipRecruiter");
- the owner's: the repository variable `ZIPRECRUITER` set to `on`
  (`feeds.yml` passes it; unset is off).

**Measured from GitHub's runners before:** refused outright, HTTP 403 at
the endpoint's front door, on both tries of 27 Nov 2026, as the earlier
work recorded it (`feeds.mjs`; commit 0cb92a0, "ZipRecruiter's refusal is
reported in its own words"). Those runs are not among this repository's
runs and their logs were not re-read. Since then the owner's switch has
been off: all three feeds runs this repository has (28 Nov 22:12, 29 Nov
10:14 and 12:13 UTC) say "ziprecruiter: no key set, skipped" (production).
So **whether it answers a GitHub runner today is not known**; it is
recorded as having refused, and it has not been asked since.

A refusal is handled as an answer, not an error to retry (`zipmcp.mjs`):

| How an ask ends | From | What happens |
| --- | --- | --- |
| `answered` | 2xx | Employers for the person's titles go to the resolver |
| `refused` | 401, 403 | One request, never a second. Not asked again by this person for 7 days, nor by anybody else in the same run (a note left on the runner) |
| `limited` | 429, 503 | The search ends; what was read is kept. Not asked again for 6 hours |
| `unreachable` | no answer | One more try after a moment. Three in a row: left for a day |
| `no_tool` | no search among the tools offered | Nothing is called. Left for a day |
| `error` | anything else | Recorded; asked again next run |

Every ask writes one row of counts to the person's own `board_search_log`
(migration 20261130200500: outcome, HTTP status, calls, postings read,
employers kept, milliseconds), and `boardreport.mjs` prints the tally per
person. Checked here against a stand-in endpoint only (`unit.mjs`, the
`zip:` checks: a search that goes through as JSON and as an event stream, a
403 at the door, a 429 part-way, a dropped line, a session let go, an
endpoint offering tools that apply).

To switch it on: publish migration 20261130200500; set the repository
variable `ZIPRECRUITER=on`; a person ticks ZipRecruiter in their sources.
The next `feeds.yml` run (twice a day) prints one line for that person:
`ziprecruiter: answered|refused (HTTP …); tools offered …; calls …`.

## Monster

- Monster.com was sold out of Chapter 11 to Bold in 2025 *(carried)*
  <https://www.staffingindustry.com/news/global-daily-news/bold-has-winning-bid-for-careerbuilder-monster-in-bankruptcy-proceeding>.
- **APIs:** a Job Search API and a Candidate Search API are documented on
  Monster's partner site, for partners and employers *(indexed, 29 Nov
  2026)* <https://partner.monster.com/job-search>,
  <https://partner.monster.com/candidate-api>; Easy Apply ("Apply with
  Monster") is a partner integration whose key comes from Monster's partner
  team *(carried)* <https://partner.monster.com/easy-apply-integration-guide>.
  No candidate API, no connector, no MCP of Monster's own: none is in
  Claude's directory (no such page, 29 Nov 2026 *(read)*), and every
  "Monster MCP" found is a third party's scraper.
- **Permitted for us:** nothing on Monster itself.

## Glassdoor

- Glassdoor is Indeed's sister company. "When you apply to a job on
  Glassdoor, your application is submitted via Indeed services", under
  Indeed's Terms of Service *(third party record of the clause)*
  <https://www.glassdoor.com/about/terms.htm>.
- **Automation terms:** no "data mining, robots, spiders, or similar data
  gathering and extraction tools" without prior written consent *(third
  party record)*. No public API for job seekers; no connector (none in
  Claude's directory, 29 Nov 2026 *(read)*).
- **Permitted for us:** nothing on Glassdoor itself. It is routed as a
  board since this change (it was opened like any site before).

## What was removed (30 Nov 2026, with the owner's approval)

The engine once had a full board automation, adapted from an open-source
project. It was switched off on 29 Nov and is now gone:

| What | Was | Now |
| --- | --- | --- |
| `major-boards-engine.mjs`, `major-boards-selectors.mjs`, `major-boards.mjs` | Sign-in to a person's board account, session restore, a stealth init script, humanised typing, Easy Apply / Indeed Apply / 1-Click Apply, board search pages | Deleted. Nothing else used any of it (checked: the applier imported five names, all only for the board block) |
| `apply.mjs` board block (`BOARD_FORMS`) | Ran the above on a board's page | Deleted (147 lines). `boardGate` and `handOff` remain: they decide before any page opens |
| Browser launch switch `--disable-blink-features=AutomationControlled` | Hid the browser's automation from every site, in `apply.mjs`, `resolve.mjs` and `icims.mjs` | Removed from all three. See "Evasion" below |
| `src/lib/major-boards.test.ts`, `loadtest/e2e/boardsession.mjs`, the unit checks that read that code | Tested the removed code | Deleted; replaced by checks that it stays removed |
| Extension `SYNC_SESSIONS`; host permissions for the three boards | Copied board cookies into `site_accounts`; refused since 1.4.1 | Handler deleted; the three host permissions removed; the page script is excluded from every board domain (`exclude_matches`); nothing is asked of a tab that shows a board. 1.4.2 |
| Panel `saveSiteAccount` | Stored whatever host it was given, with a `session` (cookies) | Refuses a board's host; takes no session at all. `listSiteAccounts` never opens or lists a board row |
| Panel `runDiscovery`, `runApplier` | Dispatched "LinkedIn/Indeed/ZipRecruiter cloud discovery" and said so | The dispatch and the words are deleted |
| `apply.mjs` database helper | Wrote whatever sign-in it was handed | Refuses a write that would store or change a board's sign-in (`boardSignInWrite`) |
| Stored board sign-ins and sessions | In `site_accounts` (hosts `linkedin.com`, `indeed.com`, `ziprecruiter.com`), password and `session_state` sealed | **Deleted for every person by migration 20261130200000**, which also makes the database refuse such a host from then on |

**Where board sessions were ever kept** (looked for everywhere): only in
`site_accounts.session_state`, written by the Settings card, the extension's
sync and the board runner. The extension kept none in `chrome.storage`; the
runner's caches hold Playwright itself and nothing of a browser profile; no
storage-state file or persistent browser profile exists in the engine; a
browser context died with its run. So the migration removes all of it.

### Evasion: what was found and what was done

Every hit of `stealth`, `AutomationControlled`, `navigator.webdriver` and
the like, in every script:

| Where | What | Done |
| --- | --- | --- |
| `major-boards-selectors.mjs` | `STEALTH_INIT_SCRIPT` (webdriver, `window.chrome`, languages, WebGL vendor), `applyStealth`, `humanDelay`, `humanScroll`, `humanType` | Deleted with the file |
| `apply.mjs` (the applier's browser) | `--disable-blink-features=AutomationControlled` | Removed |
| `resolve.mjs` (the resolver's browser) | the same switch | Removed |
| `icims.mjs` (the iCIMS reader's browser) | the same switch | Removed |
| `apply.mjs`, `resolve.mjs`, `icims.mjs`, `jobposting.mjs` | A desktop Chrome `User-Agent` string in place of the headless one | **Left, and reported.** It is not a stealth script and predates the board code, but it does not say the browser is headless. Changing it changes how every employer's site answers; an owner decision |

`unit.mjs` now fails the build where any script carries such a switch, an
init script that rewrites `navigator`, a stealth library, or the removed
helpers' names.

**What this changes in production:** a site that asks whether a program is
visiting (`navigator.webdriver`) is now told the truth. Some employers' bot
defences may show a human check where they did not before; the engine then
stops as it always has (`captcha`, the person's own to pass). How often is
not known until it runs: compare `platforms.mjs`'s human-check counts before
and after.

## What this program does with a board posting now

A posting is a board posting by its system (`jobs.ats`), its source, or
either address (`boardroute.mjs boardOfPosting`). Then, in order:

1. **Direct, by an address on record** (`via` `apply_url` / `posting_url`):
   the posting's apply address is the employer's own. The address is put
   first and the posting moves to the employer system's lane (`systemOf`).
2. **Direct, by a redirect we hold** (`redirect_param`): a board's "apply on
   company site" redirect carries the employer address in a parameter. It is
   decoded from the address we already have, http(s) only, never a board
   again. The board is never asked.
3. **Direct, by the employer's own feed** (`employer_posting`): the same
   role (employer, role and place, as `samejob.mjs` reads them strictly) was
   already read from the employer's own portal. The board posting is set
   aside as the same role; the employer's posting is the one applied to.
4. **Pending:** the employer is watched or waiting to be resolved, and the
   posting is under 48 hours old and not yet queued.
5. **Hand-off:** a queued posting with none of the above goes to the
   person's "apply yourself" list: `jobs.status` `needs_help`,
   `help_reason` `apply_yourself`, the note saying why, and a
   `board_routes.handoff` record (`open_url`, `resume`, `ready` from verified
   sources only, `to_answer`). The person opens the posting from the list
   (`board_routes.opened_at`) and says "I applied" or "Not applying"
   (`recordHandledMyself`; this did nothing for an apply-yourself posting
   until this change, which lets it).

Answers on the direct route come from the same stack as any employer form,
because it is the existing engine applying on the employer's form.

## Reaching the employer more often (the wider reading)

Better use of what is already held; **no board page is read for any of
it**. Built, tested and measured on fixtures; **off in production** unless
the repository variable `BOARD_WIDER` is `on` (`major-boards.yml`,
`apply.yml`), and it needs migration 20261130200500 published first (the
new `via` values). Switched off, every routing pass still counts what it
would have found, per person, and changes nothing by it.

| Way (`via`) | What is used | Guard against a wrong match |
| --- | --- | --- |
| `redirect_param`, read more widely | More parameter names (`joburl`, `apply_link`, `dest_url`, …), an address written in base64, after the `#`, or into the path; a click counter between board and employer is followed to the hiring-system address it names | A value must itself be a web address; what only the wider reading finds must be on a hiring system or be a page of jobs (never an employer's front page, a picture or a script); never a board again (a "next=" back to the board's sign-in is nothing); decoded only |
| `employer_posting_near` | The same role among postings read from the employer's own feed, under another listing's dress: short forms written out ("Sr.", "Mgr", "RN"), the words in another order, a place, pay or "now hiring" tacked on; the employer under the words listings add after its name ("USA", "Inc.", a trading name); a postcode, "Greater … Area", "St." for "Saint", one of several places | The same words exactly: a word more or less is another role ("Hiring Manager" is not "Manager"); a level is part of the role; part-time against full-time (by the title, or by the employer posting's own employment type) is two jobs; seasonal, temporary, an internship, a contract or a shift named on one side only is another posting; two states are two places; the role at two of the employer's places with the board naming neither is nobody's |
| `posting_text` | An address on a hiring system in the posting's own text (a feed's copy, held already) | One posting's address only (not a list); on a list that is this employer's by name (never one that only begins like it) or the system on record for it; two different ones are none |
| `employer_tenant` (also needs `BOARD_TENANT_LOOKUP=on`) | The employer's hiring system on record (`companies`, a resolved `company_candidates` row) is asked, on its own public list, for the same role: Workday, Greenhouse, Lever, Ashby, SmartRecruiters, Workable (`boardtenant.mjs`) | Exactly one opening that is the role; never a place the list does not name ("2 Locations"); one request a list, a ceiling of 30 a pass, a refusing system left alone for the pass |
| pending, more widely | An employer known under another form of its name waits for its own feed | 48 hours, as before |
| (resolver) | Employers of board postings that nothing on file knows are handed to `resolve.mjs` (`company_candidates`, 25 a pass), so that their own list is found and read | Never a staffing firm or a board; the resolver treats the address as a guess |

The strict key (`jobKey`), which decides what is one row and what is never
applied to twice, is untouched.

**Measured on fixtures** (`node boardbench.mjs`,
`loadtest/board-coverage.json`: 50 made-up board postings with what a
person's record holds beside them, composed to contain every way above and
24 that must not go direct; **not** how often each occurs among real
postings):

| | Reaching the employer's own application | Waiting | The person's list |
| --- | --- | --- | --- |
| Today | 9 of 50 (18%) | 8 | 33 |
| Wider reading, no list asked | 22 of 50 (44%) | 2 | 26 |
| Wider reading, each employer's own list asked | 26 of 50 (52%) | 2 | 22 |

Routes that are not the one the case should get: 0 of 50 in each column.
Sent to an application that is not the employer's own: 0. The employer's
own lists: 11 requests for 14 postings, 4 found.

**In production nothing is measured yet.** The real share will be what
`boardpass.mjs` prints on each run of `major-boards.yml` once this is
merged: "the wider reading (off: counted only, nothing changed by it): N
more would reach the employer's own application {…}". Production today: two
people, neither with a board among their sources (the `major-boards.yml`
run of 29 Nov 20:00 UTC); two postings of one person stopped because their
apply link was a job board's (the `verify.yml` run of 29 Nov 16:53 UTC).

### The counted-only numbers, 30 Nov 2026, and what follows

`major-boards.yml` runs 46338079892 (01:59 UTC) and 46378119579 (08:00 UTC),
both people: "board postings not yet sent, newly looked at: 0"; "the wider
reading (off: counted only, nothing changed by it): 0 more would reach the
employer's own application"; tenant lookup "postings whose employer has one
on record 0". `boardreport.mjs` (`verify.yml` 46424013936): linkedin,
indeed, ziprecruiter, monster, glassdoor found 0 each in 30 days.

So turning `BOARD_WIDER` on today changes nothing: no board posting reaches
the queue since the board automation was removed. It is safe to turn on
(it is counted-only off, fixture-tested, 0 wrong routes of 50) and it will
matter only once board postings arrive again: from a person's own job-board
alert emails (`src/lib/alerts.server.ts`, read for employers' names) or
from ZipRecruiter's search (employers' names only). **Owner decision**, not
a code change: whether to set `BOARD_WIDER=on` (and publish migration
20261130200500 first, which it needs).

## Practical value of the boards, 30 Nov 2026 (what would add eligible postings)

| Source | Free and permitted for a program acting for a candidate | In production now | What it would add |
|---|---|---|---|
| ZipRecruiter's own search (`api.ziprecruiter.com/mcp`, `search_jobs`, read-only, no sign-in per ZipRecruiter's own `llms.txt` *(indexed 30 Nov)* <https://api.ziprecruiter.com/llms.txt>) | Yes, as its published door for assistants; no key exists or is needed | Off: the repository variable `ZIPRECRUITER` is not `on` ("ziprecruiter: no key set or switched off, skipped" in `feeds.yml`, 30 Nov); GitHub's runners were refused (403) on both tries in Nov | Employers' names only, five a call, which the resolver then places on their own systems; postings arrive through those systems' readers. Worth one more try (`ZIPRECRUITER=on`): a refusal costs one request and is not asked again for a week |
| LinkedIn, Indeed, Monster, Glassdoor | No candidate API or connector a third party may use (table above) | Nothing read | Nothing, by their terms |
| USAJOBS (official API, federal postings) | Yes: a free key, on request, for any developer | **Not reading**: "No USAJOBS key is set (USAJOBS_KEY and USAJOBS_EMAIL); nothing read" (`usajobs.yml` run 46419357262, both people); "usajobs: found 0" in `coverage.mjs` | Every federal posting near the person, by the official API. **Owner action:** request the key at developer.usajobs.gov and set the two secrets |
| Adzuna, Jooble (aggregators' developer APIs, `feeds.mjs`) | Free developer keys; their postings point back to the aggregator, so they are used for employers' names | Keys not set ("adzuna: no key set or switched off, skipped") | Employers' names for the resolver; owner's choice |
| CareerOneStop Jobs API (US Department of Labor; postings from the National Labor Exchange, i.e. state job banks and employers' own sites) | Free, but every new request is reviewed by the NLx Research Hub's governance board *(indexed 30 Nov)* <https://cloudfront.careeronestop.org/Developers/WebAPI/jobs-api-updates.aspx> | Not built: no access, and no reader is written against an answer nobody here has seen | The widest official source of state and local postings near a person. **Owner option:** apply through the NLx data request form for a job-search application; a reader follows once a key and its documented answer exist |
| Remote boards with public feeds (Remotive, RemoteOK, Himalayas, Jobicy, We Work Remotely, Working Nomads) | Yes (their own APIs or feeds) | Read by `feeds.yml`: 961 read, 68 matching titles and fresh, 9 new employers (30 Nov) | Remote postings only |

**The strongest supported way to more eligible postings** is not a board:
it is the employers' own systems, near the person, read often. That is
what was built on 30 Nov (`docs/DISCOVERY.md`, "the second pass"): a site
that showed an eligible posting is read again every two to twelve hours, a
site on a system another reader reads is handed to that reader, and
discovery comes round every two hours instead of six.

## Operational functionality per board

| Board | Works now | Hand-off only | Not permitted (not done, no code) |
| --- | --- | --- | --- |
| LinkedIn | A posting that reaches us with the employer's address (on it, or in a redirect we hold), or whose role the employer's own feed gave us, is applied to on the employer's site | Easy Apply postings; any posting with no employer address on record | Signing in, sessions, reading LinkedIn pages, Easy Apply, searching LinkedIn |
| Indeed | Same as LinkedIn | Indeed Apply postings; any with no employer address | Signing in, sessions, reading Indeed pages, Indeed Apply, Indeed's connector (not ours to use; an owner option above) |
| ZipRecruiter | Same, plus the read-only search to learn employers (both switches on; refused the runner when last tried; not tried since) | 1-Click / Quick Apply postings; any with no employer address | Signing in, sessions, reading ZipRecruiter pages, 1-Click Apply, applying through the connector (it has no such tool) |
| Monster | Same as LinkedIn | Monster Apply postings; any with no employer address | Signing in, reading Monster pages, Easy Apply (partner product) |
| Glassdoor | Same as LinkedIn (from this change) | Any with no employer address | Signing in, reading Glassdoor pages, its apply (Indeed's) |

"Works now" is the code on this branch, checked on synthetic postings
(`unit.mjs`, `selftest.mjs`, `loadtest/e2e/boards.mjs`). In production the
routing pass has not yet run as merged code, and no board posting has been
routed by it.

## Measure

`node forusers.mjs boardreport.mjs` (the last step of `verify.yml`), per
person, 30 days, **per board**: found; reaching the employer's own
application, by each way; applied that way (by this program, and apart, by
the person themselves at the employer); handed to the person; opened by the
person; applied by the person; set aside by the person; waiting; neither
yet. Then, apart: submission on a board's own page (unsupported
everywhere; what the removed automation sent that way in the window, as
history), the one integration that works (ZipRecruiter's search: the two
switches and how it answered), and board sign-ins still stored (0 once
migration 20261130200000 is published).

"Applied by the person" is read from the posting's own record: the panel's
note ("Applied by the person in their own browser."), and a by-hand column
where the database has one, under whichever of the names in
`boardreport.mjs` `BY_HAND_COLUMNS` it is given; absent, the note alone.
Counts only.

## Migrations

- **20261130200000_board_credentials_removed.sql** (destructive; approved
  for exactly these rows): deletes every `site_accounts` row on a board's
  domain, for every person; raises the numbers as a NOTICE (rows, with a
  password, with a session, people; never a value); adds
  `site_accounts_not_a_job_board`. Idempotent. Nothing else in the table is
  touched. Test: `loadtest/board-credentials.test.sql`.
- **20261130200500_board_routes_wider.sql**: `board_routes.board` takes
  `glassdoor`; `board_routes.via` takes the wider ways; `board_search_log`.
  Changes no existing row.

Until 20261130200500 is published, a Glassdoor hand-off still happens (the
posting goes to the person's list with its note) but its `board_routes`
record is refused by the older constraint, so the list has no "Open
posting" button for it; and the wider ways are not kept.

## Switches (all off by default; nothing here is on in production)

| Switch | Where | What it turns on | Needs first |
| --- | --- | --- | --- |
| `ZIPRECRUITER=on` | repository variable (`feeds.yml`, `verify.yml`) | The owner's half of ZipRecruiter's read-only search | Migration 20261130200500 (for the record of asks; the search runs without it, unrecorded) |
| `ziprecruiter` among a person's sources | the panel, per person | The person's half of the same | |
| `BOARD_WIDER=on` | repository variable (`major-boards.yml`, `apply.yml`) | The wider reading: redirects, the same role under another dress, an address in the posting's text, employers handed to the resolver | Migration 20261130200500 |
| `BOARD_TENANT_LOOKUP=on` | repository variable (`major-boards.yml`); only with `BOARD_WIDER` | Asking the employer's own public list at its hiring system (30 requests a pass at most) | The same |

Not behind a switch, because they take away rather than add: the removal
of the board automation, the refusal of board sign-ins in the applier and
the panel, Glassdoor routed as a board, and browsers launched without the
switch that hid their automation. Migration 20261130200000 (the deletion
and the database's refusal) takes effect when the owner's publish request
names it.

## For Lovable (the interface; exact prompts)

The backend needs none of these to work; each makes a page say what is now
true. Do not modify any `src/lib` file.

1. > In `src/components/mission-control/apply-yourself-card.tsx`, the line
   > under each posting's title shows the job board's name from a small map
   > (`linkedin`, `indeed`, `ziprecruiter`, `monster`). Add
   > `glassdoor: "Glassdoor"` to that map, and prefer the record's own
   > `handoff.label` when it is there:
   > `handoff?.label ?? { linkedin: "LinkedIn", indeed: "Indeed", ziprecruiter: "ZipRecruiter", monster: "Monster", glassdoor: "Glassdoor" }[route?.board ?? ""] ?? route?.board`.
   > Add `label?: string` to the `Handoff` type. Where a posting has no
   > `board_routes` row, or its `handoff.open_url` is missing, show the note
   > (`job.last_error`) and the two buttons as now, without "Open posting".
   > When `route?.opened_at` is set, show a small muted "opened" beside the
   > "Open posting" button. Change nothing else.
2. > In `src/components/mission-control/search-essentials.tsx`, change the
   > sentence "ApplyNow never signs in to or applies on LinkedIn, Indeed,
   > ZipRecruiter or Monster." to "ApplyNow never signs in to or applies on
   > LinkedIn, Indeed, ZipRecruiter, Monster or Glassdoor." Keep the rest of
   > the sentence and everything else as it is.
3. > In `src/components/mission-control/settings-controls.tsx`, in the
   > "applying" block's form that records an account made by hand (host,
   > email, password), add one muted line under the form: "For an employer's
   > own careers portal only. A job board's sign-in (LinkedIn, Indeed,
   > ZipRecruiter, Monster, Glassdoor) is never stored." The save already
   > shows the server's message when it refuses; change nothing else.

## Operation Vanguard Checkpoint 1 findings (3 Dec 2026)

### ZipRecruiter MCP live probe & HTTP 403 root cause

- **Verified live (`POST https://api.ziprecruiter.com/mcp`, 3 Dec 2026):** returned `HTTP 403` with JSON body `{"error":"Forbidden"}` from ZipRecruiter's Express application behind Cloudflare (`server: cloudflare`, `x-powered-by: Express`, `x-zr-request-id: CFRAY:...-AMS`). This is an application-level rejection, not a Cloudflare HTML interstitial. Independent public MCP monitors also record `HTTP 403` on unauthenticated probes (`https://workinsiders.com/mcp-servers/ziprecruiter/`).
- **Verified live (`GET https://api.ziprecruiter.com/.well-known/oauth-protected-resource`, 3 Dec 2026):** returned `HTTP 200` advertising `authorization_servers: ["https://www.ziprecruiter.com"]`, `bearer_methods_supported: ["header"]`, and `scopes_supported: ["mcp:search", "mcp:apply"]`.
- **Verified live (`GET https://www.ziprecruiter.com/.well-known/oauth-authorization-server`, 3 Dec 2026):** returned `HTTP 200` advertising OAuth 2.0 Authorization Code + PKCE (`S256`), `refresh_token`, `scopes_supported: ["mcp:search", "mcp:apply", "mcp:profile"]`, and `client_id_metadata_document_supported: true`.
- **Precise blocker:** unauthenticated requests from cloud/datacenter and/or non-US/CA egress (`AMS`) are rejected at ZipRecruiter's Express layer with `HTTP 403`.
- **Supported resolution options:**
  1. Host an OAuth 2.0 Client ID Metadata Document on `applynow.lol` and implement per-member OAuth PKCE for `mcp:search` (confirming with ZipRecruiter Partner Support whether third-party client IDs require allowlisting).
  2. Route ZipRecruiter MCP calls through a US-based non-datacenter egress or partner-allowlisted host rather than GitHub Actions / EU cloud runners.
  3. Note on `mcp:apply`: advertised in OAuth metadata, but `zipmcp.mjs` stays strictly read-only (`searchTool` refuses any write/apply tool) until explicitly verified and authorized by the owner.

### Actionable integration opportunities & external approvals required

| Board | Actionable official route | Direction | External approval required |
| --- | --- | --- | --- |
| **Indeed** | (1) Beta MCP Server (`https://mcp.indeed.com/claude/mcp`, read-only `search_jobs`/`get_job_details`; verified via `docs.indeed.com/mcp` & Anthropic directory). (2) Publisher JS Plugin (`docs.indeed.com/indeed-plus/publisher-js-plugin`, UI cards only, not raw data). Legacy `api.indeed.com/ads/apisearch` is retired (verified). | Read-only discovery (no candidate apply API) | Indeed Partner Agreement + Permitted AI Connector approval (platform-by-platform, at Indeed's discretion). |
| **LinkedIn** | Free developer APIs cover only Sign In with LinkedIn (OIDC) and Share on LinkedIn. Job Posting API and Apply Connect are restricted to approved ATS partners and not accepting general self-serve sign-ups (verified). LinkedIn Hiring Pro MCP is employer-side only. | No candidate search or apply API | LinkedIn Talent Solutions Partner Program approval (ATS-only). |
| **Monster** | Sold to BOLD Holdings in 2025 (verified). Partner-gated Job Search API (`api.jobs.com` / `partner.monster.com/job-search`) and Easy Apply partner integration exist, alongside employer SOAP Real-Time Posting / XML feeds (verified via `partner.monster.com` & `jobspipe.dev`). | Partner-gated read search & ATS apply delivery | Monster / BOLD Partner Agreement and partner-issued API token. |
| **ZipRecruiter** | Published MCP endpoint (`https://api.ziprecruiter.com/mcp`, `search_jobs`) + OAuth 2.0 PKCE metadata (`client_id_metadata_document_supported: true`). Legacy `/jobs/v1` publisher search API is retired (verified: HTTP 404). | Read-only search (`mcp:search`); `mcp:apply` unverified/unused | OAuth Client ID Metadata approval / US egress or ZipRecruiter Partner allowlisting to clear HTTP 403. |

### Competitor research: Sorce.jobs

- **Verified from public sources (`sorce.jobs/articles/sorce-faq`, `sorce.jobs/articles/automatic-job-application`, `sorce.jobs/articles/swipe-right-on-jobs`, YC F25):** Sorce (RedantAI Inc.) indexes 3.5M–4M+ jobs and lets users swipe right to apply. Its own documentation explicitly states its AI agent *"navigates to the company's career site (Greenhouse, Workday, Lever, Ashby, iCIMS, etc.)"*, fills the form, generates a cover letter, and submits.
- **Monster coverage:** Sorce operates **employer-direct ATS submission**, not native Monster Apply / Indeed Apply / LinkedIn Easy Apply submission. No public documentation shows a direct Monster partner API or native Monster submission integration (assumed absent; listings come from aggregated feeds and company career sites routed to employer ATS portals).

### Open-source reference evaluation

- `microsoft/playwright` (Apache-2.0, active): already integrated in ApplyNow (`apply.mjs`, `resolve.mjs`, `icims.mjs`); retain as-is.
- `nturl/openapply` (TypeScript, MIT, 5 stars, pushed Nov 2026): local job-search/tailoring toolkit for AI agents; compatible license/language for selective ATS/tailoring pattern reuse, no separate dashboard needed.
- `Liam-Frost/AutoApply` (Python, custom license `NOASSERTION`, 114 stars, pushed Dec 2026): personal AI job-application agent; inspect license before any code reuse; Python stack does not fit Node/GitHub Actions directly.
- `zeeshaniskhan5/job-auto-apply` (Python, no license, 0 stars, pushed May 2026) & `meteor314/indeed_bot` (Python, MIT, 45 stars, last pushed Jul 2025): direct Playwright automation of LinkedIn/Indeed board pages — **incompatible** with ApplyNow's supported-access/ToS policy (no board login or board-page automation).
- `browserbase/stagehand` (TypeScript, MIT, 26.2k stars, active): useful pattern reference for structured DOM/accessibility action fallback (parallel to `agent.mjs`); do not install the full framework (paid LLM dependency).
- `modelcontextprotocol/typescript-sdk` (TypeScript, 13.8k stars, active): standard SDK for Checkpoint 5 (Native MCP server); keep `zipmcp.mjs` zero-dependency native `fetch` JSON-RPC.
- `pipecat-ai/pipecat` (Python, BSD-2-Clause, 17.6k stars, active) & `livekit/agents` (Python, Apache-2.0, 15.5k stars, active): real-time voice/media agent frameworks; defer detailed evaluation to Checkpoints 3–4 (Phone 2.0 / Digital Rep).

### Checkpoint 3 — Discovery Maximization & Owner Approval Checklist (3 Dec 2026)

- **Employer ATS Catalog Expansion (MIT):** Merged `kalil0321/ats-scrapers` (`ats-companies/*.csv`, MIT) with `nturl/openapply` and `Feashliaa/job-board-aggregator` into `data/seedboards.json`: **115,437 unique employer boards across 24 ATS platforms** (up from 8,690 in Checkpoint 1 and 28,096 in Checkpoint 2), adding public readers in `boards.mjs` for iCIMS, ADP, UKG, Dayforce, Taleo, Avature, BrassRing, and Cornerstone alongside BambooHR, Paylocity, Rippling, Breezy HR, Personio, and core ATS systems.
- **FreeHire Public Search Integration (`freehire.mjs`, MIT, $0):** Integrated `https://freehire.me/api/v1/jobs/search` (9M+ total live postings, 149k+ US software engineering postings verified live, 300 req/min, no API key). Filters strictly to employer-direct ATS listings (excluding restricted job boards like LinkedIn/Indeed/Monster/ZipRecruiter from direct submission), enforces START/STOP and member preferences, and shares identical queries across all 30 members via cache.
- **Actionable Owner Approval Steps for Major Boards:**
  1. **ZipRecruiter:** Publish `/api/public/oauth-client-metadata` on `https://applynow.lol` (already implemented in draft), then email ZipRecruiter Partner Support requesting allowlisting of client ID `https://applynow.lol/api/public/oauth-client-metadata` (and/or a US-region egress IP) for `mcp:search`. Keep `mcp:apply` disabled until ZipRecruiter explicitly confirms write-scope authorization for third-party candidate agents.
  2. **Indeed:** Apply to the **Indeed Partner Program / Permitted AI Connector** program via `https://developer.indeed.com/` requesting access to Indeed's MCP connector (`search_jobs` / `get_job_details`). Note that Indeed offers no public candidate-submission API; listings discovered through Indeed still route to the employer's direct ATS.
  3. **LinkedIn:** Apply to the **LinkedIn Talent Solutions Partner Program** (`https://business.linkedin.com/talent-solutions/ats-partners`) only if ApplyNow operates as a registered ATS partner; LinkedIn does not grant general candidate-search or Easy Apply API access to third-party candidate tools.
  4. **Monster (BOLD Holdings):** Request partner API onboarding at `https://partner.monster.com/` for the Monster Job Search API (`api.jobs.com`) and confirm written terms for candidate-side search vs ATS-side Easy Apply delivery.

