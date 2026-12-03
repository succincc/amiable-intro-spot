# Platforms and reference repositories (3 Dec 2026)

Owner's rule (binding): an integration counts only if it works through
ApplyNow's panel and its autonomous backend: START/STOP, scheduled remote
rounds, every approved member, each member's credentials kept separate,
and no mandatory cost. A standalone Claude skill, a manually operated MCP
tool, a desktop script or a browser extension does not count. Discovery and
native application are separate questions, and each is answered
separately below.

## How these sources were read (honesty note)

From this build session, the official pages could not be fetched. DNS for
`docs.indeed.com`, `www.ziprecruiter.com`, `api.ziprecruiter.com`,
`mcp.indeed.com`, `headcountlabs.com` and `agentman.ai` is outside the
session's allowed network. To read them directly, those hosts must be
allowed in the session's network settings.

What is quoted below comes from three kinds of source, each marked:

- *(read)*: the page itself, fetched from here. This applies only to
  claude.com/connectors/indeed.
- *(indexed)*: the official page's text as a web search engine returned
  it on 3 Dec 2026, under the official address.
- *(third party)*: a directory's or blogger's account, used only where
  nothing official was found.

Nothing here depends on a permission that was not found stated.

## Per platform

| Platform | Authentication | May our backend call it? | Discovery (official) | Native apply | Employer-direct alternative | Status |
|---|---|---|---|---|---|---|
| **Indeed** | OAuth through Indeed's own MCP server `https://mcp.indeed.com/claude/mcp`. The person signs in with Indeed in the Claude client. Indeed's partner OAuth (client id/secret) is issued only to approved partners through Partner Console | **No.** The server is offered only as Claude's connector (quotes below). Indeed's partner APIs need partner approval we do not have. Running it through a person's Claude subscription headless (as jobpilot does) is a standalone Claude client; it is not our backend and costs money | `search_jobs`, `get_job_details` inside Claude only | None (no apply tool; Indeed Apply is for ATS and partners) | Built and on main: `boardroute.mjs` (a board posting routed to the employer's own application), the ATS readers, `discover.mjs`, and `empdirect.mjs` (asr/d2) | Not buildable within the rule. Owner option: apply to Indeed's partner programme (docs/BOARDS.md "Owner option") |
| **ZipRecruiter** | Its job-search MCP endpoint `https://api.ziprecruiter.com/mcp`. Per its docs the HTTP transport needs no end-user OAuth (indexed and third party). Partner APIs use Basic auth with a key ZipRecruiter issues | **Probably yes for search** (no per-user sign-in; documented for "compatible AI assistants"). Already built as a backend client: `zipmcp.mjs` via `feeds.mjs` | `search_jobs`: at most 5 results a call, US and Canada (indexed); employers' names go to the resolver | None (no apply tool) | As Indeed | **Built, on main, off.** Needs repo variable `ZIPRECRUITER=on` plus the person's tick (docs/FEEDS-ENABLE.md). GitHub runners got HTTP 403 on both tries in November; one retry costs one request |
| **LinkedIn** | Job Posting API: OAuth for approved partners (ATS and job distributors) | **No.** "currently not accepting new partnerships" (indexed); no job-search API for job seekers; its terms forbid scraping | None open to us | None (Easy Apply is LinkedIn's own; no API for third parties) | As Indeed | Nothing to build |
| **Monster** | Job Search API on `api.jobs.com` with "Monster provided credentials" (indexed: partner.monster.com) | **No** without a Monster partner agreement (not self-serve) | None open to us | None | As Indeed | Nothing to build. Owner option: ask Monster for partner access |

### Quotes

**Indeed, `https://docs.indeed.com/mcp` "Indeed Model Context Protocol
(MCP)", updated about 15 days before 3 Dec (indexed).** The page says
Indeed's MCP server "enables AI agents to interact with jobs and company
information posted on Indeed". It says the server is in beta and that its
use falls under Indeed's Terms of Service and Privacy Policy. The binding
sentence: it "follows the MCP Standard Protocol, but is available only for
Claude Connector". Setup is "through Claude.ai or Claude Desktop by
selecting Indeed from the connectors list, then authenticating".

**Indeed, claude.com/connectors/indeed (read).**
- What it does: "Search and retrieve job listings, access detailed job
  descriptions and requirements, and provide direct job links to users."
- Connector URL: `https://mcp.indeed.com/claude/mcp`. Tools: `search_jobs`,
  `get_job_details`. Sign-in is required.
- The only surface named is "Claude conversations", with an "Add to
  Claude" button.

**Indeed partner OAuth, docs.indeed.com/authentication FAQ (indexed).**
When you become an Indeed partner, "Indeed sets up an app" for you, and
the client ID and secret are on the app's Credentials tab in Partner
Console.

**ZipRecruiter, `https://api.ziprecruiter.com/mcp/docs` "ZipRecruiter Job
Search MCP Documentation" (indexed).**
- It "connects compatible AI assistants, such as ChatGPT or Claude, to
  live ZipRecruiter job listings".
- It has a search tool with location, salary and remote filters,
  returning "up to five results per call".
- "the HTTP MCP transport does not require end-user OAuth".
- The partner page
  `https://www.ziprecruiter.com/partner/documentation/mcp-connector/` was
  found only as a navigation entry ("MCP Connector": how AI assistants
  show ZipRecruiter listings). Its body could not be read from here. The
  Partner APIs "use Basic authentication" with an issued key (indexed:
  partner documentation, Jobs API).

**LinkedIn, learn.microsoft.com Job Posting API overview (indexed).**
LinkedIn is "currently not accepting new partnerships" for the Job
Posting API, which is for authorized third parties (ATS, job
distributors) posting jobs for customers.

**Monster, partner.monster.com/job-search (indexed).** "Authentication
happens through standard Reverse Proxy means, using Monster provided
credentials." A third-party write-up (jobspipe.dev, July 2026) says the
read API is "not self-serve".

### What this means for ApplyNow

- **Indeed:** no backend path exists.
  - The official connector works only in Claude's own interface.
  - Its OAuth is the person's sign-in to Claude, not to us.
  - Indeed's own docs say it is "available only for Claude Connector".
  - Using it would break the owner's rule (a standalone Claude client)
    and the zero-cost rule (a paid Claude run per query).
  - Discovery of the same employers continues employer-direct: the ATS
    readers, discover, empdirect, and boardroute for postings people
    bring in.
- **ZipRecruiter:** already built the permitted way.
  - Read-only search, no per-member credential, employers' names only;
    the resolver then reads each employer's own system with every filter
    and samejob.
  - Nothing per member to connect beyond the source tick.
  - Owner step: docs/FEEDS-ENABLE.md section 1.
  - Not built: taking its listings directly with their apply links. With
    only 5 results a call, and links that lead back to ZipRecruiter, the
    employer route is the useful part.
- **LinkedIn and Monster:** no authorized discovery source is open to a
  job seeker's tool.
  - LinkedIn's robots rules and terms exclude programs, so its sitemaps
    are not a permitted source here.
  - Monster's search API is partner-only.
  - Both stay employer-direct only.
- **No per-member connection** is needed for anything legitimately
  buildable today. So there is no panel server function and no Lovable
  prompt in this change.

## Reference repositories (cloned 3 Dec 2026; read only)

| Repository | License | What it is | Reusable for us | Taken |
|---|---|---|---|---|
| anthonyturner/jobpilot | MIT | Self-hosted copilot. Greenhouse/Lever public APIs, remote boards, keyed APIs. **Indeed through a headless Claude Code run with the person's claude.ai Indeed connector** (`indeed-via-claude.ts`, "about $0.07 per query") | Nothing new: our readers already cover its sources. Its Indeed route is the pattern the owner's rule excludes (standalone Claude client, paid, Claude-only connector) | Nothing |
| thedavidweng/jobs-cli | Apache-2.0 | CLI for "finding jobs on Indeed and LinkedIn and applying from the terminal"; `jobs-cli auth linkedin login` | Excluded: reads Indeed and LinkedIn pages and signs in to LinkedIn | Nothing |
| nturl/openapply | MIT (third-party notices: MIT) | Local toolkit. Readers for Greenhouse, Lever, Ashby, Workable, SmartRecruiters, Recruitee, Workday and remote boards. **`data/boards.json`: 8,712 company boards checked against each ATS's public API on 2026-10-12** (Greenhouse 4,548, Ashby 2,487, Lever 1,542, SmartRecruiters 84, Recruitee 49, Workday 27, Workable 2), from Feashliaa/job-board-aggregator (MIT). Ashby form adapter. CAPTCHA detection only ("never solves, bypasses or evades") | (1) The board list as a seed of employers for the resolver: largest legitimate discovery lever found, see below. (2) Ashby form handling, for UNLOCK (below) | Nothing copied yet (owner decision for (1); UNLOCK's for (2)) |
| w4seemdev/Auto-Fill-Forms | none (all rights reserved) | Claude agent that fills a form and leaves Submit to the person | Cannot reuse code (no license); manual Submit is not our model | Nothing |
| themohitkarn/AI-Job-Applier | none | Python platform; includes `linkedin.py` and `glassdoor.py` connectors | Cannot reuse (no license); board connectors excluded | Nothing |
| nipunsomani/job-forager | none | CLI over many ATS; uses `python-jobspy` for LinkedIn/Indeed/Glassdoor ("Scraping") | Cannot reuse (no license); JobSpy scraping excluded | Nothing |
| adlidev/cowork-job-scout | none | Dashboard in Claude Desktop (Cowork) searching Dice, Indeed, ZipRecruiter through Claude connectors on a scheduled Claude task | Excluded by the owner's rule (desktop Claude task) | Nothing |
| tmargolis/career-navigator | Apache-2.0 | Claude Cowork plugin; "declares no MCP servers of its own"; every integration is a connector the user adds in Claude (Indeed via Claude Connectors, browser OAuth) | Excluded by the owner's rule (plugin and connectors in Claude) | Nothing |

