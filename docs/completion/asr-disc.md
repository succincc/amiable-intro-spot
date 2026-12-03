# Discovery expansion (asr/disc): completion tracker

Branch `asr/disc` from main 070e15f; 1d6e101 merged into main by the coordinator; main merged back at 8f8422d. Status words: built / tested (isolated) /
on main / published / proven in production. Production numbers are public
Actions logs (counts only). Synthetic is never production. No migration.

## Measurement (production logs, 3 Dec 2026, counts only)

Read with `gh api .../actions/jobs/<id>/logs`: discover 47022107678 (02:44),
sweep 46997682464 (two shards), feeds 47008182854, natcat 47008210261.

| Source | Listed / found | Set aside (largest reasons) | Kept / eligible | Saved |
|---|---|---|---|---|
| sweep (panel, 22 rounds), person 1 | 36,721 found | title not relevant 11,302; older than 30 d 10,092; excluded title 4,816; remote switched off 2,318; wrong state 2,097; abroad 1,477; over radius 1,377; place unknown 949; pay 381 | 1,011 kept | not printed (masked key) |
| sweep, person 2 | 61,873 found | older than 30 d 22,707; title not relevant 13,131; abroad 5,642; excluded title 5,318; wrong state 4,113; place unknown 3,018; over radius 2,145 | 5,066 kept | not printed |
| sweep, both | 4 of 44 rounds ended by the panel host (502/503 time limit); person 1 ended with 526 employers "not read yet" | | | |
| discover, employer_site, person 1 | 247 listed | title not wanted 70; unchanged longer than window 54 | 3 read, 0 eligible | 0 |
| discover, employer_site, person 2 | 2,816 listed | title not wanted 2,289; older 31; unchanged 13; too far 10 | 54 read, 7 eligible (5 already held from another source, 1 held) | 1 (additional and eligible 1), median age when met 551.7 h |
| discover, employer_system, person 2 | 17 listed | title not wanted 9, too far 7, older 1: all set aside before a fetch | 0 read | 0 |
| discover, staffing / education | 0 listed (education: robots forbids) | | | |
| feeds (remote boards, owner's round only) | 1,088 read | every word of an owner's title required | 85 matching -> 72 employers, 34 new to the resolver | employers only |
| feeds keyed (adzuna, jooble, ziprecruiter) | skipped: no key | | | owner action |
| natcat | 155 employers added for the resolver | NJ conversion losses: unsupported platform 596 of 976, not yet 79, restriction 83 | | |

Where eligible postings are lost, from those counts:

1. **Title matching** is the largest filter of every reader (sweep 24,433 of
   98,594 found; discover 2,359 of 3,063 listed). How much of it is a synonym
   of a wanted title cannot be read from counts; the rule's blind spots can be
   read from the code: abbreviations ("Cust Svc Rep"), two-letter acronyms
   (a title "RN" or "HR Generalist" counted no word, or only "generalist"),
   phrase synonyms ("Guest Services", "Front Desk", "Material Handler").
2. **The remote feeds read for the owner's titles only** (forusers ONE_LIST):
   a member's own titles never found an employer there.
3. **employer_system "read 0"** is not unread sites: all 17 entries were set
   aside before a fetch (title 9, far 7, older 1). No defect.
4. **Age**: the 551.7 h median is of 7 postings at one person's sites, 5 of
   them already held from another source (the ATS readers met them first).
   Discovery's sites are visited every ~4 days by design; the hourly quick
   reader is the fresh path. Too few to tell more.
5. Robots forbidden 9 and 16: respected, not a loss to recover.
6. **Workday in the quick reader (the fresh path, every 2 h) is mostly
   answered "slow down".** Eight runs on main, 3 Dec (47031860793,
   47025439449, 47018727079, 47011685638, 47004751326, 46997672677,
   46989912049, 46981449273): Workday requests 3,684, answered 429/503
   2,943 (80%; per run 60% to 87%); relevant saved 8 to 57 a run (median
   about 36). About two requests per employer, so most Workday employers
   due in a run end unread, and their new postings wait for a later run.
   Workday is the engine's largest sending source. Which status (429 or
   503) and whether Retry-After was given were not counted: they are now.
7. **The sweep (panel) does not reach every employer**: person 1's 22
   rounds ended with 526 "not read yet"; 4 of 44 rounds ended by the panel
   host's time limit. Panel code (Lovable-published); not changed here.

## Items

