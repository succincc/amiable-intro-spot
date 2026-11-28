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

Retention stays report-only (storage.yml mode report) until the owner
approves stages 2 and 4.