### The board list (openapply `data/boards.json`): adopted by the owner, built

The owner adopted the list on 3 Dec 2026; the decision is reversible. It
is built as `seedboards.mjs` with `data/seedboards.json`; the MIT notices
of openapply and Feashliaa/job-board-aggregator are kept in
`data/seedboards-NOTICE.txt`.

- **What is in it:** 8,690 boards on systems whose readers take boards
  from `companies`:
  - Greenhouse 4,548, Ashby 2,487, Lever 1,542 and Workday 27, read by
    `quick.mjs`;
  - SmartRecruiters 84, read by `smartrecruiters.mjs`;
  - Workable 2, read by the sweep.
  - Recruitee (49) is left out: its reader takes the shared list's notes,
    not boards.
- **Each `feeds.yml` run, owner's round only:** it prints `seed boards
  (openapply list, MIT): by system {listed, known, new}; new N; …`. This
  is the report-only overlap count, and a run started with `apply=false`
  writes nothing.
- **A saving run** (the scheduled ones) adds at most 200 new boards,
  those with the most openings when checked first, as the owner's
  `companies` rows.
  - `catalogue_sync` copies them to every member's list.
  - quick.mjs reads each new board back over the freshness window on its
    first read: 200 is under its 400 back-read limit.
  - A board already listed is never added again, in any letter case and
    even if switched off. A seeded board the owner deletes is added
    again: switch it off instead.
- **Switches:** repository variable `SEED_BOARDS=false` turns it off;
  `SEED_BOARDS_CAP` sets the per-run cap (default 200, at most 400, the
  number of new boards quick.mjs reads back at once).
- **Applying:** `apply.mjs` looks up an employer's Greenhouse board by
  name from `companies` when a page wraps a Greenhouse form. It read only
  the first 1,000 rows; it now reads them all (a minimal, separate hunk in
  UNLOCK's file, `allRows`).
- **Filters:** every filter (title, exclusions, place, radius, age, type,
  pay at application) and samejob apply unchanged, because these are
  ordinary boards to every reader.
- **To undo:**
  1. set `SEED_BOARDS=false`;
  2. delete every `companies` row, in every list, whose `careers_url`
     ends with `#seed:openapply`. Each seeded row carries this mark (a
     fragment, never sent to a site), and `catalogue_sync` copies it to
     members' lists. A Lovable prompt for that delete: "Run once, as a
     migration-free SQL statement in the database:
     `delete from public.companies where careers_url like '%#seed:openapply';`
     Change nothing else."