| # | Item | Acceptance | Status | Evidence |
|---|---|---|---|---|
| 1 | Per-source measurement | per source: listed, set aside by reason, eligible, saved; where lost | done (production logs) | table above |
| 2 | Title synonyms of the person's own titles | only adds matches for the person's own titles; family guard; exclusions asked again with short forms written out (whole words, never widened to another job's name, nothing for "C#"/"R&D"); scorer and filters unchanged; panel copy equal (tables, spellings, families) | tested (isolated) | `titlesyn.mjs`, hooked in `wdfresh.mjs` `wantedTitle` (discover, sysread via prefilter, quick, wdfresh), `feeds.mjs` `wanted` (every word kept), `src/lib/titlesyn.ts` in `discover.server.ts` `keep` (whole-word exclusions as the sweep's). Fixture funnel (synthetic, `loadtest/discover/titles-fixture.json`, 146 titles x 5 people): kept before 104, after 123 (added 20, lost 1: net +19, +18%; the one lost is set aside by the person's own exclusion "Manager" under "Mgr"), forbidden additions 0. unit 1451/1451; vitest titlesyn 3/3 (parity on every fixture title x person) |
| 3 | Remote feeds for every member's titles | each approved person's titles and exclusions matched apart; test accounts and autopilot-off held back; the owner's employers stay first under the 150 cap; no feed asked twice; member titles never printed | tested (isolated) | `feeds.mjs` `forOthers`; unit check with stub sources (owner's titles and empty titles skipped; errors counted without the title) |
| 4 | employer_system listed but never read | | no defect | measurement 3 |
| 5 | Freshness: Workday answered "slow down" 80% | a slow-down from one Workday host holds the whole system back for the time asked (5 s default, at most 10 s), bounded to 2 min a run; other systems not held; counts by status and Retry-After printed | tested (isolated) | `cadence.mjs` `politeClient` `groupCoolMs`/`groupCoolBudgetMs` (off by default for other callers), `quick.mjs` `QUICK_GROUP_COOL_MS` (10 s, 0 = off) and the log line "quick, slow-down answers: {...}". unit check with a fake clock: the second Workday host waits 10 s after the first's 503; a non-Workday host does not; off and budget-spent cases unchanged. Whether it lowers the 80% is for production to show (slot request 2) |
| 6 | Cross-source identity, ATS URL preferred | | open | |
| 7 | Expired-post detection | a waiting row (new, queued, review) whose own Greenhouse/Lever/Ashby board's whole list no longer shows its number is set aside before an application is spent on it; claimed or sent rows never touched; other boards, employer domains and Workday's paged lists left alone; report runs only count | tested (isolated) | `delisted.mjs`, `quick.mjs` `onFull` (`QUICK_DELISTED=false` off). unit: 7 cases (board and number only, coverage guard 90%, cap 25, another board/system/domain untouched) and the hand-on only after a whole list answered 200. Production structure: `loadtest/discover/delisted-e2e.mjs disc4_x` (every migration, RLS on, PostgREST, `node forusers.mjs quick.mjs`, one board on loopback): saving run closes exactly the three waiting gone rows taken from the board's own list (each person's own rows; one saved under another spelling of the employer's name), and leaves the listed rows, an `applying` and an `applied` row, and a gone row met on the employer's own page (its board may never have listed it) untouched: PASS; report run changes nothing and counts 2 and 1: PASS. Known limit: a board answering "not modified" is not re-judged, and more than 25 gone a board wait for its next change |
| 8 | Wider free coverage (ATS public boards, schema.org, local employers, remote by state) | | open | |

## Changes that can lower sending

