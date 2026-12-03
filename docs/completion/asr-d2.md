# Employer-direct discovery (asr/d2): completion tracker

Branch `asr/d2` from main dcf488b2. Status words: built / tested (isolated)
/ on main / published / proven in production. Synthetic is never
production. No migration.

## Baseline (production logs, counts only; read by the coordinator's brief)

- natcat 47045721364: unsupported-platform losses NJ 670, of which "own
  page, no system recognised" 387; remote 2,030, of which 1,678.
- jobposting.yml 47038154793: JobPosting found on 2 of 104 sites, saved 0;
  45 of the 104 needed a browser.

## Items

| # | Item | Acceptance | Status | Evidence |
|---|---|---|---|---|
| 1 | Employer-direct discovery for unrecognised career pages | permitted public sources only (JobPosting JSON-LD and microdata, sitemaps with lastmod, RSS/Atom, career links followed to lists, embedded ATS widgets routed to existing readers, apply-URL resolver); robots, terms, identifying UA, rate limits; zero cost; measured on recorded fixtures by method | tested (isolated) | `empdirect.mjs` (widgetsIn, microdataPostings, careerLink, applyRoute), hooked in `discover.mjs` `readSite` (inside the robots gate; `DISCOVER_EMPDIRECT=false` off) and `jobposting.mjs` (robots + terms before every plain and browser page and after redirects; identifying UA, `JOBPOSTING_UA=browser` restores; microdata; widgets counted). Fixtures `loadtest/empdirect/` (20 made-up employers of the class), `measure.mjs` through `discoverRound`: sites yielding 8 -> 15 of 20; postings read 3 -> 8, eligible 2 -> 6, qualified unique 2 -> 6, additional and eligible 2 -> 6; handed to existing readers 5 -> 9; own apply route 3; robots violations 0. Synthetic: method coverage, not production shares (DISCOVERY.md "Employer-direct"). unit 1503/1503 |
| 2 | Every filter preserved | eligibility, distance, salary, type, exclusions, samejob duplicates unchanged | tested (isolated) | the new postings enter `discoverRound` before `normalizePosting`/`eligible`/`mergeSame`/`holderOf`, unchanged; fixture: an Austin posting set aside (too far), the existing discover checks (two webs, 1495 before) unchanged; two postings on one page are kept apart only by their own links, and the page's Apply link is used only where the page carries one posting (else samejob would merge them: found and fixed in measurement) |
| 3 | Owner instructions for ZipRecruiter, Adzuna, Jooble, USAJOBS | exact secret/variable names the workflows read, free sign-up, copy-paste commands, the log line that proves each | done (docs) | `docs/FEEDS-ENABLE.md`; names checked against `feeds.yml` (`vars.ZIPRECRUITER`, `secrets.ADZUNA_APP_ID`, `secrets.ADZUNA_APP_KEY`, `secrets.JOOBLE_KEY`), `usajobs.yml` (`secrets.USAJOBS_KEY`, `secrets.USAJOBS_EMAIL`); log lines checked against `feeds.mjs` (skip line, summary `bySource`, `errors:`, zip outcome line) and `usajobs.mjs` (`result:` tally, no-key line); the person's tick against `search-essentials.tsx` (`/advanced`, sources) |
| 4 | Per-platform status for Indeed, LinkedIn, ZipRecruiter, Monster | native integration and employer-direct alternative in separate columns, never conflated | done (docs) | `docs/BOARDS.md` "Status per platform" |

## Owner actions

All four in `docs/FEEDS-ENABLE.md`. None set by any agent.

## Changes that can lower reading or sending

- `jobposting.mjs` now asks robots.txt and terms.mjs before every page
  (it asked neither before), and sends an identifying User-Agent instead of
  a desktop Chrome string. A site that forbids `applynow`, or answers the
  identifying agent differently, is no longer read there. Its new line
  prints "not read: robots forbade R". Restores: `JOBPOSTING_UA=browser`
  (the agent string only; robots stays, it is a rule, not a switch).
  Before: 2 of 104 sites gave data, 0 saved (47038154793).
- `DISCOVER_EMPDIRECT=false` returns discover to its earlier reading at once.

## Review

