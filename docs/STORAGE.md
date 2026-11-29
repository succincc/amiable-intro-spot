# Staying inside the free database at 30 people

The free Supabase database is 500 MB. The target is under 350 MB steady state
with 30 active people. Everything below is measured (storage.yml,
storagebench.yml, 28 Nov) or says it is a projection.

## What the database holds now (live, 19:08 UTC, 2 people)

- 68 MB in all; postings (`jobs`) are 34 MB of it: 10,333 rows, 9,554 found in
  the last 7 days.
- A description is 6,993 bytes as text and 2,873 compressed; 5,738 of the
  10,333 postings carry one.
- 6,069 of the 10,333 rows are postings that were skipped. Why, in shapes:
  about 3,400 for distance (`N mi away`, `beyond the radius`, `far beyond`),
  937 for a score below the review line, 638 with a place not yet found,
  311 outside the United States or remote only for other states.
- 2,376 of the distance skips had been scored by the model first.
- Mail: 436 emails, 434 of them in the last 7 days; a body is 1,100 bytes.
- Applications: 200 in the last 7 days for the two people.

## How much people share (measured on the region's real postings)

The fresh reader read every title at every Workday employer it reads (7,760
postings, the last 3 days). Synthetic people of ten trades were put through
the engine's own title and distance rules:

| people | one metro: rows / postings / shared | three metros: rows / postings / shared |
|---|---|---|
| 5 | 489 / 323 / 34% | 489 / 397 / 19% |
| 10 | 1,281 / 870 / 32% | 1,281 / 1,106 / 14% |
| 20 | 2,562 / 870 / 66% | 2,562 / 1,958 / 24% |
| 30 | 3,843 / 870 / 77% | 3,843 / 2,610 / 32% |

Two real people share 8.5% because their searches differ; people of the same
trade in the same metro share most of what they keep.

## Designs, projected (30 people, MB at 30 / 90 / 365 days)

| design | one metro | three metros |
|---|---|---|
| now: every posting found is a row with its description, per person | 2,098 / 6,245 / 25,249 | the same |
| filter: a posting nobody wants (title, distance) is never written | 202 / 557 / 2,184 | 202 / 557 / 2,184 |
| shared: filter, and each description kept once for everybody | 106 / 267 / 1,006 | 153 / 410 / 1,586 |
| lean: shared, a description let go once nobody can apply (21 days unapplied, 30 days after applying), alert and receipt bodies let go after 30 days | 132 / 175 / 374 | 165 / 209 / 407 |

Applications are at today's measured rate. At the cap of 300 a day for all
30 people, applied rows alone would be about 2,957 MB a year: the cap cannot
be reached by everyone for a year inside 500 MB unless history older than a
year leaves the database (compressed, to free file storage).

What remains over 350 MB at a year in the lean design is history rows: about
140 MB of applications and 135 MB of mail rows at today's rates. Keeping mail
older than 90 days only where it belongs to an application (alerts are already
read for their employers) would bring the year under 350 MB (projection).

## The stages

1. **Done (6823e11):** scoring after measuring. The sweep reads, measuring
   sets the far postings aside, then what is still within reach is scored.
   No model call on a posting that will never be applied to. Verified live
   after the next sweep (check-in at 23:15 UTC).
2. **For review:** a posting set aside for distance, title or country is
   removed instead of kept (report-only today: about 3,700 rows). It costs
   nothing to set aside again when a reader finds it again: the place is in
   the shared map and no model is asked. Needs the owner's yes: it deletes.
3. **To build:** a shared catalogue of descriptions keyed by the posting's
   address; each person's row keeps only their own state (score, status,
   evidence, answers). A migration and a change to every reader; measured
   to halve the year at 30 people in one metro.
4. **For review:** lean retention as above; a posting's row, its evidence and
   its answers always stay; only descriptions and mail bodies of no further
   use go. Report-only until the owner says.
5. **Only if the cap is ever used in full:** history older than a year archived
   compressed to free file storage.

## Built (28 Nov, evening): stages 2 and 4, approved with safeguards

Migration 20261128080000 (structure only; nothing changes on applying it):
`posting_seen` keeps each person's 64-bit fingerprint of a posting set aside
for good; a trigger on `jobs` keeps any reader from saving it again for 45
days; changing one's search clears one's own; `compact_postings('report' |
'apply')` removes far, excluded-title and old score-skipped postings once
remembered, cuts the posting text of applications over 30 days old with no
interview or offer to 600 characters, and lets go old unlinked alert bodies.
`loadtest/compact.test.sql` checks every safeguard on the production
structure (every kept row by name; nothing removed without its memory first;
an application always saved; a member refused). Run order once the migration
is applied: `storage.yml` mode `report`, read it, then mode `compact`.

Not built yet: stage 3 (the shared description catalogue). It changes every
reader of `jobs.description`; at 30 people it is worth about a third of the
posting window, not the target itself, so it waits behind stages 2 and 4.

## Beyond the first year (projection, at today's measured rates)

What grows without end is history, not postings: the posting window is
bounded by stages 2 and 4. At the rates measured on 28 Nov (14 applications
and 31 emails a person a day), 30 people add about 150,000 application rows
and 340,000 emails a year.

- Applications: kept whole for a year; after that each row keeps its record
  (address, title, employer, dates, status, receipt, notes, the resume sent)
  and loses the rest of the posting text: about 400 bytes, 60 MB a year.
- Mail: alerts and unlinked "other" mail removed after 90 days (their
  employers are already read into the catalogue); mail belonging to an
  application keeps subject and snippet after a year.
- Past three years, or sooner if the cap is used in full (300 a day for 30
  people is 3.3 million applications a year, about 3 GB however lean),
  history leaves the database: each person's year, compressed, to the free
  file storage (1 GB on the current plan), with a fingerprint left in
  `posting_seen` so nothing is applied to twice.

Each of these is its own report-then-apply step. The applications, mail and
archive steps are built (below); keeping only subject and snippet of an
application's mail after a year is not.

## Built (29 Nov): beyond the first year, report first

*Superseded in part by "Adaptive archival" below (migration
20261129100000): `archive_slim` and `archive_mail`, which let go of text and
mail with no file holding them, are nobody's to call any more; the slim tier
moves both to a file first. The yearly archive still works and now also
leaves stubs.*

Migration 20261129070000 (structure only; nothing changes and no file is
written on applying it). `archive.mjs`, run by `storage.yml` in every mode:
report only unless the mode is `archive` (and `early` ticked for a year that
is one year past rather than three). Every step is the owner's, per person,
counts and sizes only in the log.

- `archive_report(person)`: what each step below would touch.
- `archive_slim`: a sent application over a year old, with no mail and no
  step in the last year, keeps its record (address, title, employer, place,
  dates, status, receipt, notes, the resume sent) and loses the posting's
  text, the score's reasoning and the keyword gaps. Not counted as work on
  it; a late answer does not fill the text back in from the catalogue.
- `archive_mail`: alerts and unlinked "other" mail over 90 days old are
  removed. Never mail tied to an application, receipts, rejections,
  interviews, offers, anything needing action, sent mail, a reply in
  progress, or mail an assessment was read from.
