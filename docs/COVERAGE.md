# Recruitment systems: what is recognised, read and applied on

The table below is written by `coverage.mjs` from the code and from
evidence, not by hand. `node coverage.mjs write` rewrites it;
`node coverage.mjs check` (run by `unit.mjs`) fails when it is not what the
code says.

Three tiers, each needing more than the one before:

1. **Recognised only**: `atsid.mjs` names the system on an employer's page
   or from an address. Nothing of it is read.
2. **Working reader**: a program here reads the system's postings. The
   table names it, says what it reads, and what shows it works: a made-up
   answer it is checked against (`loadtest/discover/sys-<name>.*`), unit
   checks that load it, and postings found in production. A reader with no
   posting found in production is marked "not yet seen working in
   production": it is written and checked, and has not read a real site.
3. **Working application workflow**: an application has gone through on
   the system: a `selftest.mjs` form of the system's on which the engine's
   application is sent, or applications sent in production. A selftest form
   whose right ending is the person's (a sign-in set out for them, an
   account recovery) is counted apart and does not make a system tier 3.

What the columns do not say: a tier 3 system is not one where every
application goes through. Production numbers show how many were tried,
sent and confirmed; the reasons the rest stopped are `platforms.mjs`'s and
`attempts.mjs`'s to report.

The production numbers are a dated copy of a public verify run
(`docs/coverage-evidence.json` names it). The last step of `verify.yml`
runs `coverage.mjs` for each person and prints the same per tier from
their rows as they stand that day.

<!-- coverage:begin (written by coverage.mjs; do not edit by hand) -->
74 systems: 11 with a working application workflow, 17 with a reader and no application proven (7 of them seen finding postings in production, 10 checked against made-up answers only), 46 recognised only.

Production numbers: the public log of verify.yml run 46312237822 (platforms.mjs: postings by when found, per hiring system), as of 2026-11-29T21:27Z, 2 people together, 30 days. A reader or a path with no production number has not been seen working in production.

