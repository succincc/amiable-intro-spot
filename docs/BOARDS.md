# The major job boards: what a third party may do for a candidate

LinkedIn, Indeed, ZipRecruiter and Monster, as of **29 Nov 2026**. This page
records what each board officially offers on the candidate side, what it
permits a program acting for a candidate, and what this program therefore
does. The code that holds to it is `boardroute.mjs` (the rules, pure),
`boardpass.mjs` (the routing pass), `boardreport.mjs` (the measure), the
guard in `apply.mjs` (`boardGate`, `handOff`) and in the extension
(`onBoard`).

**How this was researched.** Web search on 29 Nov 2026. This build machine
could not open the boards' own pages (the network allows no board host), so
each claim below rests on the official page as the search engine indexed it,
named with its address; where only a third party said something, it is
marked *(third party)*, and where the wording could not be read in full it is
marked *(not read verbatim)*. Every "not permitted" below is also the safe
reading where a page was not read in full: nothing here depends on a
permission that was not found.

## The answer in one table

| Board | Candidate search a third party may use | Apply for the candidate | Candidate OAuth for us | Board account / page automation | What this program does |
| --- | --- | --- | --- | --- | --- |
| LinkedIn | None | Not permitted | None offered | Forbidden | Employer route where known; otherwise hand-off |
| Indeed | None for us (its connector is for platforms Indeed picks) | Not permitted | None offered to us | Forbidden | Employer route where known; otherwise hand-off |
| ZipRecruiter | Yes: its own connector, read-only, no account | Not permitted (no apply tool) | None needed, none offered | Forbidden | Read-only search (switch, off by default) to learn employers; employer route; otherwise hand-off |
| Monster | None (partner and employer APIs only) | Not permitted | None offered | Not permitted | Employer route where known; otherwise hand-off |

## LinkedIn

- **Candidate API or connector:** none. LinkedIn's job APIs are partner
  products for ATSs and employers: the Job Posting API posts jobs for
  customers, and Apply Connect ("candidates apply on LinkedIn and the
  application is sent into the ATS") is "restricted to those developers
  approved by LinkedIn".
  <https://learn.microsoft.com/en-us/linkedin/talent/apply-connect>,
  <https://learn.microsoft.com/en-us/linkedin/talent/job-postings/api/overview>,
  <https://developer.linkedin.com/docs/lts/easy-apply>,
  <https://www.linkedin.com/help/linkedin/answer/a514094>. Talent release
  notes, latest version 202603, add partner-side APIs only
  <https://learn.microsoft.com/en-us/linkedin/talent/release-notes>. No
  official LinkedIn MCP server exists; every "LinkedIn MCP" found is a
  community project that drives the person's own signed-in browser session.
- **Automation terms:** the User Agreement section 8.2 forbids using "bots
  or other unauthorized automated methods" to access the Services or act on
  them, and scraping; LinkedIn's help pages say it does not permit
  "third-party software or browser extensions that scrape, modify the
  appearance of, or automate activity on LinkedIn's website", and accounts
  using them may be restricted.
  <https://www.linkedin.com/help/linkedin/answer/a1341387>,
  <https://www.linkedin.com/help/linkedin/answer/90586> *(8.2 not read
  verbatim; quoted by those pages)*.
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