- Archival of a person's calendar year (UTC), due three years after it ends
  (one, early, when asked): its sent, rejected, set-aside and failed
  postings with no mail or step in the last year, with their mail, events,
  assessments and outreach; mail tied to no posting received that year; the
  year's runs. Saved sign-ins, answers and the person's settings stay.
  `archive.mjs` pages the rows out (`archive_rows`), writes gzip JSONL
  (a header, then one line a row) to the private bucket `archive` at
  `<user_id>/<year>.jsonl.gz`, reads it back and compares size, SHA-256 of
  the text and every key; `archive_record` then checks the stored object's
  size and that the file's keys (an MD5 per table, computed the same way in
  JavaScript and in SQL) are exactly the database's rows, and writes
  `archive_ledger` (year, row counts, bytes, hash, path). Only then does
  `archive_remove` run: it checks once more, keeps every archived posting's
  fingerprint in `posting_seen` with why `archived` (never expiring, kept
  through a search change, the 45-day expiry and the person's own delete;
  the posting is not saved again in any status but as an application
  record), fixes the list of rows the file holds, and removes those and only
  those in batches, postings last and each only with its fingerprint there,
  with the shared description of any posting nobody else holds.
- The store: each person reads only their own folder; the owner's runner
  writes, and may replace or remove a file only while nothing has been
  removed against it. A file larger than one upload (50 MB on the free
  plan) or than the store has room for is not written.
- Retrieval: `MODE=retrieve OUT=<dir> node archive.mjs` on the person's own
  computer (their own sign-in, or the owner's with `AP_ACT_AS` naming them)
  reads each year back, checks it against the ledger's hash, and writes the
  JSONL there. Never on a runner. A person signed in to the panel can also
  download `archive/<their id>/<year>.jsonl.gz` themselves; the page for it
  is the interface's to add.

Tests: `loadtest/archive.test.sql` on the production structure (every row
that must stay, by name; nothing removed before its file is recorded with
its hash, after the database changed, or with the file missing; a member
refused every step; two people kept apart, a shared address included; the
fingerprints holding) and `loadtest/archive-engine.mjs` (archive.mjs against
the real functions: the JavaScript hash equals the database's, a file that
does not read back whole stops everything, the person's archive reads back
row for row); `unit.mjs` for the pure parts. Run order once the migration
is applied: `storage.yml` mode `report`, read it, then mode `archive`.
Nothing is a year past today: the first `archive` run finds nothing to do.

### Sizes, measured (29 Nov) and projected

One person's year at the rates measured on 28 Nov (14 applications and 31
emails a day: 5,110 applications, 11,315 emails of which 6,570 alerts, 10,877
events), made-up rows of measured sizes (a posting cut to 600 characters, a
body of 1,100 bytes, text compressing as the live descriptions do) on the
production structure, tables rewritten before measuring, indexes included.
"Resume" is a 3.5 KB tailored resume on every application; without, the
person sends their own file.

| one person-year | without resume | with resume |
|---|---|---|
| in the database, whole | 29.3 MB | 39.5 MB |
| after slim and the mail step | 13.0 MB | 23.2 MB |
| archive file (gzip; text inside) | 2.5 MB (15.8 MB) | 7.1 MB (32.9 MB) |
| left behind: fingerprints | 0.6 MB | 0.6 MB |

Every request stays far inside the 8 s limit: the slowest call was 0.41 s
(a page of 500 rows, a removal batch of 2,000 a table); a whole person-year
took 5 to 8 s end to end.

At 30 people (projection, times 30):

- The first year, kept whole, with alerts going at 90 days and their
  bodies at 30 (computed from the measured rows): about 590 MB of applications, mail and events without
  tailored resumes, 890 MB with. This is over the 500 MB database before
  any posting, whatever archival does: archival begins only after a year.
- Each later year, slimmed: 390 MB (without resumes) or 700 MB (with) until
  it is archived. Archiving at three years would hold three of them; early
  archival (one year past the year's end) is needed at these rates.
- Archive files: 74 MB a year (without resumes) or 214 MB (with) of the
  1 GB file store, which also holds resumes: thirteen years of everyone's
  history before it is full without resumes, four with.
- What is left for good: 19 MB of fingerprints a year.

So archival keeps the years after the first out of the database, but at
today's per-person rates 30 people do not fit in 500 MB in their first year.
The bytes are in application mail bodies (receipts and rejections, about
5.2 MB a person-year, 157 MB at 30) and tailored resumes (about 10 MB a
person-year, 300 MB at 30). Keeping only subject and snippet of an
application's mail after a set time, and the resume sent compressed or in
the file store, are the next steps; each lets go of part of an
application's evidence and is the owner's to decide. The shared description
catalogue also keeps the text of every posting ever found (2.9 KB each):
archival lets go of an archived posting's text when nobody else holds it,
but lean storage (`compact_postings`) does not yet do the same for the
postings it removes.

## Adaptive archival (29 Nov, migration 20261129100000)

### Why: the estimates, reconciled

The owner reads two figures that disagree: storage.mjs said 28.8 GB for 30
people after a year; this page said 590 to 890 MB. Neither was right.

- **storage.mjs (28.8 GB)** took the week's finds as a rate for good and kept
  every find for ever. This week's finds were mostly a one-off backfill: an
  employer read for the first time brings its whole standing list once
  (person 1: 433 found at employers already read, 2,250 at employers newly
  read; person 2: 5,216 newly read). Ongoing discovery is about 62 a person a
  day, not 600. And lean storage removes about 60% of finds (far, scored out)
  within days. storage.mjs now splits finds the way the scorecard does and
  projects from ongoing discovery only, with the measured sizes below
  (`growth.mjs`, `weekRates`).
- **590 to 890 MB** counted the first year of history at 14 applications a
  person a day, but left out the shared description catalogue
  (`posting_texts`, 18.9 MB for 4,349 texts live, about 4.3 KB each). It
  holds the text of every application and every posting still waiting, and,
  before this migration, of every posting ever found and removed: nothing
  let go of it.
- **Measured now** (below): without the policy, at the measured rates, 30
  people pass 500 MB within the first months (about 3.1 GB at a year; 1.1 GB
  at light rates). With it, the database stays at 356 MB (light) to 426 MB
  (measured) for 30 people in the first year. What then decides how long it
  lasts is the 1 GB file store.

### The policy

`archive_policy()` reads the database's size (`pg_database_size`, what the
free plan counts) and the whole file store, and sets a level; the level sets
how old a record must be, and quiet (no step, no mail, no call) for that
long, before it moves:

| level | database | slim after | applications archived | low importance archived | untried in the queue |
|---|---|---|---|---|---|
| calm | under 210 MB | 365 days | 1,095 days | 365 days | never |
| warm | 210 to 297 MB | 180 | 365 | 180 | 180 |
| high | 297 to 350 MB | 90 | 180 | 90 | 90 |
| over | 350 to 425 MB | 30 | 90 | 30 | 45 |
| critical | 425 MB and up | 7 | 30 | 14 | 21 |

Tiers:

- **hot**: the row whole in the database.
- **slim**: the row stays; its big text goes to a file first. For a sent
  application: the posting as sent, the catalogue's text of it where that
  differs, the resume sent, the score's reasoning, the keyword gaps. For
  mail: the body and the reply written. The row says which file
  (`archive_ref`).