- **Load:** the quick reader reads about 900 employers every 2 hours. The
  seed adds up to 400 a day, almost all on Greenhouse, Lever and Ashby:
  one conditional request per board, not Workday, which is the reader
  answered "slow down".

### For agent UNLOCK (owns apply.mjs): Ashby, from openapply (MIT, `src/apply/adapters/ashby.ts`)

Relayed via the coordinator; ideas only, not copied code.

1. **Ashby keeps answers on its server.**
   - Each field change sends GraphQL `op=ApiSetFormValue` for one field
     path. The reply is the whole stored form
     (`data.setFormValue.sections[].fieldEntries[]`, with `field.path`
     and `fieldValue.value`).
   - The submit is checked against that stored copy, not the page.
2. **Overlapping saves drop each other.** On 2026-10-22, four yes/no
   clicks in a row all showed on the page, but the submit said one was
   missing.
   - So: fill one field, wait until its saves return (up to 10 s), then
     check that the stored value equals what was sent.
   - Treat a field the reply does not hold as a failed field.
3. **Uploads:**
   - `ApiCreateFileUploadHandle`, then storage, then
     `ApiSetFormValueToFile` once the file input is set. If that last
     call does not answer OK, the submit will report the file missing.
   - Setting the same file again uploads nothing.
4. **Selectors:**
   - Form fields and buttons:
     - root `#form, .ashby-application-form-container`;
     - fields `.ashby-application-form-field-entry` and the radio or
       checkbox group fieldsets;
     - label `.ashby-application-form-question-title`;
     - required marker `[class*='_required']`;
     - yes/no `.ashby-application-form-input-yesno`;
     - submit `.ashby-application-form-submit-button`;
     - success `.ashby-application-form-success-container`.
   - Page handling:
     - open the `#job-application-form` tab first;
     - the application URL is the posting URL plus `/application`;
     - skip the autofill widget and `communicationConsent`.
5. JazzHR and BambooHR: none of the eight repositories has a licensed
   adapter for them. Nothing to relay.
