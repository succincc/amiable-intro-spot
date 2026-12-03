# Discovery expansion (asr/disc): completion tracker

Branch `asr/disc` from main 070e15f. Status words: built / tested (isolated) /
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

## Items

| # | Item | Acceptance | Status | Evidence |
|---|---|---|---|---|
| 1 | Per-source measurement | per source: listed, set aside by reason, eligible, saved; where lost | done (production logs) | table above |
| 2 | Title synonyms of the person's own titles | only adds matches for the person's own titles; family guard; exclusions under other spellings; scorer and filters unchanged; panel copy equal | tested (isolated) | `titlesyn.mjs`, hooked in `wdfresh.mjs` `wantedTitle` (discover, sysread via prefilter, quick, wdfresh), `feeds.mjs` `wanted` (every word kept), `src/lib/titlesyn.ts` in `discover.server.ts` `keep` (whole-word exclusions as the sweep's). Fixture funnel (synthetic, `loadtest/discover/titles-fixture.json`, 146 titles x 5 people): kept before 104, after 123 (+20, +19%), lost 1 (by the person's own exclusion "Manager" under "Mgr"), forbidden additions 0. unit 1451/1451; vitest titlesyn 3/3 (parity on every fixture title x person) |
| 3 | Remote feeds for every member's titles | each approved person's titles and exclusions matched apart; no feed asked twice; member titles never printed | tested (isolated) | `feeds.mjs` `forOthers`; unit check with stub sources (owner's titles and empty titles skipped; errors counted without the title) |
| 4 | employer_system listed but never read | | no defect | measurement 3 |
| 5 | Freshness | | open | see continuation |
| 6 | Cross-source identity, ATS URL preferred | | open | |
| 7 | Expired-post detection | | open | |
| 8 | Wider free coverage (ATS public boards, schema.org, local employers, remote by state) | | open | |

## A change that can lower sending

Item 2 sets aside a posting whose title names one of the person's own
exclusions under another spelling ("Senior" -> "Sr.", "Manager" -> "Mgr").
Fixture: 1 of 104. Each run prints the count ("set aside only by an
exclusion's other spelling: N"). The one-time answer that restores it: the
person removes or rewords that exclusion in their search settings.