- **archived**: the row, with its mail, events, assessments and outreach,
  goes to a file. Left in the database for good: the posting's fingerprint
  (`posting_seen`, why `archived`) and, for an application, a stub
  (`archive_stubs`: address fingerprint, role, employer, place, status,
  date, which file).

Importance: applications (sent, interview, offer, rejected) and their mail,
events, assessments and outreach are evidence. Postings never sent (set
aside, failed), postings left untried in the queue (never attempted, no step
but being queued, no mail, no sign-in), alerts and unlinked "other" mail,
and runs are of low importance. A posting that leaves the queue untried is
remembered for 45 days only (why `scored`, as one set aside), then may be
found again.

Never moved, whatever the level: anything in play (new, in review, queued
and tried, applying, waiting for the person, the agent's current posting),
a reply being written, mail an open assessment needs, an application with an
open assessment; saved sign-ins, candidate answers, the profile and
settings; the person's own uploaded resumes (`artifacts` bucket, never
touched).

Lean storage (`compact_postings`) keeps setting aside far and scored-out
postings, each remembered, but no longer cuts an application's text to 600
characters or lets go of old alert bodies: the slim tier moves both, file
first.

The shared catalogue is let go of only where nothing whole needs it:
`posting_texts_gc` takes a text no posting still whole (`archive_ref` null)
refers to, a day old or more, with the catalogue locked against new writes
for the moment it takes (a posting being saved is seen, or waits). A
slimmed or archived application's file holds the text it was sent against.

### Verification: nothing leaves a row before it is preserved

For each person and month (`<user>/<YYYY-MM>[.slim][.pN].jsonl.gz` in the
private `archive` bucket), archive.mjs:

1. reads the rows (`archive_rows2`), each with its version (`xmin`);
2. writes gzip JSONL (a header, one line a row), reads the object back and
   compares size, SHA-256 of the text, the format and every key with its
   version (MD5 per table, computed the same way in JavaScript and SQL);
3. `archive_record2` checks the cutoffs are within the policy now, the path
   is the person's own for the part due, the stored object's size, and that
   the file's keys and versions are exactly the rows in the database now;
4. `archive_apply` checks the stored file and every key and version once
   more, writes fingerprints and stubs, then acts in batches, each batch only
   on rows still at the version the file holds: a row changed since stays
   whole and is counted (`kept`), postings last, each only once its
   fingerprint and stub are there.

A file rows were removed against is the only copy and can no longer be
replaced or removed by anybody. Anything not verified stops that person's
run with a non-zero exit. No new file is written once the store is nine
tenths full (then nothing moves, and the database grows: see the projection).

Round trip, tested (`loadtest/adaptive-engine.mjs`): every archived posting,
with its slim file's text put back, is byte for byte the row that was in the
database (every column, `updated_at` included), every mail likewise, every
file's text hashes to its ledger row's SHA-256, and a file that is not the
recorded one is refused on reading back.

### Never twice

The engine tells the same vacancy apart two ways, and both survive
archival:

- by address: `jobs_skip_seen` drops a posting whose fingerprint is in
  `posting_seen` (an archived one in any status but as an application
  record; a 45-day one while new or queued);
- as the same job under another address (role, employer and place,
  `samejob.mjs`): apply.mjs reads `archive_stubs` with its applied rows when
  it starts, and asks the stubs by employer at the last look before each
  submit.

### Allowances of the free plan (read 29 Nov 2026)

supabase.com could not be fetched from the session that wrote this (its
network allows no such host); these are from Supabase's own pages as a web
search returned them, the same day. Check the live pages before relying on a
figure.

| what | free plan | source |
|---|---|---|
| database size | 500 MB a project. The docs disagree on what happens past it: one version puts the project in read-only mode past 500 MB, another at 95% of the 1 GB disk, with 500 MB a quota whose overrun can bring Fair Use restrictions (402 responses). Either way 500 MB is the line. | supabase.com/pricing; supabase.com/docs/guides/platform/database-size |
| disk | 1 GB | supabase.com/docs/guides/platform/database-size |
| file storage | 1 GB | supabase.com/pricing |
| largest file | 50 MB | supabase.com/docs/guides/storage/uploads/file-limits |
| egress | 5 GB uncached and 5 GB cached a month, no overage; restricted until the next cycle | supabase.com/docs/guides/platform/manage-your-usage/egress |
| pausing | after 7 days of low activity; restorable from Studio for 90 days, after that only by downloading backups | supabase.com/docs/guides/platform/free-project-pausing; supabase.com/changelog/27497-paused-free-plan-projects-are-restorable-for-90-days |
| projects | 2 active free projects | supabase.com/docs/guides/platform/billing-on-supabase |

No separate retrieval limit was found: reading a file back counts as egress.
Archival reads each file it writes once (a few MB a person a month), far
inside 5 GB. GitHub Actions artifacts and caches expire and are not storage.

### Sizes, measured (29 Nov)

`loadtest/storage-measure.mjs` loads 1,500 rows of each kind into a fresh
database with the production structure (the shim, the baseline, every
migration from 20261128060000), with made-up text that compresses as the
live postings do in the database (6,993 bytes stored as 2,979; live 2,873),
rewrites the tables and measures them, then slims and archives them with
archive.mjs's own steps and measures again. Bytes a row, indexes included:

| kind | hot | slim | archived (left behind) | file text (before gzip) |
|---|---|---|---|---|
| application with its tailored resume, 0.93 mails and 1.9 events, and its catalogue text | 12,714 | 1,759 | 366 (stub and fingerprint) | 12,524 slim + 2,401 rows |
| application without a tailored resume | 10,377 | 1,753 | 366 | 8,990 + 2,390 |
| alert or unlinked mail | 1,851 | 623 | 16 | 1,332 + 816 |
| posting set aside and kept, with its catalogue text | 4,233 | | 137 | 1,031 |
| a 45-day memory | 109 | | | |

Gzip on made-up text says nothing about real files (it gave 7 to 10 times);
real English of different authors with near-identical tailored resumes gave
3.3 to 3.9 (the installed packages' README files), so 3.5 is assumed. Every
file's own ratio is in `archive_ledger` once written.

### Projection (growth.mjs, assumptions stated there)

Rates a person a day: **light** 3 applications, 10 alerts, 30 postings found
by ongoing discovery (most people; person 2 sends about 1.3); **measured** 14,
18, 62 (the average of the two people now: person 1 sends about 33);
**heavy** 33, 25, 120 (everybody like person 1). The cap of 300 a day is
not a rate anybody keeps up: at 300 a day one person alone fills the file
store in a little over 2 years (the database holding at about 370 MB). Also assumed: 60 MB of the database does not grow
with people (live: 93.5 MB at 2 people, about 30 MB of it theirs), live
tables 1.2 times rewritten ones, 45% of finds set aside at once, 15% scored
out, 5% kept set aside, a never-applied posting waiting up to 180 days,
sharing as measured (three metros), gzip 3.5 times, 0.6 MB of uploaded
resumes a person. The database's size is its high-water mark (Postgres
reuses the space of rows removed but keeps it), so once the policy tightens
it stays tight.

Database MB with the policy / without it (lean storage only); file store MB
with it; the level at the end:

| people | years | light | measured | heavy | store: light / measured / heavy | level |
|---|---|---|---|---|---|---|
| 5 | 1 | 211 / 255 | 301 / 594 | 350 / 1,181 | 18 / 94 / 251 | warm / high / over |
| 5 | 3 | 211 / 567 | 301 / 1,564 | 350 / 3,285 | 85 / 349 / 803 | warm / high / over |
| 5 | 5 | 211 / 879 | 301 / 2,535 | 1,880 / 5,389 | 152 / 604 / 926 | warm / high / critical |
| 10 | 1 | 276 / 461 | 351 / 1,148 | 381 / 2,339 | 36 / 235 / 502 | warm / over / over |
| 10 | 3 | 289 / 1,102 | 351 / 3,123 | 2,949 / 6,613 | 170 / 744 / 927 | warm / over / critical |
| 10 | 5 | 297 / 1,743 | 1,513 / 5,098 | 7,012 / 10,887 | 328 / 925 / 927 | high / critical / critical |
| 20 | 1 | 308 / 815 | 368 / 2,153 | 910 / 4,468 | 120 / 470 / 936 | high / over / critical |
| 20 | 3 | 308 / 2,031 | 2,505 / 5,968 | 9,126 / 12,754 | 418 / 930 / 936 | high / critical / critical |
| 20 | 5 | 331 / 3,248 | 6,219 / 9,782 | 17,251 / 21,041 | 716 / 930 / 936 | high / critical / critical |
| 30 | 1 | 356 / 1,136 | 426 / 3,099 | 3,148 / 6,490 | 220 / 760 / 926 | over / critical / critical |
| 30 | 3 | 356 / 2,882 | 5,356 / 8,660 | 15,344 / 18,607 | 667 / 936 / 926 | over / critical / critical |
| 30 | 5 | 1,050 / 4,628 | 10,927 / 14,220 | 27,532 / 30,724 | 924 / 936 / 926 | critical / critical / critical |

What it says:

- Without the policy the free database does not last a year past a handful
  of people at any rate.
- With it, the database holds under the 500 MB limit until the file store
  fills; it holds under the 350 MB target at light rates up to 20 people for
  5 years, and sits just over it (356 MB) at 30.
- The file store is what runs out (a store at about 925 MB is the guard
  stopping archival, after which the database grows past the limit): light
  rates last about 4 years at 30 people and over 5 at 20; measured rates
  about 1.25 years at 30 people, about 4 at 10, more than 5 at 5; heavy
  rates under a year at 20 people, about 2 at 10.
- An application is about 4.3 KB in the files (12.5 KB of text: the posting
  as sent, 7 KB, is most of it) and 366 bytes left in the database for good.

What would stretch the store, none built, each the owner's to decide:
brotli with a long window in place of gzip (4.7 times against gzip's 3.85
on the same real text: about 20% smaller files); leaving the posting's text
out of the files of applications closed long ago with no answer; a second
free store. Packing the stubs and fingerprints of years past into one row
a person (about 16 bytes an application in place of 366) would keep the
database flat at measured rates.

### Running it

- Lovable applies `20261129070000_archive.sql` (if not yet applied) and then
  `20261129100000_adaptive_archive.sql`; neither changes a row or writes a
  file.
- `storage.yml` runs weekly (Sunday 05:17 UTC). *Since 29 Nov (below,
  "Archival on by default") the weekly run archives as the policy says once
  the safeguards job has passed; `ARCHIVE_ADAPTIVE_APPLY=0` turns it off.*
  Before that it only reported unless the variable was `1`. At today's 93.5 MB the level is calm: the
  first runs let go of the catalogue's orphaned texts and move nothing else
  for a year.
- Retrieval: `MODE=retrieve OUT=<dir> node archive.mjs` on the person's own
  computer (their own sign-in, or the owner's with `AP_ACT_AS`), each file
  checked against its ledger hash. In the panel a person reads only their
  own `archive_ledger` rows, `archive_stubs` and folder of the `archive`
  bucket; every step function is the owner's only.

Tests: `loadtest/adaptive.test.sql` (levels at their edges; cutoffs later
than the policy refused; a member refused every step and every table; each
tier's rows by name, what stays and what goes; a row changed between the
file and the removal kept; parts; the catalogue let go of only where nothing
whole refers to it; each person's files and rows apart; never twice, by
address and by stub; a yearly record refused by the adaptive steps),
`loadtest/adaptive-engine.mjs` (above), `loadtest/archive.test.sql` and
`loadtest/archive-engine.mjs` still passing on the new migration, and
`unit.mjs` for the pure parts (the levels, the digest, the file, the steps'
order, the projection's sense, the week's rates).

## Archival on by default, and a file store that lasts longer (29 Nov, migration 20261129120000)

The owner approved archival once every preservation and retrieval
safeguard was verified. They are verified by `loadtest/safeguards.mjs`,
which runs archive.mjs's own weekly loop (`runPerson`, `letGoOrphans`,
`retrieveAll`, the same functions `main` calls) against the real database
functions on the production structure, with a store whose rows in
`storage.objects` are written as the owner signed in, so the store's own
rules apply: one object a name, the owner's insert and update policies, and
the lock on a file rows were removed against. Made-up rows for two people:
applications with and without tailored resumes, receipts, an interview,
alerts, outreach, an open assessment, a run, postings set aside or queued,
and text with tabs, quotes, backslashes and non-ASCII characters. What it
proves, each with its own check:

| safeguard | how it is proved |
|---|---|
| round trip, byte for byte | All 167 rows of every archived table of both people are either still whole in the database or put back from the files each person reads with their own sign-in and their own ledger rows. Each restored row, loaded back through the table's own types (`jsonb_populate_recordset`), has exactly the `to_jsonb` text it had before: 167 of 167, every column (`updated_at`, floats, arrays, `jsonb` included). Every file read back is the bytes written; its text hashes to the ledger's SHA-256. Every application's catalogue text is kept (30 of 30). |
| checksum before any removal | Every call of every run is traced. No `archive_apply` is sent for a file unless the file was read back after `archive_record2`, and was the very bytes written. A file left half done is read back and matched to its ledger row (size, and SHA-256 of the text inside) before another row goes. A file that reads back wrong is never recorded. A file swapped after recording (same size, other bytes) stops that person with nothing acted on, and the next run writes it again and finishes. A half-done file that no longer matches stops further removal. |
| never without a verified copy | The database refuses to act on a file never recorded, no longer stored, or stored at another size, and refuses to record a file not stored. After every refusal nothing was removed or slimmed. |
| idempotent on interruption | The run is stopped before and after each of its calls: plan, page of rows, store, read back, record, act. All 86 points by default, every point with `--full`; the run dies either before the call reaches the server or after the server did the work. Then the next week's run is made. Each one ends exactly as an uninterrupted run does: every remaining row, fingerprint, stub, catalogue text, ledger row and file. Nothing is left half done, and no copy of nothing is left. A third run changes nothing. Rows still round-trip byte for byte. |
| owner only | A person is refused every step (`owner only`), cannot store a file in the archive bucket even in their own folder, and their run changes nothing. |
| each person apart | Each file holds only its person's rows, in their own folder. Each person sees only their own files, ledger rows and stubs. B's posting at an address A archived keeps its row and its shared description. |
| copies of nothing | A file stored with no ledger row (a run stopped between storing and recording) and a record never acted on for a week are let go. A file rows were removed against cannot be removed, not even by the owner. |

Fixed on the way (archive.mjs):