| System | Mostly run by | Tier | Reader | What it reads, or why it is not read | Reader evidence | Application path | Application evidence |
|---|---|---|---|---|---|---|---|
| workday | ats | 3 working application | `quick.mjs` | its public list of postings | unit checks load it; production: 5649 found | `apply.mjs`: 12 function(s) of its own (`workdayPhoneHeldWithCode`, `workdayPhoneHeldNotOwn`, `workdayWorkHistory`, …) | selftest: 12 form(s) sent; selftest: 4 form(s) that end with the person, not a send; production: 323 tried, 168 sent, 122 confirmed |
| greenhouse | ats | 3 working application | `quick.mjs` | its public list of postings | unit checks load it; production: 1770 found | `apply.mjs`: 2 function(s) of its own (`greenhouseBoard`, `greenhouseHosted`) | selftest: 3 form(s) sent; selftest: 4 form(s) that end with the person, not a send; production: 86 tried, 58 sent, 39 confirmed |
| oracle | ats | 3 working application | `oracle.mjs` | its public list of postings | production: 305 found | `apply.mjs`: 12 function(s) of its own (`oracleChoose`, `oracleProbe`, `oracleSelfId`, …) | selftest: 1 form(s) sent; production: 22 tried, 12 sent, 6 confirmed |
| eightfold | ats | 3 working application | `boards.mjs` | its public list of postings | unit checks load it; production: 82 found | the general form engine (`apply.mjs`, `formkit.mjs`) | production: 22 tried, 6 sent, 6 confirmed |
| successfactors | ats | 3 working application | `successfactors.mjs` | its public list of postings | unit checks load it; production: 101 found | `apply.mjs`: 1 function(s) of its own (`successFactorsAccount`) | selftest: 1 form(s) sent; production: 15 tried, 3 sent, 1 confirmed |
| no system named (the employer's own form) | any | 3 working application | `jobposting.mjs, discover.mjs` | the employer's own pages: their map and JobPosting data | fixture `alpha-careers.html`, `alpha-job-10421.html`, `alpha-jobs-sitemap.xml`; unit checks load it; production: 158 found | the general form engine (`apply.mjs`, `formkit.mjs`) | selftest: 3 form(s) sent; selftest: 1 form(s) that end with the person, not a send; production: 17 tried, 2 sent, 0 confirmed |
| ashby | ats | 3 working application | `quick.mjs` | its public list of postings | unit checks load it; production: 869 found | the general form engine (`apply.mjs`, `formkit.mjs`) | selftest: 6 form(s) sent; selftest: 4 form(s) that end with the person, not a send; production: 3 tried, 1 sent, 0 confirmed |
| lever | ats | 3 working application | `quick.mjs` | its public list of postings | unit checks load it; production: 114 found | the general form engine (`apply.mjs`, `formkit.mjs`) | selftest: 2 form(s) sent; production: 1 tried, 0 sent, 0 confirmed |
| icims | ats | 3 working application | `icims.mjs` | its public list of postings | production: 44 found | `apply.mjs`: 1 function(s) of its own (`icimsDoor`) | selftest: 1 form(s) sent; selftest: 1 form(s) that end with the person, not a send; production: 6 tried, 0 sent, 0 confirmed |
| pinpoint | ats | 3 working application | `boards.mjs` | its public list of postings | unit checks load it; production: 13 found | the general form engine (`apply.mjs`, `formkit.mjs`) | selftest: 2 form(s) sent; selftest: 2 form(s) that end with the person, not a send; production: 1 tried, 0 sent, 0 confirmed |
| paylocity | ats | 3 working application | `boards.mjs` | its public list of postings | unit checks load it; production: none yet | the general form engine (`apply.mjs`, `formkit.mjs`) | selftest: 8 form(s) sent; selftest: 5 form(s) that end with the person, not a send; production: none yet |
| smartrecruiters | ats | 2 working reader | `smartrecruiters.mjs` | its public list of postings | unit checks load it; production: 300 found | the general form engine (`apply.mjs`, `formkit.mjs`) | production: 2 tried, 0 sent, 0 confirmed |
| jobvite | ats | 2 working reader | `boards.mjs` | its public list of postings | unit checks load it; production: 47 found | none proven | production: 0 tried, 0 sent, 0 confirmed |
| ukg | ats | 2 working reader | `ukg.mjs` | its public list of postings | production: 38 found | `apply.mjs`: 1 function(s) of its own (`ukgAccount`) | selftest: 10 form(s) that end with the person, not a send; production: 11 tried, 0 sent, 0 confirmed |
| bamboohr | ats | 2 working reader | `boards.mjs` | its public list of postings | unit checks load it; production: 26 found | the general form engine (`apply.mjs`, `formkit.mjs`) | production: 9 tried, 0 sent, 0 confirmed |
| workable | ats | 2 working reader | `sweep` | its public list of postings | production: 20 found | none proven | production: 0 tried, 0 sent, 0 confirmed |
| adp | ats | 2 working reader | `adp.mjs` | its public list of postings | production: 18 found | `apply.mjs`: 3 function(s) of its own (`adpVerify`, `adpAlias`, `adpSignInWall`) | selftest: 1 form(s) that end with the person, not a send; production: 1 tried, 0 sent, 0 confirmed |
| jazzhr | ats | 2 working reader | `boards.mjs` | its public list of postings | unit checks load it; production: 12 found | the general form engine (`apply.mjs`, `formkit.mjs`) | production: 3 tried, 0 sent, 0 confirmed |
| breezy | ats | 2 reader, not yet seen working in production | `sysread.mjs` | the board's public list of positions (counts as employer system) | fixture `sys-breezy-posting.html`, `sys-breezy.json`; unit checks load it; production: none yet | none proven | production: none yet |
| bullhorn | staffing | 2 reader, not yet seen working in production | `sysread.mjs` | the public job list its own career portal is drawn from (counts as staffing) | fixture `sys-bullhorn-app.json`, `sys-bullhorn.json`; unit checks load it; production: none yet | none proven | production: none yet |
| jibe | ats | 2 reader, not yet seen working in production | `sysread.mjs` | the career site's public list of jobs (counts as employer system) | fixture `sys-jibe.json`; unit checks load it; production: none yet | none proven | production: none yet |
| jobdiva | staffing | 2 reader, not yet seen working in production | `sysread.mjs` | the portal's own RSS feed of its newest jobs (counts as staffing) | fixture `sys-jobdiva.rss`; unit checks load it; production: none yet | none proven | production: none yet |
| peopleadmin | edu | 2 reader, not yet seen working in production | `sysread.mjs` | the Atom feed of postings each site publishes (counts as education) | fixture `sys-peopleadmin-posting.html`, `sys-peopleadmin.atom`; unit checks load it; production: none yet | none proven | production: none yet |
| personio | ats | 2 reader, not yet seen working in production | `sysread.mjs` | the employer's public XML feed of positions (counts as employer system) | fixture `sys-personio.xml`; unit checks load it; production: none yet | none proven | production: none yet |
| recruitee | ats | 2 reader, not yet seen working in production | `boards.mjs` | its public list of postings | unit checks load it; production: none yet | none proven | production: none yet |
| taleo | ats | 2 reader, not yet seen working in production | `sysread.mjs` | the career site's RSS feed, business edition only (counts as employer system); enterprise: a career section's list answers only inside the session its page opens | fixture `sys-taleo.rss`; unit checks load it; production: none yet | none proven | production: none yet |
| teamtailor | ats | 2 reader, not yet seen working in production | `boards.mjs` | its public list of postings | unit checks load it; production: none yet | none proven | production: none yet |
| usajobs | gov | 2 reader, not yet seen working in production | `usajobs.mjs` | its public list of postings | unit checks load it; production: none yet | none proven | production: none yet |
| applicantpro | ats | 1 recognised only | none | named only | none | none proven | production: none yet |
| applicantstack | ats | 1 recognised only | none | named only | none | none proven | production: none yet |
| applitrack | edu | 1 recognised only | none | its pages are written by script, not published as data | none | none proven | production: none yet |
| avature | ats | 1 recognised only | none | its feed is cut to twenty postings with no text | none | none proven | production: none yet |
| avionte | staffing | 1 recognised only | none | a feed for each firm (buildjobs_rss): a person adds it as a source | none | none proven | production: none yet |
| brassring | ats | 1 recognised only | none | its list answers only inside the session its page opens | none | none proven | production: none yet |
| cats | ats | 1 recognised only | none | named only | none | none proven | production: none yet |
| ceipal | staffing | 1 recognised only | none | named only | none | none proven | production: none yet |
| clearcompany | ats | 1 recognised only | none | named only | none | none proven | production: none yet |
| clinch | ats | 1 recognised only | none | read as the employer's own site: its map and JobPosting data | none | none proven | production: none yet |
| comeet | ats | 1 recognised only | none | named only | none | none proven | production: none yet |
| cornerstone | ats | 1 recognised only | none | its list is behind a token the page mints for the visit | none | none proven | production: none yet |
| crelate | staffing | 1 recognised only | none | named only | none | none proven | production: none yet |
| dayforce | ats | 1 recognised only | none | its list is behind a token the page mints for the visit | none | none proven | production: none yet |
| dover | ats | 1 recognised only | none | named only | none | none proven | production: none yet |
| fountain | hourly | 1 recognised only | none | named only | none | none proven | production: none yet |
| freshteam | ats | 1 recognised only | none | named only | none | none proven | production: none yet |
| gem | ats | 1 recognised only | none | named only | none | none proven | production: none yet |
| harri | hourly | 1 recognised only | none | named only | none | none proven | production: none yet |
| healthcaresource | health | 1 recognised only | none | its list is the page's own request; no published feed | none | none proven | production: none yet |
| hirebridge | ats | 1 recognised only | none | named only | none | none proven | production: none yet |
| hireology | hourly | 1 recognised only | none | named only | none | none proven | production: none yet |
| infor | health | 1 recognised only | none | its list is a form posted back inside a session | none | none proven | production: none yet |
| interfolio | edu | 1 recognised only | none | no public list of an institution's openings | none | none proven | production: none yet |
| interview exchange | edu | 1 recognised only | none | named only | none | none proven | production: none yet |
| isolved | ats | 1 recognised only | none | named only | none | none proven | production: none yet |
| jobaps | gov | 1 recognised only | none | named only | none | none proven | production: none yet |
| neogov | gov | 1 recognised only | none | never read: its terms forbid programs | none | none proven | production: none yet |
| pageup | edu | 1 recognised only | none | its list is the page's own request; no published feed | none | none proven | production: none yet |
| paradox | hourly | 1 recognised only | none | named only | none | none proven | production: none yet |
| paycom | ats | 1 recognised only | none | its list is behind a token the page mints for the visit | none | none proven | production: none yet |
| paycor | ats | 1 recognised only | none | named only | none | none proven | production: none yet |
| peoplefluent | ats | 1 recognised only | none | named only | none | none proven | production: none yet |
| peoplesoft | ats | 1 recognised only | none | its list is a form posted back inside a session | none | none proven | production: none yet |
| phenom | ats | 1 recognised only | none | read as the employer's own site: its map, its JobPosting data and the openings its own page carries (discofocus.mjs) | none | none proven | production: none yet |
| radancy | ats | 1 recognised only | none | read as the employer's own site: its map and JobPosting data | none | none proven | production: none yet |
| rippling | ats | 1 recognised only | none | its public list carries no date a posting went up | none | none proven | production: none yet |
| selectminds | ats | 1 recognised only | none | named only | none | none proven | production: none yet |
| symphony talent | ats | 1 recognised only | none | read as the employer's own site: its map and JobPosting data | none | none proven | production: none yet |
| tal.net | ats | 1 recognised only | none | named only | none | none proven | production: none yet |
| talentreef | hourly | 1 recognised only | none | named only | none | none proven | production: none yet |
| tempworks | staffing | 1 recognised only | none | named only | none | none proven | production: none yet |
| trakstar | ats | 1 recognised only | none | its public list carries no date a posting went up | none | none proven | production: none yet |
| workday (sign-in only) | ats | 1 recognised only | none | named only | none | none proven | production: none yet |
| workstream | hourly | 1 recognised only | none | named only | none | none proven | production: none yet |
| zoho recruit | ats | 1 recognised only | none | named only | none | none proven | production: none yet |
<!-- coverage:end -->