`code-review` (medium) on the branch diff: 10 findings (7 important, 3 nits), all fixed:
microdata fields taken from nested items (employer url, org name) -> only the
posting's own props (depth 0) and each nested item's own; the last posting
read to the end of the page -> each posting bounded to its own element;
salary text "$18.50" as NaN -> parsed amounts; Workday lower-case locale
taken as the site -> rejected; a page-wide "Apply" link used for a posting
listed on another page -> only on the posting's own page, menus, header and
footer stripped; regions shifted across places -> grouped per place;
`DISCOVER_EMPDIRECT=false` still labelled methods -> one switch in both
places; widget counted when not used -> only the widget addresses passed;
jobposting redirects fetched before robots -> each hop asked first
(`redirect: "manual"`); dead code in measure.mjs removed. New unit checks
for each (unit 1505/1505).

## Measured before/after

| | Before (synthetic, off) | After (synthetic, on) | Production before | Production after |
|---|---|---|---|---|
| fixture sites yielding | 8/20 | 15/20 | | |
| fixture eligible / qualified unique / additional and eligible | 2 / 2 / 2 | 6 / 6 / 6 | | |
| natcat "own page, no system recognised" (NJ; remote) | | | 387 of 671 unsupported; 1,732 of 2,117 (47086194735, `apply=false cold_in=true`, main d0bcca9) | after merge, same inputs; moves only once handed-on boards are read and the resolver's notes change |
| discover employer_site, person 1 / person 2 | | | sites "nothing listed" 24 / 48; "its address not on the page" 1 / 0; postings read 54 / 81; eligible 2 / 10; qualified 2 / 5; additional and eligible 1 / 0; would hand on 1 / 0 (47086199185, `mode=report`) | after merge: same, plus the `employer-direct:` line |
| jobposting | | | 108 sites, JobPosting on 2, wanted 0 and 1, saved 0, 45 needed a browser (47086203249, `apply=false`) | after merge: same, plus `employer-direct by method:` (robots forbade R, microdata, widgets) |

## Platforms and reference repositories (assigned 3 Dec, ~10:55)

| # | Item | Acceptance | Status | Evidence |
|---|---|---|---|---|
| 5 | Indeed, ZipRecruiter official MCP: may the backend call it? | official docs and terms read and quoted; build only if permitted | done (research) | docs/PLATFORMS-2026-12-03.md. Indeed: "available only for Claude Connector" (docs.indeed.com/mcp, indexed); not buildable. ZipRecruiter: no end-user OAuth (indexed); already built as zipmcp.mjs, off by owner switch |
| 6 | LinkedIn, Monster authorized discovery | any authorized source | done (research): none open | LinkedIn Job Posting API "not accepting new partnerships"; Monster search API partner-only |
| 7 | Eight reference repositories | license, reusable parts, what was taken | done (research) | table in docs/PLATFORMS-2026-12-03.md; nothing copied; openapply boards.json (MIT, 8,712 boards) proposed for an owner decision; Ashby form notes relayed to UNLOCK via the coordinator |

Official pages could not be fetched from this session (hosts outside the
allowed network): quotes are marked as search-engine-indexed text, never
as read pages.

## Seed boards (owner adopted openapply's list, 3 Dec)

| # | Item | Acceptance | Status | Evidence |
|---|---|---|---|---|
| 8 | Seed source from openapply data/boards.json | MIT notices kept; report-only overlap count by system; insertion behind a switch (default on), 200 a run; only systems our readers take; filters and samejob unchanged | tested (isolated) | `seedboards.mjs`, `data/seedboards.json` (8,690 boards), `data/seedboards-NOTICE.txt`; hooked in `feeds.mjs` before its employers' write (owner's round, `memberActAs`); rows marked `#seed:openapply` in careers_url for undo; cap at most 400 (quick's back-read); `apply.mjs` Greenhouse board lookup paged (minimal hunk in UNLOCK's file). code-review (medium): 2 important, 6 nits, 1 pre-existing (panel sweep reads 1,000 companies rows: Lovable's file, not changed): all others fixed; `feeds.yml` env `SEED_BOARDS`, `SEED_BOARDS_CAP`. unit: list as adopted, plan (known in any case and switched off never re-added, most openings first, cap, Workday only with its site, Recruitee left out), run (report writes nothing, save adds to the cap, one refused is only that one, off switch, member round skipped, unset cap = 200). unit 1508/1508 |

Production slot (after merge; ref main): `feeds.yml` `apply=false`,
about 3 min, reads the owner's `companies` (about 10,000 rows) as well as
what it reads now, writes nothing. Read `seed boards (openapply list,
MIT): by system {...}; new N; report only: would add 200`. The first
scheduled feeds run after merge adds 200; then `quick.yml` scheduled runs
print "quick: N board(s) new to the catalogue, read back" and their
relevant/saved counts; `verify.yml` (coverage.mjs per system) shows found,
tried, sent for greenhouse/lever/ashby over the following day.