- The file is read back once more after it is recorded and just before the
  first removal locks it. The database checks only the stored size; this
  checks the bytes.
- The first read-back compares the bytes too, not only size, hash and keys.
- Finishing a file left half done now first reads the stored file and checks
  it against its ledger row (`archive_plan` gives path, hash, size and codec
  since 20261129120000).

`storage.yml`:

- A `safeguards` job builds the production structure on a throwaway Postgres
  on the runner and runs `loadtest/safeguards.mjs` on the commit being run,
  twice: with every migration (34 checks), and without 20261129120000 (28
  checks). The second is the path production takes until that migration is
  applied: gzip files, and a file left half done is finished on the
  database's size check and the store's lock alone, because the plan does
  not yet give its hash.
- The weekly run archives (`ARCHIVE_APPLY=1`) only if that job passed.
  Otherwise it only reports, and the workflow shows the failure.
- Off switch: the repository variable `ARCHIVE_ADAPTIVE_APPLY=0`. Mode
  `archive` by hand still archives, after the same safeguards.
  `ARCHIVE_CODEC=gzip` keeps new files gzip.
- The job's limit is now 120 minutes. A run cut off anywhere is safe (above).

At today's size (calm), the first runs let go of orphaned catalogue texts
and nothing else for a year.

### Where files are written, and what was stored twice

- `artifacts` bucket: the person's own uploaded resume, written by the panel
  (`settings.tsx`) at `u/<id>/resume/<time>-<name>`. Every upload is a new
  object and none is ever removed, so uploading the same file again stores
  it again. apply.mjs reads the current one. Older ones may be the resume an
  earlier application went with, so they are kept. Content keys (below)
  stop the copies.
- `archive` bucket: archive.mjs's files, one compressed NDJSON per person,
  month, tier and part. A run stopped between storing and recording, or rows
  that changed in between, left a file no ledger row names. Before this,
  nothing ever let it go.
- Nowhere else. Screenshots and receipts are not files: submission evidence
  lives in rows (`jobs`, `job_events`, `emails`), which the files hold whole
  when they move. GitHub keeps no candidate data: no workflow uploads an
  artifact or a release. Caches hold only Playwright's browser. Retrieval
  refuses to run on a runner. This repository is public, and no archive may
  ever be put in it, in an artifact, a release or a cache.
- In the files, an application carries the posting as sent and the
  catalogue's text only where the two differ. A slimmed then archived row
  does not carry its text again. No other technical copy was found.

### Compression, measured (archivebench.mjs)

`node archivebench.mjs` is reproducible. It uses a seeded generator, no
database and no network. Its words come two at a time from this
repository's own prose. It builds months shaped like the real ones:

- postings with their employer's paragraphs and one of a few
  equal-opportunity statements, 6 KB;
- a base resume a person, and tailored ones with the summary rewritten,
  bullets reordered and a few rewritten;
- receipts and rejections from each system's templates, interviews, alerts
  with ten postings;
- the score's reasoning and the gaps.

Each month is shaped by archive.mjs's own `shapeLines2`. For a control it
also compresses real English of many authors: the installed packages'
README files. A person-month at the measured rate (14 applications, 18
alerts a day), three people, node 22:

| set | raw | gzip -9 (before) | brotli q9, 16 MB | **brotli q10, 16 MB (now)** | brotli q11, 16 MB | zstd 19, long window |
|---|---|---|---|---|---|---|
| slim files (the big text) | 15.0 MB | 3.43 MB (4.36x) | 1.92 MB (7.79x) | **1.80 MB (8.32x), 9.8 s** | 1.74 MB (8.60x), 27.8 s | 1.78 MB (8.42x) |
| the same, ordered by employer | 15.0 MB | 2.89 MB (5.18x) | 1.92 MB | 1.79 MB (8.36x) | 1.73 MB | 1.77 MB |
| rows files | 5.0 MB | 574 KB (8.98x) | 416 KB | **388 KB (13.29x)** | 363 KB | 387 KB |
| real English, control | 1.4 MB | 392 KB (3.74x) | 340 KB (4.31x) | **319 KB (4.60x)** | 311 KB (4.71x) | 326 KB (4.51x) |
| an uploaded resume PDF | 46 KB | 1.00x | 1.00x | 1.00x | 1.00x | 1.00x |

