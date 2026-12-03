# Discovery beyond the known hiring systems

`discover.mjs`, started by `discover.yml` every six hours from `watch.yml`,
once for each person. What it reads, the rules it keeps, how it decides
whether to save, what it measures, and what has and has not been seen in
production. The table of every recruitment system by tier is
`docs/COVERAGE.md`.

## What is read, by kind of source

| Kind | What | Read by |
|---|---|---|
| `employer_site` | An employer's own careers site: its page (followed to where it answers from), the list one press further in where the page is only a landing page, its maps (those its robots file names, the usual one, and where a map of maps names none for jobs its newest two; the employer's own careers or jobs address where its page links to one), the JobPosting data on each posting's page, and a feed of openings the page itself offers | `discover.mjs` `readSite` |
| `employer_system` | The employer's hiring system, where the system publishes its list: Taleo Business Edition (RSS), Breezy (public list), Jibe career sites (public list), Personio (XML feed) | `sysread.mjs` |
| `education` | Universities and public bodies on PeopleAdmin: the Atom feed every site publishes, each wanted posting completed from its own page's labelled rows | `sysread.mjs` |
| `staffing` | Staffing firms: Bullhorn's public job list (the one its own open-source career portal is drawn from), JobDiva's portal RSS feed | `sysread.mjs` |
| `government` | A county's, city's or state's feed a person adds (RSS, Atom, XML, JSON), and open-data portals' job rows, asked newest first | `discover.mjs` `readFeed` |
| `association`, `board`, `feed` | Feeds a person adds from an association or a niche board | `discover.mjs` `readFeed` |
| `health` | A hospital's own feed a person adds (a kind a person can name once migration `20261130190000` is published) | `discover.mjs` `readFeed` |

Which employers: each run takes forty of the employers nothing could place
(1,975 on 29 Nov), a different forty each time, half of them from those
found near somebody; and, every run, the list of each site already found to
be on a system that publishes one (one request each, "only if changed", up
to sixty), so a new posting there is met within six hours and not when the
employer's turn comes round again.

A source a person adds whose address is a known system's (a JobDiva portal,
a Breezy board) is read by that system's own reader. An entry of any list
that names no place, or carries too little text to judge, is completed from
its own page: its JobPosting data, else its labelled rows, else the text of
the page's own main part.

No model is asked anything. Federal postings are `usajobs.mjs`'s (the
official API).

## What is never read, and why

`terms.mjs` lists hosts no program of ours reads, whatever a robots file
allows and whoever adds the address:

- **NEOGOV** (`governmentjobs.com`, `schooljobs.com`). Its terms of use
  forbid any "page-scrape", "robot", "spider" or other automatic device or
  process to access, acquire, copy or monitor any portion of the services,
  and versions of them name the public career pages under
  `governmentjobs.com/careers` expressly. Its per-agency RSS feed
  (`SearchEngine/JobsFeed`) is part of the same services and is not read
  either. Read on 29 Nov 2026 through a search engine's copy of the terms
  pages: the build machine could not reach the site, so someone should read
  the live terms before this entry is ever removed. A government employer
  on NEOGOV is reached by the person themselves.
- The four major job boards (`boardroute.mjs`, `docs/BOARDS.md`) and
  Glassdoor; any search engine's result pages; and CareerBuilder and
  SimplyHired, whose terms were not read here and which are left unread on
  the safe side of not knowing.

Systems that are named and not read, each with its reason, are
`sysread.mjs`'s `NOT_READ` (shown in `docs/COVERAGE.md`): most answer only
inside the session their own page opens (PeopleSoft, BrassRing, Taleo
enterprise career sections, PageUp, Dayforce, Paycom, Cornerstone, Infor),
which is not a list published to be read. Avionté publishes an RSS feed per
firm: a person adds it as a source. Avature's feed is cut to twenty
postings with no text. Interfolio has no public list of an institution's
openings.

## The rules a round keeps

1. Never a host in `terms.mjs`.
2. Each site's robots file before anything else of it (RFC 9309: the
   longest rule decides, no file allows all, a file that cannot be had
   allows nothing for the run), its Crawl-delay kept to.
3. An answer that points to another address is followed one step at a
   time, and each step's site is asked for its own robots file first.
4. A refusal (401, 403) is not read past: nothing more is asked of that
   site in the run.