- **Candidate API or connector:** Indeed's own MCP server is in beta,
  signed in with the person's Indeed account, offered "subject to Indeed's
  Terms of Service", and its tools search and read listings, read employer
  information and give direct job links; no apply tool is listed
  <https://docs.indeed.com/mcp> *(not read verbatim; third-party
  directories list `https://mcp.indeed.com/claude/mcp`, OAuth, "available
  only for Claude Connector")*. Indeed's terms say it "may, at our sole
  discretion, offer you the ability to connect your Indeed Account to
  third-party AI platforms ('Permitted AI Connector')" while every other
  prohibition stays in force <https://www.indeed.com/legal> (last updated
  May 6, 2026; regional editions Sep 29, 2026). We are not a permitted
  platform, so its OAuth is not ours to offer. The publisher job-search API
  is closed to new publishers (since about Oct 2022) and retired
  *(third party: <https://jobspipe.dev/blog/indeed-publisher-api>)*; the
  current APIs (Job Sync, Indeed Apply, Disposition Sync, Sponsored Jobs)
  are employer and ATS side <https://docs.indeed.com/release-notes>.
- **Automation terms:** the terms forbid using "any automated system (bots,
  scrapers, spiders, AI or Agentic AI) to access, data-mine, or submit
  content to the Site, in bulk or otherwise, without Indeed's express written
  permission" <https://www.indeed.com/legal>. A third party quotes the job
  seeker rules as forbidding "automation, scripting, or bots to automate the
  Indeed Apply process" *(third party; not read verbatim)*.
- **Indeed Apply:** an integration an ATS, employer or Indeed-approved
  third party builds under a signed Developer Agreement; the ATS supplies
  the screener questions <https://docs.indeed.com/indeed-apply/ats>,
  <https://docs.indeed.com/legal-terms/indeed-apply>. It is not a
  candidate's tool and a program may not press it for a person.
- **Direct employer destination:** "Apply on company site" postings redirect
  to the employer; same rule as LinkedIn: used only where the address already
  reached us.
- **Permitted for us:** nothing on Indeed itself.

## ZipRecruiter

- **Candidate connector:** ZipRecruiter publishes an MCP connector at
  `https://api.ziprecruiter.com/mcp` (streamable HTTP) for "ChatGPT, Claude,
  or other MCP clients". One tool, `search_jobs`: keyword, location, radius,
  country (US or CA), salary, recency, remote/hybrid/on-site, employment
  type, seniority; up to five results a call, `offset` 0-5. Its own llms.txt
  calls it "read only, no auth required"; the Claude directory lists it as
  made by ZipRecruiter Inc., sign-in not required.
  <https://www.ziprecruiter.com/partner/documentation/mcp-connector/>,
  <https://api.ziprecruiter.com/mcp/docs>,
  <https://api.ziprecruiter.com/llms.txt>,
  <https://claude.com/connectors/ziprecruiter> *(pages not read verbatim;
  one directory claims OAuth, contradicted by ZipRecruiter's own llms.txt
  and the official listing)*. Launched in ChatGPT on 19 Mar 2026 and in
  Claude on 9 Jun 2026: "View Job Details" takes the person to ZipRecruiter
  to apply <https://www.ziprecruiter.com/blog/chatgpt-app/>,
  <https://www.businesswire.com/news/home/20260609041933/en/>. Its job
  carousel's "Apply on ZipRecruiter" opens the listing with an undocumented
  `auto_apply=1` *(third party)*: a link for the person, not an apply tool.
- **What it allows:** search only. No apply tool, no account, no OAuth, no
  candidate authorization of any kind; applying is finished on ZipRecruiter
  by the person. Nothing documented lets a connected platform apply on the
  candidate's behalf.