Item 2 sets aside a posting whose title names one of the person's own
exclusions under another spelling ("Senior" -> "Sr.", "Manager" -> "Mgr").
Fixture: 1 of 104. Each run prints the count ("set aside only by an
exclusion's other spelling: N"). The one-time answer that restores it: the
person removes or rewords that exclusion in their search settings.

Item 7 sets aside waiting rows whose own board no longer lists them (each
run prints the count per person). Those postings are closed at the
employer; an application would have ended "no longer open". If a count
looks wrong, `QUICK_DELISTED=false` in quick.yml's env stops it at once,
and the rows are found by their reason ("the posting is no longer on its
employer's board") to be put back (status new) by hand.

## Review

`code-review` (medium) on the branch's own commits: 4 important, 4 nits.
Fixed: exclusions widened by punctuation ("C#", "R&D", ".NET") and by
synonyms ("Programmer" excluding developers) -> exclusions now only have
short forms written out, as whole words; unlisted-but-open postings met
elsewhere -> only rows taken from the board's own list (source) are
closed; members held back (test accounts, autopilot off) and the owner's
employers first in feeds; rows found by board address, not employer name;
the log's counts are of distinct titles; the families' copy is held equal
by the parity test. Left, documented: a "not modified" board is not
re-judged; over 25 gone a board wait.

## Production slot requests (after merge; ref main; the coordinator runs them, one at a time)

1. `feeds.yml`, ref main, inputs `apply=false`. About 2 min. Reads: the
   owner's search settings, each approved person's titles and exclusions
   (one row each, as that person), `company_candidates` and `companies`
   names (about 10,000 rows, as every run). Writes nothing. Before
   (47008182854): "matching the owner's titles and fresh" 85, 72
   employers, 34 new. After: the new line "other people: N, with titles
   of their own M; matching their titles and fresh: {...}" and "report
   only: would add K employer(s)" (K against 34).
2. `quick.yml`, ref main, inputs `apply=false`. About 9 min. Reads public
   boards and each person's boards and queue keys, as every run; writes
   its counts row to `discovery_sweeps` and its sealed cache state, as
   every run; saves no posting. Before: Workday answered 429/503 for 80%
   of its requests (eight runs above); relevant 8 to 57. After: "quick,
   by system" workday `limited`/`requests` and `relevant`; the new lines
   "quick, slow-down answers: {...}" (429 vs 503, Retry-After, group
   cool-downs) and "titles wanted only under another spelling: N".
   The scheduled runs every 2 h then give the before/after over a day.
   Also per person "no longer on their board, closed (would close) N":
   rows a saving run would set aside (new; before: 0 by construction).
3. `discover.yml`, ref main, inputs `mode=report`. About 8 min. Reads
   sites under robots rules, as every run; writes its `discovery_rounds`
   count rows, as every run; saves nothing. Before (47022107678): title
   not wanted 70 and 2,289 of 247 and 2,816 listed. After: the same
   counts and the new line "titles wanted only under another spelling:
   N; set aside only by an exclusion's other spelling: M".

4. Qualified postings, before/after (the measure that matters):
   `verify.yml`, ref main, no inputs, twice: once now as the baseline
   (no verify run is left in the history to compare with: the workflow's
   run list is empty), and once 24 h after the code above is on main. About
   10 min each. Reads each person's queue, rounds and catalogue rows; writes
   nothing (reporters). Compare, per person: coverage.mjs "tier n, <system>:
   found, tried, sent" (30 days; workday, greenhouse, lever, ashby) and
   discoreport "additional ... against the person's bar" (qualified = at or
   above the bar) per kind. Too few days for a cause: a difference over one
   day is reported with its interval, or "too few to tell".
   Running baselines that need no slot: quick.yml's scheduled runs
   (47031860793 newest; relevant/saved per run 8 to 57 over 47031860793,
   47025439449, 47018727079, 47011685638, 47004751326, 46997672677,
   46989912049, 46981449273) and measure.yml's "fresh qualified posting(s)
   waiting" (47033005600: 11).

The sweep's part (`src/lib/discover.server.ts`) takes effect only once
Lovable publishes main; then `sweep.yml`'s scheduled runs show "title not
relevant to targets" against the 11,302 and 13,131 above.

## Owner actions

- Free keys for Adzuna (ADZUNA_APP_ID, ADZUNA_APP_KEY) and Jooble
  (JOOBLE_KEY): `feeds.yml` skips both without them (47008182854). Only the
  owner can sign up. ZipRecruiter stays off by the owner's switch.
- USAJOBS key (docs/USAJOBS.md), still not set.

## Continuation (not done here)

- Sweep coverage: 526 employers left unread by person 1's 22 rounds and 4
  rounds ended by the panel host; needs a panel change (smaller rounds or a
  resume point), published by Lovable.
- Wider free coverage (new ATS public boards, schema.org on independent
  pages, local employers): not started; natcat's NJ conversion shows
  "unsupported platform" 596 of 976 as the largest loss, its systems not
  broken down in the log.

## Increment 3: natcat's "unsupported platform" (asked 3 Dec, 05:23)

### Production readings (counts only)

- feeds.yml 47042180890 (slot 1, main, apply=false): owner matching 123
  (remotive 50, jobicy 14, himalayas 34, weworkremotely 22, workingnomads 3;
  remoteok timed out), 64 employers, 30 would be added (baseline
  47008182854: 85, 34). Other people: 1, held back (test account or
  autopilot off) 1, so the member pass added nothing in production today.
  The two runs read different feed answers: too few to tell what the
  synonyms did here.
- verify.yml 47042183958 (slot 4, baseline): refused by its own rule, "an
  audit never runs beside a production round" (exit 75). No baseline was
  taken; the slot must be asked again when no round is running.
- resolve.yml 47015164867, census of the shared list (8,675): "site read, no
  system recognised" 2,112; on a system with no reader in the resolver's
  terms: adp 208, ukg 105, paylocity 72 (all three read by adp.mjs, ukg.mjs
  and boards.mjs from the "runs on X" note: not a loss), taleo 40, dayforce
  39, applitrack 38, phenom 33, paycom 32, radancy 28, jibe 26 (sysread),
  cornerstone 24, jobvite 17 (boards.mjs), paradox 16, avature 15, neogov
  15, brassring 13, then 8 or fewer each.
- jobposting.yml 47038154793 (the own-site JobPosting reader, catalogue
  employers that failed): 104 sites a run, JobPosting found on 2, 0 fresh,
  0 saved; 45 of 104 needed a browser. The framework already reads
  schema.org JobPosting on own sites (jobposting.mjs; discover.mjs
  employer_site); own sites rarely publish it.

### Per system: reader, rules, applier

| System (count) | Reader | Why / applier case |
|---|---|---|
| taleo (40) | business edition: sysread RSS; enterprise: none | enterprise lists answer only inside the page's session (sysread NOT_READ, earlier investigation, not repeated); applier: no adapter, account walls -> held ("none") |
| dayforce (39), paycom (32), cornerstone (24) | none | list behind a token minted for the visit; applier: "none" |
| applitrack (38) | none | pages written by script, no published data; applier: "none" (account) |
| phenom (33) | discover employer_site (`phenomJobs`), now every run once openings were met (below) | the application address is taken only where it is the employer's own or a known system's; the applier names the system from it (apply.mjs `systemOf`): Workday, SuccessFactors and the like go to their adapters, the rest to the general filler ("other") |
| radancy (28), symphony talent, clinch | discover employer_site (maps, JobPosting) | applier: from the application address, as phenom |
| jibe (26) | sysread | applier: iCIMS behind it (adapter) |
| paradox (16), avature (15), brassring (13) | none | paradox: chat flow; avature: feed cut to 20, no text; brassring: session |
| neogov (15) | never | its terms forbid programs (terms.mjs) |

No new reader was built: the systems at the top of the loss either have a
reader already (read elsewhere, counted as unsupported by convert.mjs's
own list) or publish no list a program may read within the rules, as
earlier investigations found. Guessing a shape that cannot be seen from
here (the build machine reaches no employer site) would only add a reader
that reads nothing.

| # | Item | Acceptance | Status | Evidence |
|---|---|---|---|---|
| 9 | Unsupported-platform loss by system | natcat prints it per region, counts only, each system with how it is handled | tested (isolated) | `convert.mjs` `unsupportedBy`, `handledAs`, `unsupportedLines`; `natcat.mjs` one line per region "conversion <region> unsupported, by system: {...}"; unit (6 kinds incl. taleo's two editions, neogov terms, own page with no system) |
| 10 | Phenom sites every run | a Phenom site where openings were met is read every run, not only on its turn; at most 20 (DISCOVER_PHENOM_SITES, 0 off); never twice in a run | tested (isolated) | `discover.mjs` `phenomSites`; unit. Its effect needs production: Phenom pages have not been seen read in production yet (docs/DISCOVERY.md) |
| 11 | schema.org JobPosting on own sites | | already present | jobposting.mjs + discover.mjs; production yield 2 of 104 sites |

### Slot requests for increment 3 (ref main, after merge)

5. `natcat.yml`, inputs `apply=false`, `cold_in=true` (the conversion
   funnel's own documented report-only form, convert.mjs plan step 8).
   About 6 min, about 12,000 rows read, 0 written. Read: "conversion nj
   unsupported, by system: {...}" against "conversion nj losses:
   unsupported_platform 596" (47008210261).
6. `discover.yml`, `mode=report`: "lists" in the `discover:` line counts
   the Phenom sites now read every run (before: 1 and 2 in 47022107678).
7. `verify.yml` again (slot 4), only when no production round is running.