5. At most two requests at once to a host, a second apart; a host that
   asks to wait is waited for or left.
6. Budgets, printed by every run: 1,200 requests a run
   (`DISCOVER_REQUESTS`), 30 to any one host (`DISCOVER_PER_HOST`), 80 MB
   from sites (`DISCOVER_KB`). What is left unasked over a budget is
   counted, not dropped silently.
7. Maps, lists and feeds are asked "only if changed". What one person's
   round was told by a site is kept, sealed, for the next person's round
   in the same run, so a site is asked once for everyone.
8. A posting's page is fetched only where its list entry could be wanted
   (title, age, place), newest first, and the queue does not already hold
   it.
9. An address met in somebody's feed or page is followed only to a public
   site: never a number for an address, the machine itself, or a name that
   means something only inside a network.

Every request leaves through one function, which checks the address a
second time against the robots file it was allowed by. That count
(`violations`) is recorded with every round and must be 0.

## Whether a run saves: the gate

`discogate.mjs`. Each run reads its own last rounds from `discovery_rounds`
and judges each kind of source apart.

A kind **starts** saving only when its report rounds show all of:

- at least two report rounds, the newest within 36 hours;
- at least one posting eligible for the person across them;
- no reader stopped by an error, and no run recorded as stopped;
- no address asked that a robots file forbade, robots files consulted,
  never more than two requests at once to a host;