- **Partner Integration Toolkit:** Jobs, Questions and Apply Webhook APIs
  for ATSs (ZipRecruiter sends applications made on ZipRecruiter to the
  employer's ATS), keys issued by ZipRecruiter
  <https://www.ziprecruiter.com/partner/documentation/>,
  <https://www.ziprecruiter.com/assets/static/pdf/ziprecruiter-apply-webhook.pdf>.
  Employer side; not ours.
- **Automation terms:** the Terms of Use forbid copying or scraping the
  site by automated means and robots or spiders beyond human request rates,
  and automated programs that extract data <https://www.ziprecruiter.com/terms>
  *(not read verbatim)*.
- **Measured here before:** the connector refused this repository's GitHub
  runner outright (HTTP 403 at its front door) on both tries
  (`feeds.mjs`), which is why it also needs the owner's `ZIPRECRUITER=on`.
- **Permitted for us:** the read-only search, to learn which employers are
  hiring for the person's titles near them; each employer is then resolved
  to its own careers site (`feeds.mjs` -> `resolve.mjs`). Nothing is applied
  to on ZipRecruiter and no ZipRecruiter page is opened.

## Monster

- Monster.com was sold out of Chapter 11 to Bold in 2025 (sale closed)
  <https://www.staffingindustry.com/news/global-daily-news/bold-has-winning-bid-for-careerbuilder-monster-in-bankruptcy-proceeding>.
- **APIs:** Easy Apply ("Apply with Monster") and Easy Apply V2 are partner
  integrations whose key comes from Monster's partner team; job search and
  candidate search need a contract with Monster; Monster "does not implement
  or test integrations"
  <https://partner.monster.com/developers>,
  <https://partner.monster.com/easy-apply-integration-guide>,
  <https://partner.monster.com/apply-with-monster-implementing-V2>,
  <https://partner.monster.com/job-search>. No candidate API, no connector,
  no MCP.
- **Automation terms:** the job seeker terms bind every user of the sites
  <https://www.monster.com/inside/terms-of-use> *(the clause on automated
  access not read verbatim)*. Nothing grants a program the right to apply.
- **Permitted for us:** nothing on Monster itself.

## What the code did before, and what was changed (flagged)

The engine had a full board automation, adapted from an open-source
project, wired into the applier, the scheduler, Settings and the extension:

| Where | What it did | Why it was not permitted | Now |
| --- | --- | --- | --- |
| `major-boards.mjs` via `major-boards.yml` (every 6 h, `watch.yml`) | Signed in to each person's LinkedIn, Indeed and ZipRecruiter account with the saved password or synced cookies, with a stealth script (`applyStealth`, `--disable-blink-features=AutomationControlled`) and humanised typing, and read the boards' search pages | Bots and scraping on all three; automating a person's account; evading bot defences | Runner retired: it prints that it no longer runs. The workflow keeps its schedule and runs `boardpass.mjs` (no browser, no board page) |
| `apply.mjs` board block -> `major-boards-engine.mjs applyBoardJob` | Restored the board session, applied stealth, ran Easy Apply / Indeed Apply / 1-Click Apply with answers, pressed their Submit | Same; and Easy Apply / Indeed Apply are partner products | `boardGate` decides before any page opens; a board met after a redirect hands off; the block is behind `BOARD_FORMS = false` |
| `major-boards-engine.mjs ensureBoardAuth` | Typed the person's board password, read the emailed code | Automating the account | Unreachable |
| Extension `SYNC_SESSIONS` and the popup's "Sync board sessions" | Copied LinkedIn/Indeed/ZipRecruiter cookies into `site_accounts` | Hands the account to automation | Refuses; button and `cookies` permission removed (1.4.1) |
| Extension queue (`applyToJob`, `assist`) | Opened and filled whatever address a posting had, board pages included | Same | A board address goes to the person's list; the by-hand helper opens it for the person and fills nothing |
| Settings `board-logins-card.tsx` (Lovable's) | Asks for LinkedIn, Indeed, ZipRecruiter logins "no browser or extension needed" | Collects credentials for a forbidden use | **Needs Lovable** (prompt below) |

**Proposed removal (owner decision):** delete `major-boards-engine.mjs`,
`major-boards-selectors.mjs`, the `BOARD_FORMS` block in `apply.mjs` and
`src/lib/major-boards.test.ts`, with the unit checks that read their source;
and delete the stored board sign-ins (`boardreport.mjs` prints how many are
still stored). Kept for now so this change is a gate, not a rewrite, and so
the Submit-gate checks on that code keep holding while it exists.

## What this program does with a board posting now

A posting is a board posting by its system (`jobs.ats`), its source, or
either address (`boardroute.mjs boardOfPosting`). Then, in order:

1. **Direct, by an address on record** (`via` `apply_url` / `posting_url`):
   the posting's apply address is the employer's own. The address is put
   first and the posting moves to the employer system's lane (`systemOf`:
   Workday, Greenhouse, Lever, Ashby, iCIMS, ...; the general form-filler for
   an employer's own careers page).
2. **Direct, by a redirect we hold** (`redirect_param`): a board's "apply on
   company site" redirect carries the employer address in a parameter (`url`,
   `dest`, `target`, ...). It is decoded from the address we already have,
   twice nested at most, http(s) only, never a board again. The board is
   never asked.