- New files are brotli at quality 10 with a 16 MB window, once the migration
  is applied (`.jsonl.br`; the ledger's `codec`). On the made-up months they
  are 1.9 times smaller than gzip; on real English with no repeats, 1.23
  times. What gzip misses is the month's repeats beyond its 32 KB window:
  near-identical tailored resumes, an employer's paragraphs, a system's
  templates. Quality 11 is 3% smaller and three times slower (28 s a
  person-month on this machine). Quality 10 keeps 30 people's months well
  inside the job's limit.
- zstd is close but is not in Node 20 (the runners), and needs Node 22.15 or
  later to read back. Brotli is in every Node since 11. Ordering by employer
  helps gzip only.
- Uploaded PDFs are already compressed (1.00x by every codec). Only keying
  them by content saves anything (below).
- Retrieval reads both codecs, telling them apart by their bytes. A
  `.jsonl.br` downloaded from the panel opens with `brotli -d` or with
  archive.mjs's retrieval.
- Projection: brotli conservative is 1.23 times gzip's 3.5 (4.3). Brotli
  expected is 1.85 times (6.5), a little under the made-up months' 1.9.
  growth.mjs `CODEC_RATIO`; every real file's ratio is in the ledger
  (`raw_bytes / bytes`), and `usage.mjs` prints it.

### Content-addressed and shared copies, evaluated

- **Uploaded resumes, per person (to do, the panel's):** keyed by their
  SHA-256 in the person's own folder (`u/<id>/resume/<sha256>.<ext>`), so the
  same file uploaded twice is stored once. Never across people. The Lovable
  prompt is in the hand-back. `storage_usage()` counts the copies stored
  today (same size and checksum in one person's folder).
- **One object per description (rejected):** each object is a row in
  `storage.objects`, a few hundred bytes of the 500 MB database. At 150,000
  applications a year that is tens of MB of database a year, to save file
  bytes.
- **Shared description packs:** *built since, in a form each person's own
  retrieval keeps working with; see "Shared description packs" below
  (migration 20261129200000). The 12 to 18% measured here was a plaintext
  pool readable only by the owner; re-measured below with each shared
  posting applied to by its real number of people.* The first evaluation
  kept each public posting's text once for everybody, in a monthly pack,
  with each person's file pointing at it by SHA-256. Its two costs:
  - the pack can be readable only by the owner, because which postings it
    holds says what other people applied to;
  - a person's own retrieval would then lack those descriptions; only the
    owner's (`AP_ACT_AS`) would have them.
  Resumes, mail, answers and notes are never shared: they are private.

### Free allowances, verified (29 Nov 2026)

supabase.com did not resolve from this session, because its network allows
no such host. The figures below are what Supabase's own pages said through a
web search on 29 Nov 2026. `usage.mjs` (`ALLOWANCES`) carries the same
figures, sources and date.

| what | free plan | source |
|---|---|---|
| database size | 500 MB a project (2025 changelog: per active project). One page puts the project in read-only mode past 500 MB. Another (database-size) says read-only comes at 95% of the disk, with 500 MB a billing quota. Either way 500 MB is the line. | https://supabase.com/docs/guides/platform/billing-on-supabase, https://supabase.com/docs/guides/database/database-size, https://supabase.com/changelog/33121-relaxing-database-size-limit-on-free-plan-0-5-gb-database-size-per-project |
| disk | 1 GB | https://supabase.com/docs/guides/database/database-size |
| file storage | 1 GB | https://supabase.com/pricing |
| largest file | 50 MB (global limit on Free; a bucket may set less) | https://supabase.com/docs/guides/storage/uploads/file-limits |
| egress | 5 GB, plus 5 GB cached, a month. What happens past it was not stated in what was read. | https://supabase.com/pricing |
| pausing | after 7 days of low database activity; restorable from the dashboard (90 days) | https://supabase.com/docs/guides/platform/free-project-pausing |
| projects | 2 active free projects | https://supabase.com/docs/guides/platform/billing-on-supabase |

Measured on production (`usage.mjs`, a step of `storage.yml`, read only):

- the database's size;
- each bucket's objects, bytes, largest object and folders;
- uploads stored twice in one person's folder;
- the archive by state, kind and codec, with its ratio;
- people with archives, stubs and fingerprints.

These are counts and sizes only. A bucket that is not the engine's is
printed as "another bucket". Before migration 20261129120000 it prints the
database's size and the whole store. It has not run on production yet: this
sandbox cannot reach it.

### Projection, before and after (growth.mjs, CODEC_RATIO)

The database is the same with either codec until the store fills. Database
MB with gzip / brotli (conservative to expected), then file store MB with
gzip / brotli conservative / brotli expected. Rates as defined above.

Light (3 applications, 10 alerts a person a day):

| people | 1 year: db, store | 3 years | 5 years |
|---|---|---|---|
| 5 | 212; 18 / 15 / 11 | 212; 85 / 70 / 47 | 212; 153 / 125 / 84 |
| 10 | 278; 36 / 30 / 22 | 290; 171 / 140 / 95 | 297; 332 / 271 / 182 |
| 20 | 309; 121 / 100 / 71 | 309; 420 / 344 / 233 | 332; 720 / 588 / 395 |
| 30 | 357; 221 / 183 / 128 | 357; 670 / 548 / 371 | 1,069 / 357; 925 / 914 / 614 |

Measured (14 applications, 18 alerts):

| people | 1 year: db, store | 3 years | 5 years |
|---|---|---|---|
| 5 | 303; 95 / 78 / 53 | 303; 352 / 286 / 191 | 303; 608 / 495 / 330 |
| 10 | 350; 237 / 194 / 131 | 350; 750 / 611 / 408 | 1,557 / 804–350; 923 / 924 / 686 |
| 20 | 370; 474 / 387 / 262 | 2,556 / 1,820–426; 928 / 925 / 836 | 6,295 / 5,560–3,549; store full |
| 30 | 425; 765 / 626 / 422 | 5,443 / 4,707–2,711; store full | 11,052 / 10,317–8,321; store full |

Heavy (33 applications, 25 alerts): the store is full within 0.6 / 0.8 / 1.1
years at 30 people, 0.9 / 1.1 / 1.6 at 20, 1.8 / 2.2 / 3.1 at 10, and 3.4 /
4.2 / 6.3 at 5.

When the file store reaches its guard (nine tenths, gzip / brotli
conservative / brotli expected):

| people | light | measured |
|---|---|---|
| 5 | over 20 years | 7.5 / 9.2 / 13.4 years |
| 10 | 12.9 / 15.8 / over 20 | 3.7 / 4.5 / 6.8 |
| 20 | 6.4 / 7.6 / 11.4 | 1.9 / 2.3 / 3.3 |
| 30 | 4.2 / 5.1 / 7.6 | 1.3 / 1.5 / 2.3 |

### What happens at each limit

1. **Database at 210 / 297 / 350 / 425 MB.** The policy tightens: warm,
   high, over, critical. Records move sooner, each one file first. The
   database's size is its high-water mark, so a tightened level stays
   tight.
2. **File store at 90% (about 920 MB).** No new file is written
   (`may_write` false). Nothing more moves out of the database, which then
   grows with history. Files already written stay; they cannot be removed,
   since each is the only copy of what left. `usage.mjs` and archive.mjs's
   report say so weekly. This is the binding limit at 20 or more people at
   measured rates. The decision belongs before it (below).
3. **Database at 500 MB.** Read-only, or Fair Use restrictions (402
   responses), by the pages above. The engine can no longer save postings,
   applications or mail. Under the policy this is reached only after the
   store is full.
4. **A file over 50 MB.** It is not written (`too large`); that person
   stops, and nothing moves. A person-month at the heavy rate is about
   4 MB in brotli, 20 MB raw before compression.
5. **Egress at 5 GB a month.** Archival reads each new file back twice
   (about 4 MB a person-month, brotli), which is small.
6. **Pausing after 7 idle days.** The engine's own runs are database
   activity; archival does not depend on them.

### A multi-year architecture for 30 people, nothing paid

- **Now (built):** adaptive archival on by default behind the safeguards;
  brotli files; copies of nothing let go; the store measured weekly. At light
  rates this holds 30 people for 5 to 7.6 years, and 20 people for 7.6 to
  11. At measured rates it holds 30 people for 1.5 to 2.3 years, and 10
  people for 4.5 to 6.8.
- **Next, each the owner's decision, in order of yield:**
  1. **The person's own storage.** Each person's archive goes to a free
     store that is theirs, for instance a folder in their own Google Drive
     through the sign-in the app already uses for Gmail, with the drive.file
     scope. That is 15 GB a person, private by construction, and it grows
     with the number of people. A file is released from the 1 GB store only
     after the copy is read back from there and matched to its ledger hash.
     That needs a new ledger state ("offloaded") and a change to the rule
     that an archived file is never removed. It is not built: it changes
     where evidence is kept. *Designed below ("The person's own Google
     Drive"); still not built: it needs a new Google scope, the owner's.*
  2. **A second free Supabase project** used only as a store. Two active
     free projects are allowed, so this doubles the file store with nothing
     paid, at the cost of a second set of keys. *Ruled out by the owner (29
     Nov): no additional free Supabase projects.*
  3. **Shared description packs.** *Built (below): about 8% of the store in
     one metro, nothing in three.*
  4. **Leaving out the posting's text** from the files of applications
     closed long ago with no answer. The posting is about half of an
     application's text. This lets go of evidence of what was applied to,
     so it is the owner's to decide.
- **Never:** private archives in this public repository, in workflow
  artifacts, in releases or in caches. Retrieval runs only on the person's
  own computer.

Run order: Lovable applies `20261129120000_archive_codec.sql`. It changes
no row and writes no file. Until then archive.mjs writes gzip, as the
database before it accepts. The weekly run then archives by default behind
the safeguards.

Tests:

- `loadtest/safeguards.mjs`: everything above, run by `storage.yml` before
  each archiving run and by `loadtest.yml`.
- `unit.mjs`: codecs, names, the codec choice, the stored-file check, the
  workflow's gate and off switch, and usage lines.
- The adaptive and yearly archive tests still pass on the new migration.

## Shared description packs, duplicates, and the person's own Drive (29 Nov, migration 20261129200000)

### Shared description packs (built)

A job description is the employer's public posting text, and the same
posting's text sits in the archive file of everyone who applied to it. A
pack keeps such a text once, while each person's own retrieval, with their
own sign-in, still gets every row back byte for byte.

How it works:

- **What may be packed.** Job descriptions only: the posting as sent and
  the catalogue's text, in slim and rows files (`PACK_FIELDS`), each at
  least 1 KB. Resumes, mail, answers, notes, outreach and everything else
  stay in the person's own files.
- **When a text is packed.** Either an entry of it is in a recorded pack
  already (anybody's copy, found by content), or at least two other people
  hold the same posting address (a posting row, or an archived posting's
  fingerprint). The two-other-people rule is measured (below): with only
  two holders in all, an entry costs about what the two in-file copies do.
  `ARCHIVE_PACK_MIN_OTHERS` sets it. `archive_pack_shared` returns counts
  only, never who.
- **The pack.** `packs/<sha256 of its text>.jsonl.br` in the private
  `archive` bucket: a header (format, number of entries; nothing about who
  or when), then one line an entry. The name is the checksum, so any
  reader can check a pack whole. Each entry is sealed on its own:
  - brotli, then AES-256-GCM;
  - the key is HMAC-SHA256(secret, text), so it seals exactly one text, and
    the same text always seals to the same bytes (two people's copies are
    one entry);
  - the entry's name is the first 16 bytes of another HMAC of the text,
    bound into the seal;
  - the secret is made in the database by the migration, from its strong
    random source. Only the owner's functions read it
    (`archive_pack_secret`). If it were ever lost, nothing is lost: each
    reference carries its own key, and only new texts would stop matching
    old entries.
- **The person's file** (format 3; format 2 with references). In each
  packed text's place it holds `{pack hash, entry name, key, SHA-256 of the
  text}`, and its header names the packs it needs. Files with no reference
  are written as format 2, exactly as before.
- **Who reads what.** Every approved member may read every pack (a new
  storage policy, `members read archive packs`). Each person can open only
  the entries whose keys are in their own files, which are texts their own
  rows held. Without a key, an entry is opaque, and its name cannot be
  made without the secret. So a pack does not say which postings other
  people applied to, and no member can check a guessed posting against it.
  What a pack does show any member is how many entries it holds and their
  sizes. The records (`archive_packs`, `archive_pack_entries`) and the
  secret are the owner's only.
- **Retrieval.** `MODE=retrieve` (and `retrieveAll`) reads each file and
  checks it against its ledger hash. It then reads each pack the file
  names, checks it against its name, opens each entry with its key, checks
  the text against the SHA-256 the file holds, and puts it back in the
  database's own key order. The JSONL written is the format 2 file entry
  for entry. A pack gone or altered stops the retrieval with an error. It
  never gives back a file with a text missing.

Order of checks, each before the next step:

1. A new pack is stored, read back as the very bytes written, and recorded
   (`archive_pack_record` checks the stored size).
2. The person's file is written and read back. Every reference is opened,
   from the packs as stored, to exactly its text.
3. `archive_record2` (now with `p_packs`) refuses a file naming a pack that
   is not recorded, or not stored at its recorded size.
4. After recording, and before the first removal, the file and every pack
   it names are read back and opened again.
5. A trigger on the ledger refuses to start acting on a file whose packs
   are not all still stored (`a pack the file needs is not stored`).
6. A file left half done is finished only after its packs are checked
   again.

A recorded pack cannot be replaced or removed (`archive_path_locked`), not
even by the owner. Its record is let go only when no ledger row names it,
after a week (`archive_pack_orphans`). A pack stored but never recorded goes
after a day. Neither case has had anything removed against it.

Off switches: `ARCHIVE_PACKS=0`. Packs are also off with `ARCHIVE_CODEC=gzip`
and before the migration is applied.

Measured (`node archivebench.mjs --only packs`). Nine made-up people, three
of each of three trades, a month at the light rate, slim files in brotli
q10. People are archived one after another, as the weekly run does,
through archive.mjs's own `packTexts`, `withRefs` and `packLines`:

| sharing | per-person files (before) | encrypted packs (built) | plaintext pool, owner-only (not built) | plaintext pool of the shared ones, members-readable (not built) |
|---|---|---|---|---|
| one metro: 78% of applications to a posting the two others of the trade also applied to | 1,736 KB | 1,563 KB (10.0% less; 205 entries) | 1,229 KB (29.2% less) | 1,313 KB (24.4% less) |
| three metros: 32%, each shared posting applied to by two | 1,720 KB | 1,720 KB (0%; nothing packed) | 1,441 KB (16.2% less) | 1,627 KB (5.4% less) |

What this says:

- Most of what a pooled pack saves comes from compressing everyone's
  descriptions together, not from removing copies. The same employer's
  paragraphs recur across people. That needs one reader who can see every
  text, which is what makes a pooled pack either owner-only (and a person's
  own retrieval would lose the texts) or a disclosure of what others
  applied to.
- Entries sealed one by one keep retrieval private and per-person. They
  give up that pooled compression: an entry costs about 2 KB where an
  in-file copy costs about 1 KB, because the copy shares its month's
  context. Hence the three-holder rule. With it, a text two people hold
  stays in their files (0%, rather than the 2.4% larger measured without
  the rule).
- Slim files are about four fifths of the archive's bytes, so in one metro
  this is about 8% of the file store; in three metros, nothing. At 30
  people at measured rates, that stretches the store by about two months
  (2.3 years becomes about 2.5).
- These are made-up months. Their in-file context is generous: one
  employer's paragraphs repeat word for word. On real text, a copy in a file
  gains less from its neighbours, so an entry of its own gains more. That
  is not verified until real packs exist; `usage.mjs` prints packs,
  entries and bytes weekly.
- Cost in the database: about 103 bytes an entry (measured, index
  included). At 30 people in one metro at measured rates that is about
  39,000 entries, or about 4 MB a year.

Tests (`loadtest/safeguards.mjs`, section 8, and the round trip):

- The round trip goes through the packs. 10 references in 4 of 8 files,
  each person reading with their own sign-in and the store's own policies:
  167 of 167 rows byte for byte.
- No pack holds any of the made-up text in the clear.
- Every member reads every pack, including members with no archive. A
  person's keys open exactly the entries their own files name and no
  other.
- A member cannot read the records, the entries or the secret, and is
  refused every pack function.
- A recorded pack cannot be removed or replaced.
- A pack gone or altered makes retrieval stop with an error.
- The database refuses a file naming a pack not recorded or not stored, and
  refuses to act on one whose pack is gone.
- A pack that reads back wrong, or is altered after it was recorded, stops
  each person before anything is recorded or removed.
- Packs of nothing are let go, and only those.
- Interrupted before and after each of 106 calls, the three pack calls
  included, the next run ends exactly as an uninterrupted one.

The suite runs on three structures (`storage.yml`): all migrations; without
20261129200000 (production today: no packs, format 2 as before); and
without 20261129120000 (gzip). `unit.mjs` covers the pure parts: keys,
sealing, pack names, the choice of texts, putting back, refusals, format 3
and the off switch.

### Identical blobs within a person's files (measured, not built)

Keying a person's repeated texts by SHA-256 was measured
(`node archivebench.mjs --only dedupe`). The texts were tailored resumes,
cover letters and mail quoting earlier mail, each repeat replaced by a
reference. The test was a person-month at the measured rate (14
applications, 18 alerts a day), brotli q10:

| case | exact duplicates | as written | duplicates as references | saved |
|---|---|---|---|---|
| the month as made (68 identical receipt bodies: one template, the same role and employer) | 68 | 622 KB | 624 KB | -0.3% |
| 3 in 10 resumes repeated, 2 in 10 mails quoting the last whole (one file) | 169 | 604 KB | 605 KB | -0.3% |
| the next month's file, half its resumes the same as this month's (two files) | 347 | 1,214 KB | 1,203 KB | 0.8% |

Brotli with a 16 MB window already stores a repeat anywhere in the same
file as a few bytes. A reference (64 hex characters) costs more than that.
Across files, the saving is under 1% even when half of a month's resumes
repeat, and in practice they do not repeat: apply.mjs writes each tailored
resume for its posting, and an arranged one is never saved. Not built: no
saving, and a new format to get wrong.

Cover letters are not stored as their own field, so there is nothing to
key. Uploaded resume files (`artifacts` bucket) are the one place exact
copies are real. Keying them by content in the person's own folder is the
panel's (below).

### The person's own Google Drive (investigated, not built)

This is the one free store that grows with the number of people: 15 GB a
person, shared by their Gmail, Drive and Photos
(https://support.google.com/drive/answer/9312312, read 29 Nov 2026). It
needs a Google scope the app does not have. The app's scopes are fixed:
`gmail.readonly`, `gmail.send`, `userinfo.email`, `calendar.freebusy`.
Nothing here requests a scope.

- **Scope.** `drive.file` gives access only to files the app created (or
  that the person opens with it). It is Google's recommended, non-sensitive
  Drive scope, with a lighter verification than sensitive or restricted
  scopes (https://developers.google.com/workspace/drive/api/guides/api-specific-auth,
  read 29 Nov 2026).
  - Not `drive.appdata`: that hidden folder is deleted when the person
    removes the app from their Drive
    (https://developers.google.com/workspace/drive/api/guides/appdata),
    which would lose the only copy.
  - Not `drive`: it reads everything.
- **Consent.** A separate, optional step in the panel: "Keep my archive in
  my own Google Drive". This is incremental authorization, asking for
  `drive.file` alone after the person chooses it, never at sign-up. The
  refresh token is sealed as the Gmail one is (sealed.mjs). A person who
  never opts in keeps today's archive unchanged.
- **Copy, then verify, then "offloaded".**
  1. The weekly run, as the owner's runner holding the person's sealed
     token, uploads each removed file to a folder "ApplyNow archive" in the
     person's Drive. Packs are not uploaded: they are shared.
  2. It reads the copy back and checks size and SHA-256 against the ledger
     row.
  3. It records the Drive file id on the ledger row (new columns
     `offload_state`, `drive_file_id`, `offloaded_at`, `verified_at`).
  4. Only then, and only after a second read-back on a later run (two
     verified reads, a week apart), may the file in the 1 GB store be let
     go.
  This changes the rule that a file rows were removed against is never
  removed, so it needs a migration and the owner's approval. The fingerprints,
  stubs and ledger rows stay in the database for good. A file that holds
  references needs its packs, which stay here, or is offloaded with its
  texts put back (the format 2 file) so that the Drive copy stands on its
  own.
- **Retrieval.** From Drive by the runner, through the person's token, checked
  against the ledger hash. The person can also open the folder in Drive
  themselves; `brotli -d` reads the files.
- **Revoked, or the file gone.** If the person revokes access, deletes the
  folder, or their Drive is full, the next verification fails. The runner
  then stops offloading for that person and tells the owner and the
  person. It never removes anything more here. The files already let go
  here exist only in their Drive:
  - after revocation, files the app created stay in the person's Drive (they
    own them), but the app can no longer read them. Retrieval is then the
    person's own, from Drive;
  - if the person deleted them, they are gone. For that reason, the owner
    may choose to offload only the oldest files, or only rows files whose
    evidence the person also holds in Gmail (receipts are mail in their
    own inbox).
  Two verified reads before release, and a weekly re-verification of a
  sample, keep the window small. Whether revocation keeps the files as
  described should be confirmed on a test account before building.
- **Costs.** Nothing: the Drive API has no charge within its quota, and
  each person's storage is their own 15 GB. Egress here: one upload and
  two reads a file, about 4 MB a person-month.
- **Risks.** A new scope on the consent screen, and another verification
  for the Google project. A Drive copy can be deleted by its owner, which a
  copy here cannot. A person near their 15 GB quota. The Drive API's rate
  limits (low at 30 people).
- **Owner approval needed:**
  1. adding `drive.file` to the Google project, and its verification;
  2. letting a verified Drive copy replace the copy here, which changes the
     "never removed" rule;
  3. which files may leave (all, or only older ones);
  4. the panel's consent step, which is Lovable's.

### Free allowances, rechecked (29 Nov 2026)

supabase.com still does not resolve from this session (its network allows
no such host). These are from a web search of Supabase's own pages on 29
Nov 2026. Two figures now read differently from the table above.

| what | free plan | source |
|---|---|---|
| database size | 500 MB a project; read-only past it on one page; a quota with Fair Use restrictions (402) on another. Unchanged. | https://supabase.com/docs/guides/database/database-size, https://supabase.com/docs/guides/platform/billing-on-supabase |
| disk | **1 GB on one page, a fixed 2 GB on another** (read-only at 95% of the disk). The 500 MB line holds either way. | https://supabase.com/docs/guides/platform/database-size |
| file storage | 1 GB | https://supabase.com/pricing |
| largest file | 50 MB (global limit; Free cannot raise it) | https://supabase.com/docs/guides/storage/uploads/file-limits |
| egress | 5 GB, and 5 GB cached, a month, for the organization; past it a notice, and Fair Use restrictions if exceeded continually | https://supabase.com/pricing, https://supabase.com/docs/guides/platform/manage-your-usage/egress |
| pausing | after 7 days of low activity; **restorable for 90 days (changelog) or 1 year (another docs page)** | https://supabase.com/docs/guides/platform/free-project-pausing, https://supabase.com/changelog/27497-paused-free-plan-projects-are-restorable-for-90-days |
| projects | 2 active free projects (the owner uses one, and no more) | https://supabase.com/docs/guides/platform/billing-on-supabase |

No figure the engine relies on changed. The disk and restore figures are
noted, not used. `usage.mjs` (`ALLOWANCES`) keeps the same figures.

Measured on production: `usage.mjs` runs in `storage.yml` and, now that
migration 20261129120000 is applied, prints each bucket's usage. Since
20261129200000 it also prints packs. Its first such run is the next weekly
run (or a dispatch). This sandbox cannot reach production, so no figure
above is from it yet. The last live figures: database 96 MB of 500, file
store 0.5 MB of 1 GB, level calm.

### Run order

1. Lovable applies `20261129200000_archive_packs.sql`. It changes no row
   and writes no file. It creates the secret, two owner-only tables, a
   ledger column, functions, a trigger and storage policies.
2. Until then, archive.mjs writes as before; the safeguards prove that path
   too (`before_packs`).
3. Once applied, the weekly run (after the safeguards pass on all three
   structures) packs shared descriptions as files are written. Nothing is
   archived at today's level (calm), so the first packs come when records
   are old enough.