- failures (no answer, a server's error, a list that could not be read)
  at most 25% of what was asked, and answers asking it to slow down at
  most 10%.

A kind that is saving **goes on** while its rounds stay sound, and goes
back to reporting when they do not. A kind that changes between reporting
and saving starts over, so a report-only round never hides a posting from
the first saving round.

Three settings, in this order:

| Setting | Where | Effect |
|---|---|---|
| A run started by hand | `discover.yml`, input `mode` | `report` saves nothing; `save` saves for every kind (the owner's own act) |
| The off switch | repository variable `DISCOVER_SAVE` = `false` | every run reports only |
| The shipped default | `discogate.mjs`: `export const WHEN_VALIDATED = "save";` | `"report"`: the gate's answer is printed and nothing is saved. `"save"`: a kind that passes the gate saves |

**The one line that turns saving on** is that constant in `discogate.mjs`.
It was changed to `"save"` on 30 Nov 2026, after the security migration was
published and verified. A kind still saves only after its own two sound
report rounds with something eligible in them. The first report-only round
on this code (run 46330021903, 30 Nov 00:37 UTC) kept every rule (0 robots
violations, 181 requests of 1,200) and read 22 postings from 40 sites, 12
of them additional, 0 eligible: so nothing saves yet, and nothing will
until a round finds a posting the person could want.

## What is measured: additional postings

`additional.mjs`. A posting counts as additional only where no other
source holds the same job:

- the person's queue holds it from another source: by its one address
  (tracking parameters, `www.`, fragments and trailing slashes removed), by
  its own number at the same employer, or as the same role at the same
  employer in the same place;
- or its address is on a board a known-system reader reads for the person
  (their list of boards, or an employer the resolver placed on a system
  with a reader). That reader brings it in itself; discovery does not save
  it;
- or discovery saved it on an earlier round (ours already);
- or it is the less direct copy of a job read twice in one round.

Each additional posting is counted once, on the round that first met it.

`discoreport.mjs` (a step of `verify.yml`) prints, per kind of source:
found, another source's already, the same job twice in a round, ours from
an earlier round, additional, additional and eligible; then from the
queue's own rows what became of what was saved: saved, scored, additional
and qualified (at or above the person's bar), applied, confirmed. It also
prints where each site's reading ended, what each kind asked and how it
fared, the rules each run kept, each kind's standing at the gate, and what
the next scheduled run will do.

## Production evidence, 29 Nov 2026 (public Actions logs)

One discovery run existed when this was written: `discover.yml` run
46309676730, 21:00 UTC, on commit 19fa1cc, report-only, two people.

| | person 1 | person 2 |
|---|---|---|
| ended | no error, counts recorded | no error, counts recorded |
| sites / feeds | 40 / 0 | 40 / 0 |
| requests | 96 | 98 |
| answered "not modified" | 0 (first run) | 0 (the same sites asked again) |
| asked to wait (429, 503) | 0 | 0 |
| refused (401, 403) | 2 | 2 |
| errors as then counted (404s included) | 11 | 12 |
| most at once to a host | 1 | 1 |
| robots files read / addresses left unasked | 34 / 14 | 34 / 12 |
| waited for Crawl-delay | 5.1 s | 5.0 s |
| pages fetched | 27 | 27 |
| listed, set aside before a fetch, eligible, merged, held, qualified | 0, 0, 0, 0, 0, 0 | 0, 0, 0, 0, 0, 0 |
| systems named / unfamiliar hosts | 0 / 0 | 0 / 0 |
| from sites / from the database | 5.9 MB / 1.46 MB | 5.9 MB / 1.81 MB |
| time | 117 s | 148 s |

It ran, kept to robots and to one request at a time, and found nothing:
no posting listed from forty employers' sites. By the gate this round does
not pass (nothing eligible, and it carries no audit), so nothing would be
saved on its evidence, whatever the switch says.

`verify.yml` run 46312237822 (21:27 UTC), step `discoreport.mjs`: 1,975
unplaced employers: nothing recognised 974, refused the resolver's visit
674, on a named system 210, too slow 57, board empty 40, not the
employer's board 20. On a named system: adp 67, ukg 50, taleo 28,
dayforce 20, avature 14, greenhouse 13, brassring 10, jobvite 10,
paylocity 7, neogov 3, cornerstone 3, lever 1, workday 1, breezy 1,
rippling 1.

The quick reader (`quick.yml`), seven hourly runs 15:30 to 21:30 UTC:
3,836 requests, 1,060 conditional, 953 answered "not modified" (25% of all
requests, 90% of those that could be conditional: Workday's lists take no
validators), 0 asked to wait, 0 refused, 6 errors, 56 postings saved. Its
counts were first recorded in `discovery_sweeps` by the 21:30 run; the six
before it printed "not recorded (the table is not there yet, or refused)".
`discospeed.mjs` therefore had no quick-reader rows at 21:27, and its
per-system figures there are the queue's own (posted to found), not the
quick reader's samples.

### What that run showed wrong, and what was changed

The first seven rows were seen in the log; the last two were found reading
the code against it.

| Seen | Cause | Change |
|---|---|---|
| 0 listed from 40 sites, with nothing to say why | Not known from the log. Likely, from reading the code beside `jobposting.mjs`, which does find postings among the same employers: the reader stopped at the landing page and at maps named for jobs, and resolved links against the address asked, not the one answered from | The list one press further in (`listLink`, as `jobposting.mjs` does), redirects followed with the answering address as the base, a map of maps' newest two where none is named for jobs, the employer's own careers address named on its page. Whether that finds postings in production is not yet known: each site's reading now ends in a counted reason (`sites`), so the next run says |
| The second person asked the same 40 sites again | Each person's round was its own | One site's answers are kept for the run and given to the next person's round |
| "errors 11" where the reader's own count of failed pages was 2 | The client counts every answer that is not a success as an error, a 404 for a map or a robots file included; the log could not say how many of the other 9 were only that | "Not there" (404, 410) is counted apart; failures are what is left |
| "forbidden 14" could not be told apart | A robots rule and a robots file that could not be had were one count | `unreachable` is counted apart |
| 1.5 to 1.8 MB from the database per person per run (3.3% and 4.1% of the free 5 GB a month each, as the run itself reckoned: more than the whole allowance at 30 people reading as much) | All 1,975 employers and sixty days of the queue read every run | Only the rows a run reads are asked for; the queue is kept as hashes and only what is new is read |
| "unemployer-090d8 hosts" in the log | An employer whose name is part of the word "unfamiliar" was struck out inside it | A one-word name is struck out only as a word (`quiet.mjs`) |
| The quick reader's count for one system read "employer-7aefa" | Most likely an employer on file named exactly as a hiring system (the only way `quiet.mjs` turns a system's name into an alias) | Such a name is not struck out (`quiet.mjs`) |
| A redirect's target was fetched without its own robots file being asked | Redirects were followed by the client | Followed one step at a time through the gate |
| The request budget (1,200) was declared and never applied | No check | Applied, with a share per host and one for bytes |

## Production evidence, 30 Nov 2026, and the second pass

Four report rounds (`discover.yml` runs 46309676730, 46330021903,
46366833271, 46419341985: 29 Nov 21:00 to 30 Nov 12:30 UTC) and
`verify.yml` run 46424013936 (13:00 UTC, branch `ov/disc`, the reporters
only), two people.

| 14 days, employer sites | person 1 | person 2 |
|---|---|---|
| sites read / listed / set aside before a fetch | 160 / 21,099 / 2,837 | 160 / 2,232 / 1,112 |
| pages fetched / postings read | 190 / 47 | 142 / 20 |
| eligible / additional / additional and eligible | 5 / 33 / 3 | 0 / 11 / 0 |
| set aside after reading | too far 22, abroad 8, another state 2, older 51 | too far 8, abroad 7, another state 2, older 3 |
| where a site's reading ended | nothing listed 55, no answer 21, known system 12, not there 9, listed none wanted 9, postings read 6, refused 6 | nothing listed 66, no answer 18, not there 14, known system 8 |
| systems named on the pages | phenom 5, adp 4, ukg 3, taleo 2, paycom, applicantpro, paradox, radancy, workday 1 each | adp 4, ukg 3, phenom 3, paycom, applicantpro |
| gate | lacks only "a round without the run's own audit" | that, and nothing eligible |

Why so little was eligible, read from those counts:

1. **A site came round once in twelve days.** Forty of about two thousand
   a run, four runs a day. The round of 12:30 found the first eligible
   postings (5, 3 of them additional) at a median age of days: the sites
   that had them were not to be read again before mid-December.
2. **The sites were often the wrong ones for the person.** The shared list
   holds national employers as well as those near home; their maps list
   thousands (21,099 entries from 160 sites), most for other titles, and of
   what was read 32 of 47 (person 1) and 17 of 20 (person 2) were set aside
   as too far, abroad or in another state.
3. **A third of the sites list nothing a program can read** (no map of
   postings, no JobPosting data, no links for a wanted title); how many of
   those have postings for other titles was not counted.
4. **Sites on a system another job reads ended there.** 20 of the 320
   site-reads named a hiring system discover does not read itself, most of
   them read by another job of the engine (adp.mjs, ukg.mjs, quick.mjs)
   once the shared list says where: nothing told that job.
5. **The gate held a sound kind back.** The 29 Nov round, written before
   the gate, failed every kind as "a round without the run's own audit"
   for as long as it stayed among the newest four; person 1's employer
   sites had otherwise passed (three audited rounds, 5 eligible, 0%
   failures).

The first report round on this code (run 46431728436, 30 Nov 13:46 UTC, on
the branch, both people): 40 sites, listed 10, all set aside before a fetch
(other titles, older), 0 read, 0 eligible; 0 robots violations; the new
reasons in use ("on a system nothing here reads" 4, "a board not the
employer's" 1, "links to postings, none for a wanted title" 1, "nothing
listed" 22). That turn's sites held nothing; how much the rest finds is for
the scheduled rounds to show.

What was changed (`discofocus.mjs`, `discover.mjs`, `discogate.mjs`):

| Change | Where |
|---|---|
| A round without the run's own audit is not counted either way: only audited rounds are judged, and two are still needed | `discogate.mjs` |
| A site that has shown an eligible posting is read again on its own cadence (`cadence.mjs`: two to twelve hours, as often as it shows them), first in the run, up to `DISCOVER_HOT_SITES` (40) a run; maps, lists and pages "only if changed" | `discofocus.mjs` `hotSites`, `noteRound` |
| A site whose postings were all out of reach on two reads in a row rests two weeks | `discofocus.mjs` `resting` |
| Three in four of a run's rotation from sites found near somebody (was one in two; `DISCOVER_NEAR_SHARE`) | `discover.mjs` |
| Every two hours (was six): `watch.yml` `discover.yml|2`, `DISCOVER_RUNS_A_DAY` 12; one turn of the rotation a run, so a site comes round in about four days, not twelve | `watch.yml`, `discover.yml`, `discofocus.mjs` `turnOf` |
| A place named in a posting's own address ("/job/123/store-manager-denver-co": a town only where the list of towns has it in the state after it; a country only where it is abroad) judges a map entry or a link before its page is fetched | `discofocus.mjs` `slugPlace`, `discover.mjs` |
| A Phenom career site (5 of the 12 "known system" ends of person 1) is read from the openings its own page carries (`phApp.ddo`, the search's first page) and its own search asked for the person's titles, two at most; each opening completed from its own page on the employer's site. The shape is from public knowledge of Phenom pages and has not been seen against a real site from here | `discofocus.mjs` `phenomJobs` |
| What a saving round saved is handed to `measure.yml` at once (scored in minutes, not at measuring's next two-hourly turn); no application round is started from discovery (`then_apply=false`) | `discover.yml` |
| A list's own employment type sets a posting aside before its page is fetched (as title, age and place already did); pay is not used to set anything aside here (`pay.mjs` judges it at application, from the person's own floor) | `prefilter.mjs` `listing` |
| A site on a system another job reads is handed to that job in the form it reads: a `companies` row for quick.mjs, smartrecruiters.mjs and the sweep (only where the board's name looks like the employer's, as the resolver checks); the shared list's note "runs on X at host; way in address" for adp.mjs, ukg.mjs, icims.mjs, oracle.mjs, successfactors.mjs and boards.mjs. Only in a round that saves for employer sites (`DISCOVER_HANDON=false` turns it off); a report round counts what it would hand on | `discofocus.mjs` `handOn`, `discover.mjs` |
| Each site's reading now ends in a reason that says which: "on a system another job reads: handed on / read there already / its address not on the page / a board not the employer's", "on a system nothing here reads", "its system's list not found on the page", "links to postings, none for a wanted title" | `discover.mjs` `readSite` |
| Each run prints, per kind of source, listed, postings read, eligible, additional, additional and eligible, saved, and the median age of an eligible posting when met; `discoreport.mjs` adds, per kind, posted -> found and found -> applied from the queue's own rows | `discover.mjs`, `discoreport.mjs`, `discofocus.mjs` `speedOf` |

The quick reader (known systems, hourly) was changed too: `QUICK_CADENCE_K`
1.4 in `quick.yml` (was 2 in code), so the 901 employers read every three
hours are read every two. Its own measure on 30 Nov: Workday's wait median
3.0 h, p90 4.0 h; requests median 264 a run of 1,500 allowed.

## Synthetic evidence (nothing here is production)

- `node unit.mjs`: 495 checks pass (477 before this work), on two
  synthetic webs under `loadtest/discover` served by a fake fetch.
- `loadtest/discover/e2e.mjs`: 11 checks pass. The engine is started as
  the workflow starts it, against a database with the production structure
  (every migration, row-level security on) behind PostgREST, with the
  second synthetic web served on the machine: two people, four discovery
  rounds, both reporters. Measured there: the first person's round 53
  requests and 4 KB from the database; the second person's round 0
  requests (34 answers taken from the first's) and 3 KB; the second round
  24 requests, all lists "not modified"; 9 postings saved on the third
  round, once two sound report rounds were on record and the synthetic
  sites' own switch said save; 0 saved twice.
- Each system reader is checked against a made-up answer of the published
  shape. None has read a real site: the build machine cannot reach them.

Where the shapes come from: Bullhorn's public list from Bullhorn's own
open-source career portal (`bullhorn/career-portal`, MIT:
`search.service.ts`, `app.json`); PeopleAdmin's Atom feed, Taleo Business
Edition's RSS, JobDiva's portal feed, Breezy's `/json`, Jibe's `/api/jobs`
and Personio's `/xml` from public third-party readers and their notes on
GitHub, read on 29 Nov 2026. A shape that turns out wrong shows in the
report as a list not readable or nothing eligible, and that kind never
passes the gate.

## What needs production verification

1. After merge, the next `discover.yml` run (or one started by hand with
   `mode: report`) and then `verify.yml`. Read in the discover log, per
   person: `discover: {...}` (requests, `not_there`, `errors`,
   `robots.violations` 0, `robots.terms`), `budgets:`, each kind's line
   (`listed`, `eligible`, `additional`, `sites` reasons), `whether it
   saves:`. Expected: from the database under 100 KB after each person's
   first run (the first reads the queue once: about what it was, 1.5 to
   1.8 MB); the second person's requests near 0.
2. In `verify.yml`, step "What discovery beyond the known systems found":
   the additional line per kind, "the rules each run kept", each `gate,`
   line, "the next scheduled run". Last step: systems by tier with each
   person's counts.
3. Only then, and once the security migration is published: change
   `WHEN_VALIDATED` to `"save"`. The first kinds save two rounds after
   they first show something eligible.

### After the second pass (30 Nov)

1. A report round on the branch (or on main after merge):
   `gh api -X POST repos/succincc/amiable-intro-spot/actions/workflows/discover.yml/dispatches -f ref=<branch> -f 'inputs[mode]=report'`.
   Per person, expect: `robots` `"violations":0`; `gate, employer_site:
   passes over N round(s)` for the person whose audited rounds held an
   eligible posting (person 1 on 30 Nov); `result, employer_site: listed …,
   postings read …, eligible …, additional …, additional and eligible …,
   saved 0, median age of the eligible when met … h`; `sites read again for
   what they showed: 0 this run` on the first run of this code (no site has
   shown anything under it yet) and `sites on each cadence {…}` naming the
   sites that showed something; `handed to the job that reads their system:
   none (report only for employer sites); would hand on N`; among `sites`
   the new reasons ("on a system another job reads: …", "links to postings,
   none for a wanted title"). A second report round two hours later: `sites
   read again for what they showed: H this run` with H at least the sites
   that showed an eligible posting in the first.
2. Then `verify.yml`: discoreport's `how fast:` line per kind.
3. After merge, the first scheduled run saves for a kind that passes (person
   1's employer sites on 30 Nov); it hands each site on a read system to its
   job, and starts `measure.yml` when it saved something. Read in the
   following `adp.yml` / `ukg.yml` / `quick.yml` logs whether the employers
   handed on are read (their counts of employers grow by those).

## Employer-direct: pages where no system was recognised (asr/d2, 3 Dec 2026)

The class: natcat 47045721364 counts "own page, no system recognised" as
387 of NJ's 670 unsupported-platform losses and 1,678 of remote's 2,030;
jobposting.yml 47038154793 found JobPosting data on 2 of 104 sites (saved
0; 45 needed a browser). `empdirect.mjs` (pure; nothing fetched there) adds
to `discover.mjs` `readSite`, inside the same robots gate, identifying
User-Agent, Crawl-delay and budgets:

| Method | What | Where it goes |
|---|---|---|
| `microdata` | schema.org JobPosting written as microdata (itemscope/itemprop), shaped as JSON-LD; used only where a page has no JSON-LD; a posting with no address of its own keeps its own link | the same postings path (normalise, every filter, samejob) |
| `widget` | a hiring system's widget embedded in the page: iframe, script, inline settings or link, for Greenhouse, Lever, Ashby, Workable, Recruitee, Teamtailor, BreezyHR, JazzHR (incl. `app.jazz.co`), BambooHR, Paylocity, iCIMS, Workday; JSON-LD text is not a widget | `identify()` gets the board's own address, so the existing hand-on (`discofocus.mjs handOn`: a `companies` row for quick.mjs/smartrecruiters/sweep, the "runs on X at host" note for adp/ukg/icims/oracle/successfactors/boards.mjs; sysread for Breezy) routes it; a board whose name does not look like the employer's is not taken (Workday and Paylocity codes excepted) |
| `career_link` | where a page has no list link, its own "Careers", "Jobs", "Join us", "/careers" link (same registrable domain; never a board, a forbidden host or a known system) followed one step | as a list one press further in |
| apply route | each posting's own application route: its ApplyAction, else (one posting on the page) the page's "Apply" link or apply form, on the employer's own domain or a known system only; never a board, mail link or script | `apply_url` of the posting (the posting page as before otherwise) |
| `sitemap`, `feed`, `jsonld`, `links`, `system_list` | already read (maps with lastmod, feeds the page offers, JSON-LD, links, a system's own list): only counted by method now | unchanged |

`DISCOVER_EMPDIRECT=false` (or `limits.empdirect: false`) turns all of it
off: the round is as before. The browser lane (`jobposting.mjs`) now asks
each site's robots file (agent `applynow`) and `terms.mjs` before every
page, plain or in the browser, and again for an address a redirect lands
on; it sends the identifying User-Agent (`JOBPOSTING_UA=browser` restores
the desktop Chrome string it sent before: an owner decision, docs/BOARDS.md
"Evasion"); it reads microdata too and counts widgets.

### Measured on recorded inputs (synthetic; not production)

`loadtest/empdirect/world.mjs`: 20 made-up employers of the class, each
page in a shape such pages take; `loadtest/empdirect/measure.mjs` runs
`discoverRound` (the production path, every filter: title, exclusions,
age, type, place and radius, samejob, held; pay is judged at application by pay.mjs, as before) with the module
off and on. unit.mjs holds the numbers.

| | before (off) | after (on) |
|---|---|---|
| sites with postings read | 3 (jsonld 1, sitemap 1, feed 1) | 6 (+ microdata 1, career link 2) |
| sites handed to an existing reader | 5 (greenhouse script, bamboohr, icims, paylocity, workday) | 9 (+ lever settings, workable accounts address, jazzhr app.jazz.co, recruitee inline script) |
| sites yielding something / 20 | 8 | 15 |
| postings read / eligible / qualified (unique, not held) / additional and eligible | 3 / 2 / 2 / 2 | 8 / 6 / 6 / 6 |
| own application route found | - | 3 (ApplyAction 1, Apply link 2) |
| robots violations; agent | 0; identifying | 0; identifying |

Not readable, both ways (5 of 20): robots forbids everything (never asked
past robots.txt); Teamtailor by API key only (no board address on the
page); a plain list whose posting pages carry no data; "send your resume"
with nothing published; a page drawn by script (the browser lane's).

The shares above are of the fixture, chosen to cover each shape once: they
say what each method can read, not how often production pages take each
shape. The production share comes from the report slots below.

### Production slots (report mode, ref main; the coordinator runs them)

Before (on main d0bcca9, already started): natcat 47086194735
(`apply=false`, `cold_in=true`), discover 47086199185 (`mode=report`),
jobposting 47086203249 (`apply=false`). After merge, the same three with
the same inputs. Read: discover's new line `employer-direct: sites
yielding by method {...}; postings read by method {...}; eligible {...};
qualified (unique, not held) {...}; additional and eligible {...}; own
application route {...}` and `sites` reasons ("nothing listed" and "its
address not on the page" should fall); `handed to the job that reads
their system: ... would hand on N` (N against before); jobposting's new
line `employer-direct by method: ...; not read: robots forbade R ...`
(R is reading given up to robots, a loss this change can cause, see the
tracker); natcat's "own page, no system recognised" moves only after the
readers handed on have read those boards and the resolver's notes change.

## Lovable prompts

**Discovery card** (replaces the table in "Discovery (last 14 days)"):

> In the Dashboard "Discovery (last 14 days)" card, keep reading the
> person's `discovery_rounds` rows from the last 14 days (`started_at`,
> `mode`, `by_source`, `systems`, `unfamiliar`). `by_source` is an object
> keyed by source kind. Ignore the key `stopped` when listing kinds; if any
> row has `by_source.stopped`, show a small warning "A discovery run
> stopped early". For every other key show one row with these summed
> columns, in this order: Found (`postings`), Already from another source
> (`dup_source`), Same job twice (`dup_round`), Ours already (`dup_own`),
> Additional (`additional`), Additional and eligible
> (`additional_eligible`), Saved (`saved`). Treat a missing field as 0.
> Show the kind name with underscores as spaces. Under each row, in muted
> small text, show "Reporting only" when the newest row's
> `by_source[kind].mode` is `report` or missing, and "Saving" when it is
> `save`. Remove the single "Report only: nothing saved yet" badge. Keep
> the two lists of hiring systems and unfamiliar systems as they are. Read
> only; no new tables or functions.

**Discovery sources** (after migration `20261130190000` is published):

> In Settings, "Discovery sources", add three options to the "Source kind"
> select: `education` (label "University or school"), `health` (label
> "Hospital or health system"), `staffing` (label "Staffing firm"). Keep
> the existing options. Under the URL field add the helper text: "A feed
> the site publishes (RSS, Atom, XML or JSON). GovernmentJobs.com,
> SchoolJobs.com, LinkedIn, Indeed, ZipRecruiter, Monster and Glassdoor
> addresses are never read: their terms do not allow it." If the URL's host
> ends with governmentjobs.com, schooljobs.com, linkedin.com, indeed.com,
> ziprecruiter.com, monster.com or glassdoor.com, show that sentence as a
> warning under the field and disable "Add source". No other change.