3. **Direct, by the employer's own feed** (`employer_posting`): the same
   role (employer, role and place, as `samejob.mjs` reads them; a place left
   blank or "Remote" matches) was already read from the employer's own
   portal. The board posting is set aside as the same role; the employer's
   posting is the one applied to.
4. **Pending:** the employer is watched or waiting to be resolved, and the
   posting is under 48 hours old and not yet queued.
5. **Hand-off:** a queued posting with none of the above goes to the
   person's "apply yourself" list: `jobs.status` `needs_help`,
   `help_reason` `apply_yourself`, the note saying why, and a
   `board_routes.handoff` record:
   - `open_url`: the posting, one click to open, for the person;
   - `resume`: `tailored` (written for this posting), `on file`, or `none`;
   - `ready`: question and answer pairs from **verified sources only** —
     name, email, phone, city, state and links as the person typed them; a
     default fact (work authorisation, sponsorship, 18+, start date,
     relocation) only where they confirmed it or what they said implies it
     (`factgate.mjs factClass`); their own saved answers
     (`answers.provenance = 'person'`, confirmed, not generated). Never a
     model's answer, a rule's, one about another employer, a
     self-identification, criminal, termination, prior-employment,
     conflict, clearance, family or date-of-birth question;
   - `to_answer`: the default facts left for them.

Answers on the direct route come from the same stack, because it is the
existing engine applying on the employer's form: verified profile
(`factgate.mjs`), resume, answer memory, with everything else the person's.

## Operational functionality per board

| Board | Works now | Hand-off only | Not permitted (not done) |
| --- | --- | --- | --- |
| LinkedIn | A posting that reaches us with the employer's address (on it, or in a redirect we hold), or whose role the employer's own feed gave us, is applied to on the employer's site | Easy Apply postings; any posting with no employer address on record | Signing in, sessions, reading LinkedIn pages, Easy Apply, searching LinkedIn |
| Indeed | Same as LinkedIn | Indeed Apply postings; any with no employer address | Signing in, sessions, reading Indeed pages, Indeed Apply, Indeed's connector (not ours to use) |
| ZipRecruiter | Same, plus the read-only search to learn employers (both switches on; the endpoint refused the runner when last tried) | 1-Click / Quick Apply postings; any with no employer address | Signing in, sessions, reading ZipRecruiter pages, 1-Click Apply, applying through the connector (it has no such tool) |
| Monster | Same as LinkedIn | Monster Apply postings; any with no employer address | Signing in, reading Monster pages, Easy Apply (partner product) |

How many board postings reach us at all: since the board search was
retired, only those that arrive by other routes (an aggregator feed, the
person adding one, an employer link that leads to a board) and those already
on record. `boardreport.mjs` counts them.

## The switch

ZipRecruiter's search runs for a person only when **both** are on: the
person's own (`ziprecruiter` among `search_config.sources`, off by default:
the column's default does not include it) and the owner's `ZIPRECRUITER=on`
for the runner. Labelled truthfully: it searches and learns employers; it
never applies on ZipRecruiter.

## Measure

`node forusers.mjs boardreport.mjs` (the last step of `verify.yml`), per
person, 30 days: board postings found by board; reaching the employer's own
application, by how; applied that way; on the apply-yourself list and how
many the person opened; waiting; neither yet; and sent on the board's own
page by the retired automation. Before migration 20261130110000 is
published it reads the route from each posting's own record. Counts only.
