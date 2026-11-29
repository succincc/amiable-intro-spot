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
